"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  EllipsisVertical,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { AppliesTo } from "./AppliesTo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRouteNames } from "@/features/universities/route-names";
import { useLocale } from "@/providers/locale-provider";
import { deletePaper, movePaper } from "../actions";
import { taskTemplateKeys } from "../queries";
import {
  describeWarning,
  draftErrorMessage,
  kindIcon,
  requirementVariant,
  useTemplateLabels,
} from "../labels";
import type { PageNode } from "../schemas";
import { PaperDialog } from "./PaperDialog";
import { TemplateText } from "./TemplateText";
import { TemplateTextCard } from "./TemplateTextCard";

type Paper = PageNode["papers"][number];

/**
 * An item or sub-item with its papers. "Edit text" calls `onEdit`; the caller owns the text editor.
 * Papers of an upload step are added, edited, moved and deleted here, in the draft.
 */
export function NodeDialog({
  node,
  open,
  onOpenChange,
  onEdit,
  onEditApplies,
  readOnly = false,
  version,
  onEnsureDraft,
  onSaved,
  onDraftGone,
}: {
  node: PageNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Absent in a read-only revision: no Edit button. */
  onEdit?: () => void;
  /** Opens the item's Applies-to editor; given for items only (a sub-item follows its item). */
  onEditApplies?: () => void;
  /** A published revision: papers cannot be added, edited, moved or deleted. */
  readOnly?: boolean;
  /** The draft's version; null while there is no draft (paper controls then start it first). */
  version: number | null;
  /** Starts (or joins) the draft and returns its version; null when it could not. */
  onEnsureDraft: () => Promise<number | null>;
  /** Called once after each successful paper change; the caller invalidates the page. Return the refetch promise: the controls stay busy until it settles. */
  onSaved: (version: number) => void | Promise<unknown>;
  /** The draft was discarded by someone else. */
  onDraftGone?: () => void;
}) {
  const { dictionary } = useLocale();
  const { routes } = useRouteNames();
  const t = dictionary.taskTemplates.dialog;
  const l = dictionary.taskTemplates.labels;
  const label = useTemplateLabels();
  const queryClient = useQueryClient();
  const busyRef = useRef(false);
  const [paperEditor, setPaperEditor] = useState<
    { paper: Paper | null } | undefined
  >();
  const [deleting, setDeleting] = useState<Paper | null>(null);
  const [busy, setBusy] = useState(false);
  const canEditPapers =
    !readOnly && node.kind === "upload" && node.stepKey !== null;
  const groups = [
    ...new Set(node.papers.flatMap((p) => (p.group ? [p.group] : []))),
  ];

  /** Runs one paper action on the draft; shows the outcome as a toast. */
  async function runPaper(
    act: (
      v: number,
      target: { taskKey: string; stepKey: string; code: string },
    ) => Promise<{ ok: true; version: number } | { ok: false; error: string }>,
    paper: Paper,
    success: string,
  ) {
    if (busyRef.current || node.stepKey === null) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const v = version ?? (await onEnsureDraft());
      if (v === null)
        return void toast.error(draftErrorMessage("FAILED", dictionary));
      const result = await act(v, {
        taskKey: node.taskKey,
        stepKey: node.stepKey,
        code: paper.code,
      });
      if (result.ok) {
        toast.success(success);
        // Stay busy until the page has refetched, so the next action acts on the new order.
        await Promise.resolve(onSaved(result.version)).catch(() => undefined);
        return;
      }
      if (result.error === "NO_DRAFT") onDraftGone?.();
      else if (result.error === "STALE_VERSION" || result.error === "NOT_FOUND")
        await queryClient
          .refetchQueries({ queryKey: taskTemplateKeys.all, type: "active" })
          .catch(() => undefined);
      toast.error(draftErrorMessage(result.error, dictionary));
    } catch {
      toast.error(draftErrorMessage("FAILED", dictionary));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const Icon = node.kind ? kindIcon[node.kind] : null;
  const columns = [
    t.columns.paper,
    t.columns.group,
    t.columns.requirement,
    t.columns.slots,
    t.columns.minimumFiles,
    t.columns.appliesTo,
  ];
  const plain = (p: Paper) =>
    label.text(p.title).replace(/\{\{(\w+)\}\}/g, "$1");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t.close}
        className="flex max-h-[calc(100dvh-2rem)] max-w-5xl flex-col overflow-hidden"
      >
        {/* Header: the kind's icon, the title, its key and a lock when the app depends on it. */}
        <div className="flex items-start gap-3 pe-8">
          {Icon && (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-tint text-primary-hover">
              <Icon aria-hidden="true" className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="pr-0 wrap-anywhere">
                <TemplateText text={node.text.title} />
              </DialogTitle>
              {node.protected && (
                <Badge
                  variant="secondary"
                  className="gap-1 text-xs"
                  title={dictionary.taskTemplates.master.protected}
                >
                  <Lock aria-hidden="true" className="size-3" />
                  {t.protectedBadge}
                </Badge>
              )}
            </div>
            <DialogDescription className="mt-0.5 font-mono text-xs wrap-anywhere">
              {l.itemId}: {node.stepKey ?? node.taskKey}
            </DialogDescription>
          </div>
        </div>
        <div className="-mx-6 mt-5 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pb-5">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-4">
            {(
              [
                [t.facts.kind, node.kind ? label.kind(node.kind) : "—"],
                [t.facts.who, label.actor(node.actor)],
                [t.facts.completion, label.completion(node.completion)],
                [
                  t.facts.requirement,
                  <Badge
                    key="req"
                    variant={node.required ? "tint" : "secondary"}
                    className="text-xs"
                  >
                    {label.requirement(node.required ? "required" : "optional")}
                  </Badge>,
                ],
              ] as const
            ).map(([name, value]) => (
              <div key={name} className="min-w-0 bg-card px-4 py-3">
                <dt className="text-xs font-medium text-muted-foreground">
                  {name}
                </dt>
                <dd className="mt-1 text-sm font-semibold wrap-anywhere">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-3">
            <div className="min-w-0 space-y-1">
              <h3 className="text-xs font-medium text-muted-foreground">
                {l.appliesToLabel}
              </h3>
              <div className="text-sm font-semibold">
                <AppliesTo applies={node.applies} warnings={node.warnings} />
              </div>
            </div>
            {onEditApplies && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onEditApplies}
              >
                <MapPin aria-hidden="true" />
                {t.editApplies}
              </Button>
            )}
          </section>
          {node.warnings.length > 0 && (
            <Alert
              role="note"
              className="bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <AlertDescription>
                <p className="font-semibold">{t.warningsTitle}</p>
                <ul className="mt-1 list-disc ps-4">
                  {node.warnings.map((w, i) => (
                    <li key={i} className="wrap-anywhere">
                      {describeWarning(w, node.applies, dictionary, routes)}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          <TemplateTextCard
            content={{
              description: node.text.description,
              guidance: node.text.guidance,
            }}
          />
          {(node.papers.length > 0 || canEditPapers) && (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-base font-semibold">
                  {t.papersTitle}
                  {node.papers.length > 0 && (
                    <Badge variant="secondary" className="text-xs tabular-nums">
                      {node.papers.length}
                    </Badge>
                  )}
                </h3>
                {canEditPapers && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setPaperEditor({ paper: null })}
                  >
                    <Plus aria-hidden="true" />
                    {t.addPaper}
                  </Button>
                )}
              </div>
              {node.papers.length === 0 && (
                <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                  {t.noPapers}
                </p>
              )}
              {node.papers.length > 0 && (
                <div className="overflow-hidden rounded-xl border">
                  <Table
                    className="min-w-3xl"
                    aria-label={t.papersLabel}
                    compact
                  >
                    <TableHeader>
                      <TableRow>
                        {columns.map((c) => (
                          <TableHead
                            key={c}
                            numeric={c === t.columns.minimumFiles}
                          >
                            {c}
                          </TableHead>
                        ))}
                        {canEditPapers && (
                          <TableHead className="sticky end-0 w-12 bg-muted">
                            <span className="sr-only">{t.columnActions}</span>
                          </TableHead>
                        )}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {node.papers.map((paper, index) => (
                        <TableRow key={paper.code}>
                          <TableCell className="min-w-52">
                            <span className="font-semibold wrap-anywhere">
                              <TemplateText text={paper.title} />
                            </span>
                            {paper.protected && (
                              <Lock
                                role="img"
                                aria-label={t.locked}
                                className="ms-1.5 inline size-3.5 align-[-1px] text-muted-foreground"
                              >
                                <title>{t.locked}</title>
                              </Lock>
                            )}
                            <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                              {paper.code}
                            </p>
                            {paper.warnings.map((w, i) => (
                              <p
                                key={i}
                                className="mt-1 flex items-start gap-1.5 text-xs font-medium text-amber-800 wrap-anywhere dark:text-amber-300"
                              >
                                <TriangleAlert
                                  role="img"
                                  aria-label={t.warningLabel}
                                  className="mt-px size-3.5 shrink-0"
                                />
                                {describeWarning(w, paper.applies, dictionary, routes)}
                              </p>
                            ))}
                          </TableCell>
                          <TableCell className="min-w-36">
                            {paper.group ? (
                              label.group(paper.group)
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={requirementVariant[paper.requirement]}
                            >
                              {label.requirement(paper.requirement)}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {paper.slots.length ? (
                              paper.slots
                                .map((id, i) => {
                                  const named = paper.guide?.samples?.find(
                                    (s) => s.id === id,
                                  );
                                  return named
                                    ? label.text(named.label)
                                    : id === "front" || id === "back"
                                      ? label.slot(id)
                                      : dictionary.taskTemplates.guide.sideN.replace(
                                          "{n}",
                                          String(i + 1),
                                        );
                                })
                                .join(" · ")
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell numeric>{paper.minimumFiles}</TableCell>
                          <TableCell>
                            <AppliesTo
                              applies={paper.applies}
                              warnings={paper.warnings}
                            />
                          </TableCell>
                          {canEditPapers && (
                            <TableCell className="sticky end-0 bg-card text-end">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={busy}
                                    className="size-8 rounded-lg p-0"
                                    aria-label={t.rowActions.replace(
                                      "{title}",
                                      () => plain(paper),
                                    )}
                                  >
                                    <EllipsisVertical aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                  align="end"
                                  className="min-w-44"
                                >
                                  <DropdownMenuItem
                                    onSelect={() => setPaperEditor({ paper })}
                                  >
                                    <Pencil aria-hidden="true" />
                                    {t.edit}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    disabled={index === 0}
                                    onSelect={() =>
                                      void runPaper(
                                        (v, target) =>
                                          movePaper({
                                            version: v,
                                            target,
                                            direction: "up",
                                          }),
                                        paper,
                                        t.toast.moved,
                                      )
                                    }
                                  >
                                    <ArrowUp aria-hidden="true" />
                                    {t.moveUp}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    disabled={index === node.papers.length - 1}
                                    onSelect={() =>
                                      void runPaper(
                                        (v, target) =>
                                          movePaper({
                                            version: v,
                                            target,
                                            direction: "down",
                                          }),
                                        paper,
                                        t.toast.moved,
                                      )
                                    }
                                  >
                                    <ArrowDown aria-hidden="true" />
                                    {t.moveDown}
                                  </DropdownMenuItem>
                                  {!paper.protected && (
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onSelect={() => setDeleting(paper)}
                                    >
                                      <Trash2 aria-hidden="true" />
                                      {t.delete}
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          )}
        </div>
        <DialogFooter className="mt-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t.close}
          </Button>
          {onEdit && (
            <Button type="button" onClick={onEdit}>
              <Pencil aria-hidden="true" />
              {t.editText}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
      {paperEditor && (
        <PaperDialog
          node={node}
          paper={paperEditor.paper}
          version={version}
          groups={groups}
          open
          onOpenChange={(next) => !next && setPaperEditor(undefined)}
          onEnsureDraft={onEnsureDraft}
          onSaved={onSaved}
          onDraftGone={onDraftGone}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={t.deleteTitle}
        description={t.deleteDescription.replace("{title}", () =>
          deleting ? plain(deleting) : "",
        )}
        cancelLabel={t.deleteCancel}
        confirmLabel={t.deleteConfirm}
        pendingLabel={t.deleting}
        isPending={busy}
        onConfirm={() =>
          deleting &&
          void runPaper(
            (v, target) => deletePaper({ version: v, target }),
            deleting,
            t.toast.deleted,
          ).then(() => setDeleting(null))
        }
      />
    </Dialog>
  );
}
