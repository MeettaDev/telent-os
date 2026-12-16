"use client";

import { useEffect, useId, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { LoaderCircle, Plus, Search, X } from "lucide-react";
import { Pagination } from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { formatDate, formatTimestamp } from "@/features/universities/format";
import { contentHref, parseContentParams } from "../list-params";
import { useContentList } from "../queries";
import type { ContentKindFilter, ContentListQuery } from "../schemas";
import type { ContentListItem } from "../types";
import { ContentKindChips } from "./ContentKindChips";
import { ContentTable, type ContentTableRow } from "./ContentTable";

const FILTERS = ["all", "video", "short", "post"] as const satisfies readonly ContentKindFilter[];
type ChipKey = ContentKindFilter | "in_review";

export function ContentView() {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // Everything lives in the URL; replace, so changes add no history entries.
  const state = parseContentParams(params);
  const { page, q, kind, status } = state;
  // One chip row: a kind, or In review (a status).
  const chipValue: ChipKey = status === "in_review" ? "in_review" : kind;
  const go = (patch: Partial<ContentListQuery>) =>
    router.replace(
      contentHref(pathname, {
        ...state,
        ...("page" in patch ? {} : { page: 1 }),
        ...patch,
      }),
      { scroll: false },
    );

  const [input, setInput] = useState(q);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  // A search that changed from outside (Back, a link) replaces the typed text.
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    setInput(q);
    setLastTotal(null);
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = input.trim().normalize("NFC");
      if (next !== q) go({ q: next });
    }, 1800);
    return () => clearTimeout(timer);
    // `go` changes with every URL read; the timer restarts only on the typed text or the URL search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, q]);

  const { data, error, isFetching, refetch } = useContentList(state);
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  // A page past the end: the server returns the last page; send the URL there.
  const lastPage = data
    ? Math.max(1, Math.ceil(data.total / data.pageSize))
    : 1;
  useEffect(() => {
    if (data && page > lastPage) go({ page: lastPage });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, page, lastPage]);

  const searchId = useId();
  const searching =
    input.trim().normalize("NFC") !== q || (isFetching && !data);
  const title = dictionary.sidebar.content;

  const toRow = (item: ContentListItem): ContentTableRow => {
    const trust = item.trust;
    const trustText = !trust
      ? "—"
      : trust.kind === "source_missing"
        ? t.trust.sourceMissing
        : trust.kind === "consent"
          ? t.trust.consent
          : trust.kind === "closed"
            ? t.trust.closed
            : t.trust.deadline.replace("{date}", () => formatDate(trust.date));
    const results = [
      ...item.routes,
      ...item.goals.map((g) => t.goals[g]),
    ].join(", ");
    return {
      id: item.id,
      href: `/content/${encodeURIComponent(item.id)}`,
      title: item.title,
      titleMeta: [
        t.kinds[item.kind],
        t.categories[item.category],
        t.languages[item.language],
      ].join(" · "),
      where: item.featured ? t.whereFeatured : t.whereStories,
      whereMeta: results ? t.whereResults.replace("{names}", () => results) : "—",
      trust: trustText,
      trustTone: trust?.kind === "source_missing" ? "warn" : undefined,
      trustMeta: item.updatedByName,
      status: item.status,
      statusLabel: t.status[item.status],
      updated: formatTimestamp(item.updatedAt),
      featured: item.featured,
    };
  };

  const chips: { key: ChipKey; label: string; count: number | undefined }[] = [
    ...FILTERS.map((key) => ({
      key,
      label: t.filters[key],
      count: data?.counts[key],
    })),
    { key: "in_review", label: t.list.inReview, count: data?.counts.inReview },
  ];

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={title}
        description={t.description}
        actions={
          <Link
            href="/content/new"
            className={cn(buttonVariants(), "grow sm:grow-0")}
          >
            <Plus aria-hidden="true" />
            {t.create}
          </Link>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative order-first w-full min-w-0 sm:order-last sm:ms-auto sm:w-80">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
              />
              <label htmlFor={searchId} className="sr-only">
                {t.search}
              </label>
              <Input
                id={searchId}
                type="search"
                maxLength={100}
                className="h-9 pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
                placeholder={t.search}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-busy={searching}
              />
              {!searching && input && (
                <button
                  type="button"
                  aria-label={t.clearSearch}
                  className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => setInput("")}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
              {searching && (
                <span
                  role="status"
                  aria-label={t.searching}
                  className="absolute right-3 top-2.5 text-muted-foreground"
                >
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                </span>
              )}
            </div>
            <ContentKindChips
              label={t.filterLabel}
              chips={chips}
              value={chipValue}
              onChange={(next) => {
                go(
                  next === "in_review"
                    ? { kind: "all", status: "in_review" }
                    : { kind: next, status: "all" },
                );
                setLastTotal(null);
              }}
            />
          </div>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data && !error ? (
              <TableSkeleton
                rows={20}
                label={title}
                className="text-sm"
                compact
                columns={[
                  { label: t.columns.title, placeholder: "text", width: "w-48" },
                  { label: t.columns.where, placeholder: "text", width: "w-32" },
                  { label: t.columns.trust, placeholder: "text", width: "w-24" },
                  { label: t.columns.status, placeholder: "badge", width: "w-20" },
                  { label: t.columns.action, placeholder: "text", width: "w-16" },
                ]}
              />
            ) : !data ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-center gap-3 px-4 py-8 text-sm text-muted-foreground"
              >
                {t.list.loadError}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void refetch()}
                >
                  {t.list.retry}
                </Button>
              </div>
            ) : data.items.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                {q ? (
                  t.list.noHit.replace("{q}", () => q)
                ) : status === "in_review" ? (
                  t.list.emptyInReview
                ) : kind !== "all" && data.counts.all > 0 ? (
                  t.list.emptyKind.replace("{kind}", () => t.filters[kind].toLowerCase())
                ) : (
                  <>
                    <p className="font-semibold text-foreground">
                      {t.list.empty}
                    </p>
                    <p>{t.list.emptyBody}</p>
                  </>
                )}
              </div>
            ) : (
              <ContentTable
                rows={data.items.map(toRow)}
                labels={{
                  table: title,
                  title: t.columns.title,
                  where: t.columns.where,
                  trust: t.columns.trust,
                  status: t.columns.status,
                  action: t.columns.action,
                  edit: t.edit,
                  featured: t.featuredLabel,
                }}
              />
            )}
            {lastTotal !== null && lastTotal > 0 && (
              <Pagination
                currentPage={Math.min(page, lastPage)}
                totalPages={Math.max(1, Math.ceil(lastTotal / 20))}
                totalRows={lastTotal}
                pageSize={20}
                onPageChange={(next) => go({ page: next })}
                tableLabel={title}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
