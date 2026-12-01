"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { LoaderCircle, Pencil } from "lucide-react";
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
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { formatTimestamp } from "@/features/universities/format";
import {
  addItem,
  addSubItem,
  deleteNode,
  discardDraft,
  moveNode,
  setApplies,
  startDraft,
} from "../actions";
import { draftErrorMessage, useTemplateLabels } from "../labels";
import {
  invalidateTemplates,
  taskTemplateKeys,
  useRevisionPage,
  useTemplateHistory,
  useTemplatePage,
} from "../queries";
import type { PageItem, PageNode, TemplatePage, Text } from "../schemas";
type StageKey = TemplatePage["stages"][number]["stage"];
import { AddNodeDialog, type NewNode } from "./AddNodeDialog";
import { AppliesDialog } from "./AppliesDialog";
import type { AppliesInput } from "./AppliesPicker";
import { SamplePlanCard } from "./SamplePlanCard";
import { NodeDialog } from "./NodeDialog";
import { PublishDialog } from "./PublishDialog";
import { StageItems, type RowActions } from "./StageItems";
import { TextEditDialog } from "./TextEditDialog";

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

/** Where a publish problem's key lives: an item's id, task or step key (or its sub-item's); a task key last, since a stage's items share it. */
function locate(page: TemplatePage, key: string) {
  const rows = page.stages.flatMap(({ stage, items }) =>
    items.map((item) => ({ stage, item, nodes: [item, ...item.subItems] })),
  );
  return (
    rows.find((r) => r.nodes.some((n) => n.id === key || n.stepKey === key)) ??
    rows.find((r) => r.nodes.some((n) => n.taskKey === key))
  );
}

/** The title of a problem's item, or of its paper inside that item (paper codes repeat across steps). */
function titleIn(
  page: TemplatePage,
  text: (t: Text) => string,
  nodeKey?: string,
  paperCode?: string,
) {
  const found = nodeKey ? locate(page, nodeKey) : undefined;
  const node =
    found?.nodes.find((n) => n.id === nodeKey || n.stepKey === nodeKey) ??
    found?.item;
  if (!node) return undefined;
  if (!paperCode) return text(node.text.title);
  const paper = node.papers.find((p) => p.code === paperCode);
  return paper && text(paper.title);
}

function Panel({
  title,
  action,
  children,
  className,
  compact = false,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Side-column cards: tighter padding and a smaller title. */
  compact?: boolean;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader
        className={cn(
          "min-h-12 flex-row items-center justify-between gap-2 pb-2",
          compact && "min-h-0 px-4 pt-4",
        )}
      >
        <CardTitle className={cn(compact && "text-base")}>{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className={cn("pt-0", compact && "px-4 pb-4")}>
        {children}
      </CardContent>
    </Card>
  );
}

type Revision = NonNullable<
  ReturnType<typeof useTemplateHistory>["data"]
>["revisions"][number];

/** Published revisions, newest first; each links to its read-only view. */
function HistoryList({
  revisions,
  current,
  liveRevision,
  onOpen,
}: {
  revisions: Revision[];
  current: number | null;
  liveRevision: number | undefined;
  onOpen?: () => void;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  const pathname = usePathname();
  return (
    <ul aria-label={m.history.label} className="-mx-2 space-y-0.5">
      {revisions.map((r) => (
        <li key={r.revision}>
          <Link
            href={`${pathname}?revision=${r.revision}`}
            onClick={onOpen}
            aria-current={r.revision === current || undefined}
            aria-label={m.history.open.replace("{revision}", String(r.revision))}
            className={cn(
              "block rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring",
              r.revision === current && "bg-primary-tint text-primary-hover",
            )}
          >
            <span className="flex items-center gap-2 font-semibold">
              v{r.revision}
              {r.revision === liveRevision && (
                <Badge variant="tint" className="text-xs">
                  {m.history.live}
                </Badge>
              )}
            </span>
            <span className="block text-xs text-muted-foreground wrap-anywhere">
              {[
                r.publishedByName ?? m.history.seeded,
                formatTimestamp(r.publishedAt),
                r.publishedByName === null
                  ? null
                  : (r.changes === 1
                      ? m.history.changesOne
                      : m.history.changesMany
                    ).replace("{count}", String(r.changes)),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const HISTORY_SHOWN = 4;

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2 text-sm first:pt-0 last:pb-0"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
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
  const live = useTemplatePage().data;
  const historyQuery = useTemplateHistory();
  const history = historyQuery.data;
  // `?revision=N` shows a published revision in the same layout, read-only.
  const revisionParam = Number(params.get("revision"));
  const revision =
    Number.isInteger(revisionParam) && revisionParam > 0 ? revisionParam : null;
  const readOnly = revision !== null;
  const revisionData = useRevisionPage(revision).data;
  const data: TemplatePage | undefined = readOnly
    ? revisionData && {
        liveRevision: live?.liveRevision ?? revisionData.revision,
        publishedAt: revisionData.publishedAt,
        draft: null,
        stages: revisionData.stages,
      }
    : live;

  const [viewing, setViewing] = useState<NodeRef | null>(null);
  const [editing, setEditing] = useState<NodeRef | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [busy, setBusy] = useState<"start" | "discard" | "edit" | null>(null);
  const [adding, setAdding] = useState<
    { stage: StageKey } | { item: PageItem } | null
  >(null);
  const [applying, setApplying] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [deleting, setDeleting] = useState<{
    node: PageNode | PageItem;
    parent: PageItem | null;
  } | null>(null);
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
    if (revision !== null) query.set("revision", String(revision));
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
  // `suppress`: an item whose sub-items were just deleted becomes single; it collapses instead of opening.
  const [suppress, setSuppress] = useState<string | null>(null);
  if (singleId !== openedFor && data) {
    setOpenedFor(singleId);
    if (singleId && singleId === suppress) setSuppress(null);
    else if (singleId) setViewing({ itemId: singleId, subId: null });
  }

  const published = data ? formatTimestamp(data.publishedAt) : "";
  const draft = data?.draft ?? null;

  // If the draft goes away while its editor is open (someone discarded it), close the editor and say so.
  const [goneCount, setGoneCount] = useState(0);
  if (
    (editing !== null || applying !== null) &&
    data &&
    !readOnly &&
    !data.draft
  ) {
    setEditing(null);
    setApplying(null);
    setGoneCount(goneCount + 1);
  }
  useEffect(() => {
    if (goneCount > 0) toast.error(m.toast.gone);
  }, [goneCount, m.toast.gone]);

  type Outcome = { ok: true; created?: boolean } | { ok: false; error: string };

  /** The one runner: one action at a time, one busy state, and the page reloads once afterwards whatever the outcome. */
  async function run(
    kind: "start" | "discard" | "edit",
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

  const failure = (code: string) => draftErrorMessage(code, dictionary);

  /** A published revision becomes the draft. A draft that exists already asks first (DRAFT_EXISTS), then replaces it. */
  function startFromRevision(replace: boolean) {
    if (revision === null) return;
    return run(
      "start",
      async () => {
        if (!replace) return startDraft({ fromRevision: revision });
        const result = await startDraft({
          fromRevision: revision,
          replace: true,
          version: live?.draft?.version,
        });
        // The draft was discarded meanwhile: there is nothing to replace.
        return !result.ok && result.error === "NO_DRAFT"
          ? startDraft({ fromRevision: revision })
          : result;
      },
      (result) => {
        if (result.ok) {
          toast.success(
            m.toast.startedFrom.replace("{revision}", String(revision)),
          );
          router.push(pathname);
        } else if (result.error === "DRAFT_EXISTS") setReplacing(true);
        else toast.error(failure(result.error));
        if (result.ok || replace) setReplacing(false);
      },
    );
  }

  /** A problem's link: close the dialog and show its item. */
  function openProblem(key: string | undefined) {
    setPublishing(false);
    const found = data && key ? locate(data, key) : undefined;
    if (found) select({ stage: found.stage, item: found.item.id });
  }

  /** A structure action: success text on ok, otherwise the shared message for its code. */
  const act = (action: () => Promise<Outcome>, success: string) =>
    run("edit", action, (result) =>
      result.ok ? toast.success(success) : toast.error(failure(result.error)),
    );

  /**
   * Returns the draft's version. Without a draft it starts one first, like the pencil; if someone else's draft
   * turns up instead, the page was showing the wrong revision, so nothing is applied (null).
   */
  async function ensureDraft() {
    if (draft) return draft.version;
    let version: number | null = null;
    await run(
      "start",
      async () => {
        const result = await startDraft();
        if (result.ok && result.created) version = result.version;
        return result;
      },
      (result) => {
        if (!result.ok) return void toast.error(failure(result.error));
        if (result.created === false) toast.info(m.toast.joined);
        else toast.success(m.toast.started);
      },
    );
    return version;
  }

  // Read-only until a draft exists: the pencil and the dialog's Edit start the draft first, then open the editor.
  async function edit(ref: NodeRef) {
    if ((await ensureDraft()) !== null) setEditing(ref);
  }

  const targetOf = (node: PageNode) => ({
    taskKey: node.taskKey,
    stepKey: node.stepKey ?? undefined,
  });

  const actions: RowActions = {
    onOpen: (node, parent) => {
      if (parent) return setViewing({ itemId: parent.id, subId: node.id });
      const row = stage?.items.find((i) => i.id === node.id);
      if (!row) return;
      // Expand or collapse; one pushed history entry, so Back undoes it.
      if (row.subItems.length > 0)
        select({
          stage: stage?.stage ?? "",
          item: row.id === item?.id ? null : row.id,
        });
      else setViewing({ itemId: row.id, subId: null });
    },
    onDetails: (node, parent) =>
      setViewing({
        itemId: parent?.id ?? node.id,
        subId: parent ? node.id : null,
      }),
    onEdit: (node, parent) =>
      void edit({
        itemId: parent?.id ?? node.id,
        subId: parent ? node.id : null,
      }),
    onAddSub: (row) =>
      void ensureDraft().then((v) => v !== null && setAdding({ item: row })),
    onApplies: (row) =>
      void ensureDraft().then((v) => v !== null && setApplying(row.id)),
    onMove: (node, _parent, direction) =>
      void ensureDraft().then(
        (version) =>
          version !== null &&
          act(
            () => moveNode({ version, target: targetOf(node), direction }),
            direction === "up" ? m.toast.movedUp : m.toast.movedDown,
          ),
      ),
    onDelete: (node, parent) =>
      void ensureDraft().then(
        (v) => v !== null && setDeleting({ node, parent }),
      ),
  };

  async function submitNew(node: NewNode) {
    const target = adding;
    if (!draft || !target) return false;
    const input = { version: draft.version, ...node };
    const done =
      "item" in target
        ? await act(
            () => addSubItem({ ...input, itemId: target.item.id }),
            m.toast.subItemAdded,
          )
        : await act(
            () => addItem({ ...input, stage: target.stage }),
            m.toast.itemAdded,
          );
    // The new sub-item shows right away: open its item.
    if (done && "item" in target && item?.id !== target.item.id)
      select({ stage: stage?.stage ?? "", item: target.item.id });
    return done;
  }

  /** The dialog shows stale, gone and other failures itself, so this only toasts the success. */
  async function submitApplies(applies: AppliesInput): Promise<Outcome> {
    const node = applyingNode;
    if (!draft || !node) return { ok: false, error: "NO_DRAFT" };
    let outcome: Outcome = { ok: false, error: "FAILED" };
    await run(
      "edit",
      async () =>
        (outcome = await setApplies({
          version: draft.version,
          target: targetOf(node),
          applies,
        })),
      (result) => result.ok && toast.success(m.toast.appliesSaved),
    );
    return outcome;
  }

  // What a delete takes with it, named in the confirm: sub-items and papers.
  const deleteText = (() => {
    if (!deleting) return "";
    const { node } = deleting;
    const subs = "subItems" in node ? node.subItems : [];
    const papers =
      node.papers.length + subs.reduce((n, s) => n + s.papers.length, 0);
    return [
      m.delete.description,
      subs.length > 0
        ? m.delete.children.replace("{list}", () =>
            subs.map((s) => l.text(s.text.title)).join(", "),
          )
        : "",
      papers > 0 ? m.delete.papers.replace("{count}", String(papers)) : "",
    ]
      .filter(Boolean)
      .join(" ");
  })();

  const viewedNode = data && viewing ? findNode(data, viewing) : null;
  const editedNode = data && editing ? findNode(data, editing) : null;
  const applyingNode =
    data && applying ? findNode(data, { itemId: applying, subId: null }) : null;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {m.title}
            {draft && !readOnly && (
              <Badge variant="warning" className="text-xs">
                {m.draftBadge}
              </Badge>
            )}
          </span>
        }
        description={m.description}
        breadcrumbLabel={dictionary.sidebar.taskTemplates}
        breadcrumbs={[
          { label: dictionary.sidebar.taskTemplates, href: "/task-templates" },
          { label: m.title },
        ]}
        actions={
          readOnly ? undefined : !data ? (
            <SkeletonBlock className="h-9 w-24 rounded-lg" />
          ) : draft ? (
            <>
              {/* Beside the buttons, so the sticky header keeps one height. */}
              <p className="text-xs text-muted-foreground wrap-anywhere">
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
              <Button
                disabled={busy !== null}
                onClick={() => setPublishing(true)}
              >
                {m.draftCard.publish}
              </Button>
            </>
          ) : (
            <Button
              disabled={busy !== null}
              onClick={() => void ensureDraft()}
            >
              {busy === "start" ? (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Pencil aria-hidden="true" />
              )}
              {busy === "start" ? m.draftCard.starting : m.draftCard.start}
            </Button>
          )
        }
      />
      <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[13rem_minmax(0,1fr)] xl:px-8 2xl:grid-cols-[13rem_minmax(0,1fr)_18rem]">
        <Panel title={m.stages.title} className="self-start xl:sticky xl:top-36">
          {!data ? (
            <div aria-busy="true" className="space-y-2">
              <LoadingStatus />
              {Array.from({ length: 6 }, (_, i) => (
                <SkeletonBlock key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <nav aria-label={m.stages.label}>
              <ul className="-mx-2 flex gap-1 overflow-x-auto px-2 lg:block lg:space-y-1 lg:overflow-visible">
                {data.stages.map((s) => (
                  <li key={s.stage}>
                    <button
                      type="button"
                      aria-current={s.stage === stage?.stage || undefined}
                      onClick={() => select({ stage: s.stage, item: null })}
                      className={cn(
                        "flex min-h-9 w-auto shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2 text-left text-sm lg:w-full font-medium transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring",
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
          {readOnly && data && (
            <div
              role="note"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/60 px-4 py-3 text-sm font-medium"
            >
              <p>
                {m.revisionView.banner.replace("{revision}", String(revision))}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push(pathname)}
                >
                  {m.revisionView.back}
                </Button>
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void startFromRevision(false)}
                >
                  {busy === "start" && (
                    <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                  )}
                  {busy === "start"
                    ? m.revisionView.starting
                    : m.revisionView.start}
                </Button>
              </div>
            </div>
          )}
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
                      label: m.columns.actions,
                      placeholder: "text",
                      width: "w-8",
                    },
                  ]}
                />
              </CardContent>
            </Card>
          ) : (
            <StageItems
              stage={l.stage(stage.stage)}
              items={stage.items}
              expandedId={item?.id ?? null}
              actions={actions}
              disabled={busy !== null}
              readOnly={readOnly}
              onAddItem={() =>
                void ensureDraft().then(
                  (v) => v !== null && setAdding({ stage: stage.stage }),
                )
              }
            />
          )}
        </div>
        {/* From 2xl it is a side column that stays in view under the sticky header. */}
        <aside className="grid min-w-0 content-start gap-3 md:grid-cols-2 lg:col-span-2 2xl:sticky 2xl:top-36 2xl:col-span-1 2xl:max-h-[calc(100dvh-10rem)] 2xl:grid-cols-1 2xl:self-start 2xl:overflow-y-auto">
          {!readOnly && (
            <>
              <Panel title={m.revisionCard.title} compact>
                {data ? (
                  <Rows
                    rows={[
                      [m.revisionCard.live, `v${data.liveRevision}`],
                      [m.revisionCard.published, published],
                    ]}
                  />
                ) : (
                  <div aria-busy="true" className="space-y-2">
                    <LoadingStatus />
                    <SkeletonBlock className="h-5 w-full" />
                    <SkeletonBlock className="h-5 w-full" />
                  </div>
                )}
              </Panel>
              <Panel
                title={dictionary.taskTemplates.applies.preview.title}
                compact
              >
                <SamplePlanCard />
              </Panel>
            </>
          )}
          <Panel
            title={m.history.title}
            compact
            action={
              history && history.revisions.length > HISTORY_SHOWN ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="-me-2 h-7 px-2 text-xs"
                  onClick={() => setHistoryOpen(true)}
                >
                  {m.history.viewAll}
                </Button>
              ) : undefined
            }
          >
            {historyQuery.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {m.history.failed}
              </p>
            ) : !history ? (
              <div aria-busy="true" className="space-y-2">
                <LoadingStatus />
                <SkeletonBlock className="h-5 w-full" />
              </div>
            ) : history.revisions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {m.history.empty}
              </p>
            ) : (
              <HistoryList
                revisions={history.revisions.slice(0, HISTORY_SHOWN)}
                current={revision}
                liveRevision={live?.liveRevision}
              />
            )}
          </Panel>
        </aside>
      </div>
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent closeLabel={dictionary.taskTemplates.dialog.close}>
          <DialogTitle>{m.history.title}</DialogTitle>
          <div className="mt-4">
            {history && (
              <HistoryList
                revisions={history.revisions}
                current={revision}
                liveRevision={live?.liveRevision}
                onOpen={() => setHistoryOpen(false)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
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
          readOnly={readOnly}
          onEdit={readOnly ? undefined : () => void edit(viewing)}
          onEditApplies={
            viewing.subId === null && !readOnly
              ? () =>
                  void ensureDraft().then(
                    (v) => v !== null && setApplying(viewing.itemId),
                  )
              : undefined
          }
          version={draft?.version ?? null}
          onEnsureDraft={ensureDraft}
          onSaved={() => invalidateTemplates(queryClient)}
          onDraftGone={() => void invalidateTemplates(queryClient)}
        />
      )}
      {editedNode && draft && (
        <TextEditDialog
          node={editedNode}
          version={draft.version}
          open
          onOpenChange={(next) => !next && setEditing(null)}
          onSaved={() => invalidateTemplates(queryClient)}
          onDraftGone={() => void invalidateTemplates(queryClient)}
        />
      )}
      {applyingNode && draft && (
        <AppliesDialog
          key={applyingNode.id}
          title={l.text(applyingNode.text.title)}
          applies={applyingNode.applies}
          open
          onOpenChange={(next) => !next && setApplying(null)}
          onSubmit={submitApplies}
        />
      )}
      {adding && draft && (
        <AddNodeDialog
          key={"item" in adding ? adding.item.id : adding.stage}
          mode={"item" in adding ? "subItem" : "item"}
          parentTitle={
            "item" in adding
              ? l.text(adding.item.text.title)
              : l.stage(adding.stage)
          }
          open
          onOpenChange={(next) => !next && setAdding(null)}
          onSubmit={submitNew}
        />
      )}
      {publishing && draft && data && (
        <PublishDialog
          onOpenChange={setPublishing}
          onOpenProblem={(p) => openProblem(p.nodeKey)}
          titleFor={(nodeKey, paperCode) =>
            titleIn(data, l.text, nodeKey, paperCode)
          }
          canOpen={(p) => !!p.nodeKey && !!locate(data, p.nodeKey)}
        />
      )}
      <ConfirmDialog
        open={replacing}
        onOpenChange={setReplacing}
        title={m.replace.title}
        description={m.replace.description.replace(
          "{revision}",
          String(revision ?? ""),
        )}
        cancelLabel={m.replace.cancel}
        confirmLabel={m.replace.confirm}
        pendingLabel={m.replace.pending}
        isPending={busy === "start"}
        onConfirm={() => void startFromRevision(true)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={m.delete.title.replace("{title}", () =>
          deleting ? l.text(deleting.node.text.title) : "",
        )}
        description={deleteText}
        cancelLabel={m.discard.cancel}
        confirmLabel={m.delete.confirm}
        pendingLabel={m.delete.pending}
        isPending={busy === "edit"}
        onConfirm={() => {
          if (!deleting || !draft) return;
          const { node, parent } = deleting;
          // An item left with one step has no sub-items; suppress its dialog doesn't pop up on the refetch.
          if (parent) setSuppress(parent.id);
          void act(
            () =>
              deleteNode({ version: draft.version, target: targetOf(node) }),
            m.toast.deleted,
          ).then((ok) => {
            setDeleting(null);
            if (!ok) setSuppress(null);
            if (!ok || !parent || !stage) return;
            // Collapse only if the item really has no sub-items left (the page was just refetched).
            const left = queryClient
              .getQueryData<TemplatePage>(taskTemplateKeys.page())
              ?.stages.find((s) => s.stage === stage.stage)
              ?.items.find((i) => i.id === parent.id)?.subItems.length;
            if (!left)
              router.replace(hrefFor(stage.stage, null), { scroll: false });
          });
        }}
      />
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
              else toast.error(failure(result.error));
            },
          ).then(() => setDiscardOpen(false))
        }
      />
    </main>
  );
}
