"use client";

import { useEffect, useId, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, LoaderCircle, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { archiveGuide, archiveTemplate, restoreGuide, restoreTemplate } from "../actions";
import { chatContentKeys, useGuides, useTemplates } from "../queries";
import { CHAT_CONTENT_PAGE_SIZE, type ContentFilter, type ContentTab, type GuideItem, type TemplateItem } from "../types";
import { ContentDialog, type Editing } from "./ContentDialog";
import { ContentStatusBadge } from "./ContentStatusBadge";

const tabs: ContentTab[] = ["guides", "templates"];
const filters: ContentFilter[] = ["active", "archived"];

function parse(params: URLSearchParams, only?: ContentTab) {
  const tab: ContentTab = only ?? (params.get("tab") === "templates" ? "templates" : "guides");
  const filter: ContentFilter = params.get("filter") === "archived" ? "archived" : "active";
  const pageNumber = Number(params.get("page"));
  const page = /^\d+$/.test(params.get("page") ?? "") && pageNumber >= 1 && Number.isSafeInteger(pageNumber) ? pageNumber : 1;
  return { tab, filter, page, q: (params.get("q") ?? "").trim() };
}

type Row = GuideItem | TemplateItem;
const titleOf = (tab: ContentTab, row: Row) => (tab === "guides" ? (row as GuideItem).title.en : (row as TemplateItem).label.en);

/** `only` pins the page to one list (the Guides and Templates pages); without it both show behind tabs. */
export function GuidesTemplatesView({ only }: { only?: ContentTab } = {}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.chatContent;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { tab, filter, page, q } = parse(searchParams, only);
  // Tab, filter, search and paging live in the URL; defaults are left out.
  function go(patch: Partial<{ tab: ContentTab; filter: ContentFilter; page: number; q: string }>) {
    const next = { tab, filter, page, q, ...patch };
    const params = new URLSearchParams();
    if (!only && next.tab !== "guides") params.set("tab", next.tab);
    if (next.filter !== "active") params.set("filter", next.filter);
    if (next.page > 1) params.set("page", String(next.page));
    if (next.q) params.set("q", next.q);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const [input, setInput] = useState(q);
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    setInput(q);
  }
  // The search reaches the URL 1.8 s after the last keystroke; a new search starts at page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = input.trim().normalize("NFC");
      if (next !== q) go({ q: next, page: 1 });
    }, 1800);
    return () => clearTimeout(timer);
    // `go` changes with every URL read; the timer restarts only on the typed text or the URL search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, q]);

  const params = { page, q, filter };
  const guides = useGuides(params, tab === "guides");
  const templates = useTemplates(params, tab === "templates");
  const query = tab === "guides" ? guides : templates;
  const data = query.data as { rows: Row[]; total: number } | undefined;
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  if (data && data.total !== lastTotal) setLastTotal(data.total);

  // A page past the end (the last row of page 2 archived, or ?page=9) goes to the last page.
  const pastEnd = data !== undefined && data.rows.length === 0 && page > 1;
  const lastPage = Math.max(1, Math.ceil((data?.total ?? 0) / CHAT_CONTENT_PAGE_SIZE));
  useEffect(() => {
    if (pastEnd) go({ page: lastPage });
    // `go` changes with every URL read; only the page state matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pastEnd, lastPage]);

  const [editing, setEditing] = useState<Editing | null>(null);
  const [archiving, setArchiving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [staleRow, setStaleRow] = useState(false);

  const searchId = useId();
  const searching = input.trim().normalize("NFC") !== q || (query.isFetching && !data);
  const dateFormat = new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Yangon" });

  async function setArchived(row: Row, archived: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const input = { id: row.id };
      const result = await (tab === "guides"
        ? archived ? archiveGuide(input) : restoreGuide(input)
        : archived ? archiveTemplate(input) : restoreTemplate(input));
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: chatContentKeys[tab](), refetchType: "all" });
        toast.success(archived ? t.success.archived : t.success.restored);
        setArchiving(null);
      } else if (result.code === "STALE" || result.code === "NOT_FOUND") {
        if (archived) setStaleRow(true);
        else
          toast.error(t.errors.stale, {
            action: {
              label: t.reload,
              onClick: () => void queryClient.invalidateQueries({ queryKey: chatContentKeys[tab](), refetchType: "all" }),
            },
          });
      } else toast.error(t.errors.failed);
    } catch {
      toast.error(t.errors.failed);
    }
    setBusy(false);
  }

  const emptyText = q
    ? t.empty.search
    : filter === "archived"
      ? tab === "guides" ? t.empty.archivedGuides : t.empty.archivedTemplates
      : t.empty[tab];
  const titleHead = tab === "guides" ? t.columns.title : t.columns.label;
  const edited = (row: Row) => `${row.editedBy} · ${dateFormat.format(new Date(row.editedAt))}`;
  const actions = (row: Row) => (
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(tab === "guides" ? { tab, row: row as GuideItem } : { tab, row: row as TemplateItem })}>
        {t.edit}
      </Button>
      {row.archived ? (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void setArchived(row, false)}>
          {t.restore}
        </Button>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => { setStaleRow(false); setArchiving(row); }}>
          {t.archive}
        </Button>
      )}
    </div>
  );

  return (
    <StudentWorkspace>
      <main id="main-content">
        <WorkspacePageHeader
          title={only ? t.tabs[only] : t.title}
          description={t.description}
          actions={
            <Button type="button" className="w-full sm:w-auto" onClick={() => setEditing({ tab, row: null })}>
              <Plus aria-hidden="true" />
              {t.new[tab]}
            </Button>
          }
          toolbar={
            <div className="flex flex-wrap items-center gap-3">
              {!only && (
              <nav aria-label={t.tabsLabel} className="flex gap-2">
                {tabs.map((item) => (
                  <Button
                    key={item}
                    type="button"
                    variant="outline"
                    aria-pressed={tab === item}
                    className={cn("h-auto min-h-9 rounded-full px-4 py-1 text-sm", item === tab && "border-foreground bg-foreground text-background hover:bg-foreground/90")}
                    onClick={() => { if (item !== tab) { setInput(""); setLastTotal(null); go({ tab: item, page: 1, q: "" }); } }}
                  >
                    {t.tabs[item]}
                  </Button>
                ))}
              </nav>
              )}
              <nav aria-label={t.filterLabel} className="flex gap-2">
                {filters.map((item) => (
                  <Button
                    key={item}
                    type="button"
                    variant="outline"
                    aria-pressed={filter === item}
                    className={cn("h-auto min-h-9 rounded-full px-4 py-1 text-sm", item === filter && "border-primary bg-primary-tint text-foreground")}
                    onClick={() => { if (item !== filter) { setLastTotal(null); go({ filter: item, page: 1 }); } }}
                  >
                    {t.filters[item]}
                  </Button>
                ))}
              </nav>
              <div className="relative w-full min-w-0 sm:ms-auto sm:w-96">
                <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground" />
                <label htmlFor={searchId} className="sr-only">{t.search[tab]}</label>
                <Input id={searchId} type="search" maxLength={120} className="pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden" placeholder={t.search[tab]} value={input} onChange={(e) => setInput(e.target.value)} aria-busy={searching} />
                {!searching && input && (
                  <button type="button" aria-label={t.clearSearch} className="absolute right-2 top-1.5 flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => setInput("")}>
                    <X aria-hidden="true" className="size-4" />
                  </button>
                )}
                {searching && (
                  <span role="status" aria-label={t.searching} className="absolute right-3 top-3 text-muted-foreground">
                    <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
                  </span>
                )}
              </div>
            </div>
          }
        />
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {query.isError ? (
                <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm text-destructive">
                  <span>{t.loadError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>{t.retry}</Button>
                </div>
              ) : !data ? (
                <TableSkeleton
                  rows={CHAT_CONTENT_PAGE_SIZE}
                  label={t.title}
                  className="min-w-3xl"
                  compact
                  columns={[
                    { label: titleHead, placeholder: "text", width: "w-56" },
                    { label: t.columns.edited, placeholder: "text", width: "w-40" },
                    { label: t.columns.status, placeholder: "badge", width: "w-16" },
                    { label: t.columns.actions, srOnlyLabel: true, placeholder: "button", width: "w-32" },
                  ]}
                />
              ) : data.rows.length === 0 ? (
                <p role="status" className="p-6 text-sm text-muted-foreground">{emptyText}</p>
              ) : (
                <>
                  <Table className="hidden min-w-3xl lg:table" aria-label={t.title} compact>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{titleHead}</TableHead>
                        <TableHead>{t.columns.edited}</TableHead>
                        <TableHead>{t.columns.status}</TableHead>
                        <TableHead><span className="sr-only">{t.columns.actions}</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rows.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="min-w-48 font-semibold wrap-anywhere">{titleOf(tab, row)}</TableCell>
                          <TableCell className="whitespace-nowrap">{edited(row)}</TableCell>
                          <TableCell><ContentStatusBadge archived={row.archived} activeLabel={t.status.active} archivedLabel={t.status.archived} /></TableCell>
                          <TableCell className="text-right">{actions(row)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ul aria-label={t.title} className="divide-y lg:hidden">
                    {data.rows.map((row) => (
                      <li key={row.id} className="space-y-2 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 font-semibold wrap-anywhere">{titleOf(tab, row)}</p>
                          <ContentStatusBadge archived={row.archived} activeLabel={t.status.active} archivedLabel={t.status.archived} />
                        </div>
                        <p className="text-sm text-muted-foreground">{edited(row)}</p>
                        {actions(row)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {lastTotal !== null && lastTotal > CHAT_CONTENT_PAGE_SIZE && (
                <nav aria-label={t.title} className="flex items-center justify-between gap-3 border-t px-4 py-3 lg:px-6">
                  <Button type="button" variant="outline" size="icon" aria-label={dictionary.pagination.previous} disabled={page <= 1} onClick={() => go({ page: page - 1 })}>
                    <ChevronLeft aria-hidden="true" />
                  </Button>
                  <span className="text-sm font-semibold text-muted-foreground" aria-live="polite">
                    {page} / {Math.ceil(lastTotal / CHAT_CONTENT_PAGE_SIZE)}
                  </span>
                  <Button type="button" variant="outline" size="icon" aria-label={dictionary.pagination.next} disabled={page >= Math.ceil(lastTotal / CHAT_CONTENT_PAGE_SIZE)} onClick={() => go({ page: page + 1 })}>
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </nav>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
      <ContentDialog editing={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
        title={tab === "guides" ? t.archiveConfirm.guideTitle : t.archiveConfirm.templateTitle}
        description={staleRow ? t.errors.stale : tab === "guides" ? t.archiveConfirm.guideDescription : t.archiveConfirm.templateDescription}
        cancelLabel={t.cancel}
        confirmLabel={staleRow ? t.reload : t.archiveConfirm.confirm}
        pendingLabel={t.archiveConfirm.pending}
        isPending={busy}
        onConfirm={() => {
          if (!archiving) return;
          if (staleRow) {
            void queryClient.invalidateQueries({ queryKey: chatContentKeys[tab](), refetchType: "all" });
            setStaleRow(false);
            return setArchiving(null);
          }
          void setArchived(archiving, true);
        }}
      />
    </StudentWorkspace>
  );
}
