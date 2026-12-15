"use client";

import { Fragment, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatTimestamp } from "@/features/universities/format";
import {
  kindIcon,
  localized,
  requirementVariant,
  useTemplateLabels,
} from "@/features/task-templates/labels";
import { taskGroup } from "@/features/students/lib/stage-tasks";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type {
  ChecklistPaper,
  ChecklistStep,
  ChecklistTask,
  WorkflowStatus,
} from "../../types/checklist";

const statusVariant = {
  locked: "secondary",
  current: "tint",
  submitted: "warning",
  changes_requested: "destructive",
  completed: "success",
} as const satisfies Record<WorkflowStatus, string>;

// Fixed widths: expanding a row never reflows the columns.
const kindCol = "hidden w-40 md:table-cell";
const statusCol = "w-40";
const dueCol = "hidden w-36 sm:table-cell";

function StatusBadge({ status }: { status: WorkflowStatus }) {
  const { dictionary } = useLocale();
  return (
    <Badge variant={statusVariant[status]} className="text-xs">
      {dictionary.checklist.status[status]}
    </Badge>
  );
}

function PaperRow({
  paper,
  depth,
}: {
  paper: ChecklistPaper;
  depth: number;
}) {
  const l = useTemplateLabels();
  return (
    <TableRow>
      <TableCell colSpan={4}>
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
          style={{ paddingInlineStart: `${depth * 1.75 + 1.625}rem` }}
        >
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs break-all text-muted-foreground">
            {paper.paperCode}
          </span>
          <Badge
            variant={requirementVariant[paper.requirement]}
            className="text-xs"
          >
            {l.requirement(paper.requirement)}
          </Badge>
        </div>
      </TableCell>
    </TableRow>
  );
}

/** A task (depth 0, collapsible) or one of its steps; sub-steps and papers follow in place. */
function ItemRows({
  item,
  depth,
  open,
  anchorId,
  onToggle,
}: {
  item: ChecklistTask | ChecklistStep;
  depth: number;
  open: boolean;
  /** Lets a link (the stage card's long-term rows) land on this task: `#task-<id>`. */
  anchorId?: string;
  onToggle?: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const m = dictionary.checklist;
  const l = useTemplateLabels();
  const title = localized(item.content.title, locale);
  const kind = "kind" in item ? item.kind : null;
  const Icon = kind ? kindIcon[kind] : null;
  const subCount = item.steps.length;
  const current = item.steps.find((s) => s.status !== "completed");
  const due = item.dueAt
    ? m.due.replace("{date}", () => formatTimestamp(item.dueAt))
    : null;
  return (
    <TableRow
      id={anchorId}
      data-state={open && depth === 0 ? "selected" : undefined}
      className="scroll-mt-24 data-[state=selected]:bg-primary-tint data-[state=selected]:hover:bg-primary-tint"
    >
      <TableCell className="min-w-44">
        <div
          className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
          style={{ marginInlineStart: `${depth * 1.75}rem` }}
        >
          {onToggle ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={m.rows.expand.replace("{item}", () => title)}
              className="-ms-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              onClick={onToggle}
            >
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform motion-reduce:transition-none",
                  open && "rotate-90",
                )}
              />
            </button>
          ) : (
            <span aria-hidden="true" className="-ms-1 size-6 shrink-0" />
          )}
          <span className="min-w-0 font-semibold text-primary-hover break-words">
            {title}
          </span>
          {subCount > 0 && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground">
              {(subCount === 1
                ? m.rows.subStepsOne
                : m.rows.subStepsMany
              ).replace("{count}", String(subCount))}
            </span>
          )}
        </div>
        {due && (
          <p
            className="mt-0.5 text-xs text-muted-foreground sm:hidden"
            style={{ marginInlineStart: `${depth * 1.75 + 1.625}rem` }}
          >
            {due}
          </p>
        )}
      </TableCell>
      <TableCell className={kindCol}>
        {kind && Icon ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
            {l.kind(kind)}
          </span>
        ) : (
          "—"
        )}
      </TableCell>
      <TableCell className={statusCol}>
        <div className="flex flex-col items-start gap-0.5">
          <StatusBadge status={item.status} />
          {item.status === "completed" && item.completedAt && (
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {formatTimestamp(item.completedAt)}
            </span>
          )}
          {"taskKey" in item && taskGroup(item) === "longTerm" && (
            // Long-term tasks stay "Current" for months: show how far the student is, as the stage card does.
            <span className="text-xs text-muted-foreground">
              {[
                dictionary.detailLayout.stage.stepsDone
                  .replace("{done}", String(item.steps.filter((s) => s.status === "completed").length))
                  .replace("{total}", String(subCount)),
                current && localized(current.content.title, locale),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className={dueCol}>
        {due ? (
          <span className="whitespace-nowrap">{due}</span>
        ) : (
          <span aria-hidden="true">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}

function StepRows({ step, depth }: { step: ChecklistStep; depth: number }) {
  return (
    <>
      <ItemRows item={step} depth={depth} open={false} />
      {step.papers.map((p) => (
        <PaperRow key={p.paperCode} paper={p} depth={depth + 1} />
      ))}
      {step.steps.map((s) => (
        <StepRows key={s.id} step={s} depth={depth + 1} />
      ))}
    </>
  );
}

/** One stage's tasks, read-only: each task expands to its steps, sub-steps and papers. */
export function ChecklistTaskList({
  tasks,
  focusTaskId,
}: {
  tasks: ChecklistTask[];
  focusTaskId?: string | null;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.checklist.rows;
  // The stage card's long-term rows link here with `?task=<id>`: that task starts open and scrolls into view.
  const [openIds, setOpenIds] = useState<string[]>(() =>
    focusTaskId && tasks.some((task) => task.id === focusTaskId)
      ? [focusTaskId]
      : [],
  );
  useEffect(() => {
    if (focusTaskId)
      document
        .getElementById("task-" + focusTaskId)
        ?.scrollIntoView({ block: "center" });
  }, [focusTaskId]);
  const toggle = (id: string) =>
    setOpenIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
    );
  return (
    <Table aria-label={m.label} className="table-fixed" compact>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-44">
            <span className="ms-[1.625rem]">{m.columns.item}</span>
          </TableHead>
          <TableHead className={kindCol}>{m.columns.kind}</TableHead>
          <TableHead className={statusCol}>{m.columns.status}</TableHead>
          <TableHead className={dueCol}>{m.columns.due}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tasks.map((task) => {
          const open = openIds.includes(task.id);
          const expandable = task.steps.length > 0;
          return (
            <Fragment key={task.id}>
              <ItemRows
                item={task}
                depth={0}
                open={open}
                anchorId={"task-" + task.id}
                onToggle={expandable ? () => toggle(task.id) : undefined}
              />
              {open &&
                task.steps.map((s) => <StepRows key={s.id} step={s} depth={1} />)}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
