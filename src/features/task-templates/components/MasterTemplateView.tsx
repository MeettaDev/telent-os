"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { formatTimestamp } from "@/features/universities/format";
import { discardDraft, startDraft } from "../actions";
import { kindIcon, useTemplateLabels } from "../labels";
import { invalidateTemplates, useTemplatePage } from "../queries";
import type { PageItem, PageNode, TemplatePage } from "../schemas";
import { AppliesTo } from "./AppliesTo";
import { NodeDialog } from "./NodeDialog";
import { PencilButton } from "./PencilButton";
import { TemplateText } from "./TemplateText";
import { TextEditDialog } from "./TextEditDialog";

const columnKeys = ["item", "kind", "who", "completion", "appliesTo"] as const;

// The dialogs and rows point at a node by ids, so a refetch updates what they show.
type NodeRef = { itemId: string; subId: string | null };

function findNode(page: TemplatePage, ref: NodeRef): PageNode | null {
  for (const { items } of page.stages) {
    const item = items.find((i) => i.id === ref.itemId);
    if (!item) continue;
    return ref.subId === null
      ? item
      : (item.subItems.find((s) => s.id === ref.subId) ?? null);
  }
  return null;
}

function Panel({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="min-h-12 flex-row items-center pb-2">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">{children}</CardContent>
    </Card>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-3 text-sm first:pt-1 last:pb-1"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Items or sub-items: one row each; the title opens (or selects), the pencil edits. */
function NodeTable({
  title,
  label,
  rows,
  selectedId,
  withSubItems,
  onOpen,
  onEdit,
}: {
  title: ReactNode;
  label: string;
  rows: PageItem[] | PageNode[];
  selectedId?: string | null;
  withSubItems?: boolean;
  onOpen: (node: PageNode) => void;
  onEdit: (node: PageNode) => void;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  const l = useTemplateLabels();
  const nodes: (PageNode & { subItems?: PageNode[] })[] = rows;
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="min-h-12 flex-row items-center pb-2">
        <CardTitle className="wrap-anywhere">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {nodes.length === 0 ? (
          <p className="px-6 py-4 text-sm text-muted-foreground">
            {m.items.empty}
          </p>
        ) : (
          <Table className="min-w-2xl" aria-label={label} compact>
            <TableHeader>
              <TableRow>
                {columnKeys.map((key) => (
                  <TableHead
                    key={key}
                    className={key === "item" ? "min-w-48" : undefined}
                  >
                    {m.columns[key]}
                  </TableHead>
                ))}
                {withSubItems && <TableHead>{m.columns.subItems}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {nodes.map((node) => {
                const Icon = node.kind ? kindIcon[node.kind] : null;
                const name = l.text(node.text.title);
                return (
                  <TableRow
                    key={node.id}
                    onClick={() => onOpen(node)}
                    data-state={node.id === selectedId ? "selected" : undefined}
                    className="group cursor-pointer data-[state=selected]:bg-primary-tint data-[state=selected]:hover:bg-primary-tint"
                  >
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-current={node.id === selectedId || undefined}
                          className="rounded text-left font-semibold text-primary-hover wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpen(node);
                          }}
                        >
                          <TemplateText text={node.text.title} />
                        </button>
                        <PencilButton
                          title={name}
                          onClick={() => onEdit(node)}
                        />
                      </div>
                    </TableCell>
                    <TableCell>
                      {node.kind && Icon ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Icon
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                          />
                          {l.kind(node.kind)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>{l.actor(node.actor)}</TableCell>
                    <TableCell>{l.completion(node.completion)}</TableCell>
                    <TableCell>
                      <AppliesTo applies={node.applies} />
                    </TableCell>
                    {withSubItems && (
                      <TableCell className="font-semibold">
                        {node.subItems?.length || "—"}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function MasterTemplateView() {
  const { dictionary } = useLocale();
  const l = useTemplateLabels();
  const m = dictionary.taskTemplates.master;
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { data } = useTemplatePage();

  const [viewing, setViewing] = useState<NodeRef | null>(null);
  const [editing, setEditing] = useState<NodeRef | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [busy, setBusy] = useState<"start" | "discard" | null>(null);
  const working = useRef(false);

  // Selection lives in the URL: the first stage and no item are the defaults and stay out of it.
  const stage =
    data?.stages.find((s) => s.stage === params.get("stage")) ??
    data?.stages[0];
  const itemRow = stage?.items.find((i) => i.id === params.get("item"));
  // An item with sub-items shows its sub-items table; a single item (no sub-items) opens its dialog.
  const item = itemRow && itemRow.subItems.length > 0 ? itemRow : null;
  const singleId = itemRow && itemRow.subItems.length === 0 ? itemRow.id : null;
  const hrefFor = (stageKey: string, itemId: string | null) => {
    const query = new URLSearchParams();
    if (stageKey !== data?.stages[0]?.stage) query.set("stage", stageKey);
    if (itemId) query.set("item", itemId);
    const qs = query.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  // A click is a history step, so Back undoes it.
  const select = (next: { stage: string; item: string | null }) =>
    router.push(hrefFor(next.stage, next.item), { scroll: false });

  // An unknown stage or item in the URL is rewritten to what the page really shows (no history entry).
  const canonical = stage ? hrefFor(stage.stage, itemRow?.id ?? null) : null;
  const current = params.toString();
  useEffect(() => {
    if (canonical === null) return;
    const [, query = ""] = canonical.split("?");
    if (query !== current) router.replace(canonical, { scroll: false });
  }, [canonical, current, router]);

  // A link to a single item (for example the old Passport copy page) opens its dialog once.
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (singleId !== openedFor && data) {
    setOpenedFor(singleId);
    if (singleId) setViewing({ itemId: singleId, subId: null });
  }

  const published = data ? formatTimestamp(data.publishedAt) : "";
  const draft = data?.draft ?? null;

  // If the draft goes away while its editor is open (someone discarded it), close the editor and say so.
  const [goneCount, setGoneCount] = useState(0);
  if (editing !== null && data && !data.draft) {
    setEditing(null);
    setGoneCount(goneCount + 1);
  }
  useEffect(() => {
    if (goneCount > 0) toast.error(m.toast.gone);
  }, [goneCount, m.toast.gone]);

  type Outcome = { ok: true; created?: boolean } | { ok: false; error: string };

  /** Runs one draft action at a time, then reloads the page data whatever the outcome. */
  async function run(
    kind: "start" | "discard",
    action: () => Promise<Outcome>,
    onDone: (result: Outcome) => void,
  ) {
    if (working.current) return false;
    working.current = true;
    setBusy(kind);
    let ok = false;
    try {
      const result = await action();
      await invalidateTemplates(queryClient);
      ok = result.ok;
      onDone(result);
    } catch {
      toast.error(m.toast.failed);
    }
    working.current = false;
    setBusy(null);
    return ok;
  }

  const start = () =>
    run(
      "start",
      () => startDraft(),
      (result) => {
        if (!result.ok) return void toast.error(m.toast.failed);
        // Someone else's draft already existed: nothing was created.
        if (result.created === false) toast.info(m.toast.existing);
        else toast.success(m.toast.started);
      },
    );

  // Read-only until a draft exists: the pencil and the dialog's Edit start the draft first, then open the editor.
  async function edit(ref: NodeRef) {
    if (draft || (await start())) setEditing(ref);
  }

  const viewedNode = data && viewing ? findNode(data, viewing) : null;
  const editedNode = data && editing ? findNode(data, editing) : null;
  const open = (itemRow: PageItem) =>
    itemRow.subItems.length > 0
      ? select({ stage: stage?.stage ?? "", item: itemRow.id })
      : setViewing({ itemId: itemRow.id, subId: null });

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={m.title}
        description={m.description}
        breadcrumbLabel={dictionary.sidebar.taskTemplates}
        breadcrumbs={[
          { label: dictionary.sidebar.taskTemplates, href: "/task-templates" },
          { label: m.title },
        ]}
      >
        {data ? (
          <div className="flex flex-wrap items-center gap-2">
            {draft && (
              <Badge variant="warning" className="text-xs">
                {m.draftBadge}
              </Badge>
            )}
            <Badge variant="secondary" className="text-xs">
              {m.revisionBadge
                .replace("{revision}", String(data.liveRevision))
                .replace("{date}", published)}
            </Badge>
          </div>
        ) : (
          <SkeletonBlock className="h-[22px] w-48 rounded-full" />
        )}
      </WorkspacePageHeader>
      <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[13rem_minmax(0,1fr)] xl:px-8 2xl:grid-cols-[13rem_minmax(0,1fr)_20rem]">
        <Panel title={m.stages.title} className="self-start">
          {!data ? (
            <div aria-busy="true" className="space-y-2">
              <LoadingStatus />
              {Array.from({ length: 6 }, (_, i) => (
                <SkeletonBlock key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <nav aria-label={m.stages.label}>
              <ul className="-mx-2 space-y-1">
                {data.stages.map((s) => (
                  <li key={s.stage}>
                    <button
                      type="button"
                      aria-current={s.stage === stage?.stage || undefined}
                      onClick={() => select({ stage: s.stage, item: null })}
                      className={cn(
                        "flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm font-medium transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring",
                        s.stage === stage?.stage &&
                          "bg-primary-tint text-primary-hover",
                      )}
                    >
                      <span>{l.stage(s.stage)}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {s.items.length}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </Panel>
        <div className="min-w-0 space-y-5">
          {draft && (
            <p
              role="note"
              className="rounded-xl bg-primary-tint px-4 py-3 text-sm font-medium text-primary-hover"
            >
              {m.draftBanner.replace(
                "{revision}",
                String(data?.liveRevision ?? ""),
              )}
            </p>
          )}
          {!data || !stage ? (
            <Card className="overflow-hidden">
              <CardContent className="p-0">
                <TableSkeleton
                  rows={6}
                  label={m.items.title}
                  className="min-w-2xl"
                  compact
                  columns={[
                    {
                      label: m.columns.item,
                      placeholder: "text",
                      width: "w-40",
                    },
                    {
                      label: m.columns.kind,
                      placeholder: "text",
                      width: "w-20",
                    },
                    {
                      label: m.columns.who,
                      placeholder: "text",
                      width: "w-16",
                    },
                    {
                      label: m.columns.completion,
                      placeholder: "text",
                      width: "w-20",
                    },
                    {
                      label: m.columns.appliesTo,
                      placeholder: "text",
                      width: "w-24",
                    },
                    {
                      label: m.columns.subItems,
                      placeholder: "text",
                      width: "w-8",
                    },
                  ]}
                />
              </CardContent>
            </Card>
          ) : (
            <>
              <NodeTable
                title={l.stage(stage.stage)}
                label={m.items.label.replace("{stage}", l.stage(stage.stage))}
                rows={stage.items}
                selectedId={item?.id}
                withSubItems
                onOpen={(node) => {
                  const row = stage.items.find((i) => i.id === node.id);
                  if (row) open(row);
                }}
                onEdit={(node) => void edit({ itemId: node.id, subId: null })}
              />
              {item && (
                <NodeTable
                  title={<TemplateText text={item.text.title} />}
                  label={m.subItems.label.replace("{item}", () =>
                    l.text(item.text.title),
                  )}
                  rows={item.subItems}
                  onOpen={(node) =>
                    setViewing({ itemId: item.id, subId: node.id })
                  }
                  onEdit={(node) =>
                    void edit({ itemId: item.id, subId: node.id })
                  }
                />
              )}
            </>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-5 md:grid-cols-3 lg:col-span-2 2xl:col-span-1 2xl:grid-cols-1">
          <Panel title={m.revisionCard.title}>
            {data ? (
              <Rows
                rows={[
                  [m.revisionCard.live, `v${data.liveRevision}`],
                  [m.revisionCard.published, published],
                ]}
              />
            ) : (
              <div aria-busy="true" className="space-y-3">
                <LoadingStatus />
                <SkeletonBlock className="h-5 w-full" />
                <SkeletonBlock className="h-5 w-full" />
              </div>
            )}
          </Panel>
          <Panel title={m.draftCard.title}>
            {!data ? (
              <div aria-busy="true" className="space-y-3">
                <LoadingStatus />
                <SkeletonBlock className="h-5 w-full" />
                <SkeletonBlock className="h-9 w-24" />
              </div>
            ) : draft ? (
              <div className="space-y-4">
                <p className="text-sm font-medium wrap-anywhere">
                  {m.draftCard.info
                    .replace("{name}", () => draft.updatedByName)
                    .replace("{date}", formatTimestamp(draft.updatedAt))}
                </p>
                <Button
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => setDiscardOpen(true)}
                >
                  {m.draftCard.discard}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  {m.draftCard.none}
                </p>
                <Button disabled={busy !== null} onClick={() => void start()}>
                  {busy === "start" && (
                    <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                  )}
                  {busy === "start" ? m.draftCard.starting : m.draftCard.start}
                </Button>
              </div>
            )}
          </Panel>
          <Panel title={m.history.title}>
            <p className="py-2 text-sm text-muted-foreground">
              {m.history.empty}
            </p>
          </Panel>
        </div>
      </div>
      {viewing && viewedNode && (
        <NodeDialog
          key={`${viewing.itemId}/${viewing.subId}`}
          node={viewedNode}
          open
          onOpenChange={(next) => {
            if (next) return;
            setViewing(null);
            // Leave the link that opened it, so the URL matches the page again.
            if (singleId && stage) router.replace(hrefFor(stage.stage, null));
          }}
          onEdit={() => void edit(viewing)}
        />
      )}
      {editedNode && draft && (
        <TextEditDialog
          node={editedNode}
          version={draft.version}
          open
          onOpenChange={(next) => !next && setEditing(null)}
          onSaved={() => void invalidateTemplates(queryClient)}
          onDraftGone={() => void invalidateTemplates(queryClient)}
        />
      )}
      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title={m.discard.title}
        description={m.discard.description}
        cancelLabel={m.discard.cancel}
        confirmLabel={m.discard.confirm}
        pendingLabel={m.discard.pending}
        isPending={busy === "discard"}
        onConfirm={() =>
          draft &&
          void run(
            "discard",
            () => discardDraft({ version: draft.version }),
            (result) => {
              // A draft someone else already discarded is the state we wanted.
              if (result.ok) toast.success(m.toast.discarded);
              else if (result.error === "NO_DRAFT")
                toast.info(m.toast.alreadyGone);
              else
                toast.error(
                  result.error === "STALE_VERSION"
                    ? m.toast.stale
                    : m.toast.failed,
                );
            },
          ).then(() => setDiscardOpen(false))
        }
      />
    </main>
  );
}
