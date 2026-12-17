"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ItemRowActions, itemActions } from "@/features/students/components/checklist/ItemRowActions";
import { RemindTaskDialog } from "@/features/students/components/detail/RemindTaskDialog";
import { canRemindStep } from "@/features/students/lib/stage-tasks";
import { useStudent, useStudentChecklist } from "@/features/students/queries";
import { reviewDocumentOfStep } from "@/features/students/review-documents";
import type { ChecklistStep, WorkflowStatus } from "@/features/students/types/checklist";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { StepRow, stepLineTone } from "./StepRow";
import { findStep, stepState, type StepEntry, type StepState } from "./stage-step-entries";
import { TurnBadge, dueDay, stepTurn } from "./step-columns";

// Same small outline button as the University application rows (ApplicationRow's ActionButton).
const pill =
  "h-8 shrink-0 rounded-full border-primary/60 px-3 text-sm text-primary-hover max-sm:w-full @lg:h-auto @lg:min-h-8 @lg:whitespace-normal @lg:py-1";

export function StepLink({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  return (
    <Link href={href} aria-label={label} className={cn(buttonVariants({ variant: "outline", size: "sm" }), pill)}>
      {children}
    </Link>
  );
}

export function StepButton({
  children,
  label,
  disabled,
  onClick,
}: {
  children: ReactNode;
  label?: string;
  disabled?: boolean;
  onClick: (element: HTMLElement) => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      disabled={disabled}
      className={pill}
      onClick={(event) => onClick(event.currentTarget)}
    >
      {children}
    </Button>
  );
}


export const statusVariant = {
  locked: "secondary",
  current: "warning",
  submitted: "secondary",
  changes_requested: "destructive",
  completed: "success",
} as const satisfies Record<WorkflowStatus, string>;

/** A leading badge and text on one line, the shape of every card's first detail line. */
export function BadgeLine({
  state,
  variant,
  badge,
  text,
}: {
  state: StepState;
  variant: "secondary" | "warning" | "tint" | "destructive" | "success";
  badge: string;
  text?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant={variant} className="text-xs">
        {badge}
      </Badge>
      {text && <p className={stepLineTone(state)}>{text}</p>}
    </div>
  );
}

/**
 * 38.1 Remind on a step. The ONE place the pill is decided: `canRemindStep` over the checklist the page already
 * loads (the step is found there by id), with the journey's current stage from the student read. No checklist or
 * student yet, or a deactivated student: null, so the row shows no pill (its other buttons don't wait).
 */
export function useRemindable(studentId: number, stepId: string, readOnly: boolean): StepEntry | null {
  const checklist = useStudentChecklist(studentId, "active").data?.checklist ?? null;
  const current = useStudent(studentId).data?.journey?.stage;
  const found = checklist ? findStep(checklist.tasks, stepId) : null;
  if (readOnly || !checklist || !found || !current) return null;
  const journey = { currentStage: current, order: checklist.stages.map((s) => s.key) };
  return canRemindStep(journey, found.task, found.step) ? found : null;
}

/** A task row's Remind: its first remindable top-level step (the dialog names that step). */
export function useRemindableInTask(studentId: number, taskId: string, readOnly: boolean): StepEntry | null {
  const checklist = useStudentChecklist(studentId, "active").data?.checklist ?? null;
  const current = useStudent(studentId).data?.journey?.stage;
  const task = checklist?.tasks.find((t) => t.id === taskId);
  if (readOnly || !checklist || !task || !current) return null;
  const journey = { currentStage: current, order: checklist.stages.map((st) => st.key) };
  const step = task.steps.find((st) => canRemindStep(journey, task, st));
  return step ? { task, step } : null;
}

/** The Remind pill and its dialog (mounted per open, so each open sends with a fresh requestKey). */
export function RemindStep({ studentId, entry }: { studentId: number; entry: StepEntry }) {
  const { dictionary, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const studentName = useStudent(studentId).data?.name ?? "";
  const title = localized(entry.step.content.title, locale);
  const label = dictionary.detailLayout.stage.remind;
  return (
    <>
      <StepButton label={`${label}: ${title}`} onClick={() => setOpen(true)}>
        {label}
      </StepButton>
      {open && (
        <RemindTaskDialog
          key={entry.step.id}
          studentId={studentId}
          studentName={studentName}
          taskId={entry.task.id}
          taskTitle={title}
          step={{ id: entry.step.id, key: entry.step.stepKey }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Whether `ItemRowActions` renders a menu for this staff step (it renders nothing otherwise). */
export const hasItemMenu = (step: ChecklistStep): boolean =>
  !!step.item &&
  (itemActions(step).length > 0 ||
    !!step.item.latestAttempt ||
    (step.uploadable === true && (step.status === "current" || step.status === "changes_requested")));

/** The step row for any step without a rich row, by its template kind (38.1 build-go decision). */
export function KindStepRow({
  n,
  entry,
  studentId,
  readOnly,
}: {
  n: number;
  entry: StepEntry;
  studentId: number;
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const d = dictionary.detailLayout.stage;
  const { task, step } = entry;
  const state = stepState(step.status);
  const open = step.status === "current" || step.status === "changes_requested";

  const attempt = step.item?.latestAttempt ?? (task.latestAttempt?.stepKey === step.stepKey ? task.latestAttempt : null);
  const document = step.item ? null : reviewDocumentOfStep(step.stepKey);
  const buttons: ReactNode[] = [];
  if (step.item) {
    // Staff-added: the checklist page's ⋯ menu (it holds Open review too); no empty container when it has nothing.
    if (!readOnly && hasItemMenu(step)) buttons.push(<ItemRowActions key="menu" step={step} studentId={studentId} />);
  } else if (step.kind === "upload" && document && (attempt || (step.uploadable && open))) {
    const href = `/students/${studentId}/review/${attempt?.documentId ?? document}`;
    buttons.push(
      <StepLink key="review" href={href}>
        {attempt?.status === "approved" ? d.view : d.openReview}
      </StepLink>,
    );
  }
  const remindable = useRemindable(studentId, step.id, readOnly);
  if (remindable) buttons.push(<RemindStep key="remind" studentId={studentId} entry={remindable} />);

  // An information step has nothing to send: no status until it is done.
  const status =
    step.kind === "information" && step.status !== "completed" ? null : (
      <Badge variant={statusVariant[step.status]} className="text-xs">
        {d.appStatus[step.status]}
      </Badge>
    );

  return (
    <StepRow
      n={n}
      state={state}
      title={localized(step.content.title, locale)}
      lines={[]}
      buttons={buttons}
      status={status}
      turn={<TurnBadge turn={stepTurn(step)} />}
      due={dueDay(step.dueAt)}
    />
  );
}
