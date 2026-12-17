"use client";
import { Fragment, useState, type ReactNode } from "react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ItemRowActions } from "@/features/students/components/checklist/ItemRowActions";
import { SkipLongTermDialog } from "@/features/students/components/detail/SkipLongTermDialog";
import { actionsFor, openUploadDocument, taskGroup, taskStatus } from "@/features/students/lib/stage-tasks";
import type { ChecklistTask } from "@/features/students/types/checklist";
import { useStageName } from "@/features/students/hooks/useStageName";
import { useStudent, useStudentChecklist } from "@/features/students/queries";
import { localized } from "@/features/task-templates/labels";
import { useLocale } from "@/providers/locale-provider";
import { KindStepRow, RemindStep, StepButton, StepLink, hasItemMenu, statusVariant, useRemindableInTask } from "./KindStepRow";
import { Progress } from "./StageTasksCard";
import { StepRow } from "./StepRow";
import { StepList, TurnBadge, dueDay, type Turn } from "./step-columns";
import { stageSubtitle, staffTurn } from "./stage-task-subtitle";
import { stageStepEntries, stepState, type StepEntry } from "./stage-step-entries";

/**
 * Generic rows for `entries`, numbered from `startAt`. Used by this card and inside the Visa, Arrival and
 * Application cards' lists for staff-added steps (numbering continues).
 */
export function KindStepRows({
  entries,
  startAt = 1,
  studentId,
  readOnly,
}: {
  entries: StepEntry[];
  startAt?: number;
  studentId: number;
  readOnly: boolean;
}) {
  return entries.map((entry, i) => {
    return (
      <Fragment key={entry.step.id}>
        <KindStepRow n={startAt + i} entry={entry} studentId={studentId} readOnly={readOnly} />
      </Fragment>
    );
  });
}

/** A staff-added item: a task whose every top-level step is staff-added (35.5). */
const isStaffTask = (task: ChecklistTask) => task.steps.length > 0 && task.steps.every((step) => step.item);

/**
 * One task as a numbered row (several built-in tasks, or none): one level deep, with the old task card's columns
 * and line (sent, sent back, approved by, not sent yet, or step progress). A one-step task keeps today's pills
 * (Open review, View, Skip, Undo skip) or the staff item's ⋯ menu; a multi-step task links to its sub-steps; a
 * long-term task (TOPIK, Bank balance) shows the old progress bar and the whole row opens its page. Remind targets
 * the step (the first remindable one of a multi-step task).
 */
function TaskStepRow({
  n,
  task,
  stage,
  studentId,
  readOnly,
}: {
  n: number;
  task: ChecklistTask;
  stage: string;
  studentId: number;
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const d = dictionary.detailLayout.stage;
  const studentName = useStudent(studentId).data?.name ?? "";
  // Frozen at click: a refetch while the dialog is open must not turn Skip into Undo of someone else's skip.
  const [skipDialog, setSkipDialog] = useState<{ action: "skip" | "undo"; expectedEventId: string | null } | null>(null);
  const remindable = useRemindableInTask(studentId, task.id, readOnly);
  const status = taskStatus(task);
  const group = taskGroup(task);
  const longTerm = group === "longTerm";
  // A multi-stage task stays "current" while one stage is with staff: show it as waiting for review.
  const shown = group === "checking" ? "submitted" : status;
  const state = stepState(status);
  const title = localized(task.content.title, locale);
  const single = task.steps.length === 1 ? task.steps[0] : null;
  const day = (iso: string) => dueDay(iso) ?? "";
  const attempt = task.latestAttempt;
  const opensOn = task.steps.find((step) => step.opensOn)?.opensOn;
  const skipped = status === "completed" ? null : (task.skip?.skipped ?? null);
  const done = task.steps.filter((step) => step.status === "completed").length;
  const stepsText = task.steps.length > 1 ? d.stepsDone.replace("{done}", String(done)).replace("{total}", String(task.steps.length)) : null;
  // The line under the title follows the registry step's latest attempt, as the old task card did.
  const kind = stageSubtitle({ attempt, group, status, steps: task.steps });
  const base =
    kind === "sent" && attempt
      ? d.sentAt.replace("{date}", day(attempt.submittedAt)).replace("{n}", String(attempt.attempt))
      : kind === "sentBack" && attempt
        ? d.sentBackAt.replace("{date}", day(attempt.submittedAt)).replace("{n}", String(attempt.attempt))
        : kind === "approved" && attempt
          ? (attempt.decidedBy ? d.approvedBy : d.approvedNoName)
              .replace("{n}", String(attempt.attempt))
              .replace("{name}", attempt.decidedBy ?? "")
          : kind === "notSent"
            ? d.notSentYet
            : [stepsText, opensOn ? d.opensOn.replace("{date}", day(opensOn + "T00:00:00+06:30")) : null, status === "changes_requested" ? d.needsChanges : null]
                .filter(Boolean)
                .join(" · ");
  const skipLine = skipped ? d.skip.by.replace("{name}", () => skipped.byName).replace("{date}", day(skipped.at)) : null;
  const subtitle = [base, skipLine].filter(Boolean).join(" · ");
  // A current task whose open steps staff or the school act on is Meetta's turn.
  const meettaTurn = group === "checking" || (group === "todo" && staffTurn(task.steps));
  const turn: Turn = meettaTurn ? "meetta" : group === "todo" ? "student" : longTerm ? "longTerm" : null;
  const reviewHref = `/students/${studentId}/review/${attempt?.documentId ?? openUploadDocument(task) ?? ""}`;
  const buttons: ReactNode[] = [];
  if (task.steps.length > 1 && !longTerm)
    buttons.push(
      <StepLink
        key="steps"
        href={`/students/${studentId}/checklist?stage=${stage}&task=${task.id}`}
        label={`${dictionary.detailLayout.stageSteps.viewSteps}: ${title}`}
      >
        {dictionary.detailLayout.stageSteps.viewSteps}
      </StepLink>,
    );
  for (const action of actionsFor(task, readOnly)) {
    if (action === "skip" || action === "undoSkip")
      buttons.push(
        <StepButton
          key={action}
          onClick={() =>
            setSkipDialog({ action: action === "undoSkip" ? "undo" : "skip", expectedEventId: task.skip?.lastEventId ?? null })
          }
        >
          {action === "skip" ? d.skip.pill : d.skip.undoPill}
        </StepButton>,
      );
    else
      buttons.push(
        <StepLink key={action} href={reviewHref}>
          {action === "view" ? d.view : d.openReview}
        </StepLink>,
      );
  }
  // A staff item keeps its ⋯ menu (it holds Open review too, so no second pill for it).
  if (single?.item && !readOnly && hasItemMenu(single)) buttons.push(<ItemRowActions key="menu" step={single} studentId={studentId} />);
  if (remindable) buttons.push(<RemindStep key="remind" studentId={studentId} entry={remindable} />);
  return (
    <>
      <StepRow
        n={n}
        state={state}
        title={title}
        lines={subtitle ? [<p key="line" className="text-xs leading-5 text-muted-foreground wrap-anywhere">{subtitle}</p>] : []}
        buttons={buttons}
        status={
          <>
            <Badge variant={statusVariant[shown]} className="text-xs">
              {d.appStatus[shown]}
            </Badge>
            {skipped && (
              <Badge variant="purple" className="text-xs">
                {d.skip.badge}
              </Badge>
            )}
          </>
        }
        turn={<TurnBadge turn={turn} />}
        due={dueDay(task.dueAt)}
        footer={longTerm ? <Progress steps={task.steps.map((step) => ({ id: step.id, title: step.content.title, status: step.status }))} /> : undefined}
        // 28.2: a long-term row opens its detail page (task.skip is set on topik and bank-balance only; others keep the checklist link).
        href={
          longTerm
            ? task.skip
              ? `/students/${studentId}/long-term/${task.taskKey}`
              : `/students/${studentId}/checklist?stage=${stage}&task=${task.id}`
            : undefined
        }
      />
      {skipDialog && (
        <SkipLongTermDialog
          action={skipDialog.action}
          studentId={studentId}
          studentName={studentName}
          taskId={task.id}
          taskTitle={title}
          expectedEventId={skipDialog.expectedEventId}
          onClose={() => setSkipDialog(null)}
        />
      )}
    </>
  );
}

/**
 * 38.1 (Q8): the one numbered card of a stage that has no card of its own. With exactly one built-in task
 * (Study & career) it lists that task's steps, then the staff-added items; with several (Documents) or none (a staff
 * stage) it lists the tasks, one level deep. `staffOnly`: just the staff-added steps of a Visa or Arrival card
 * that has nothing else to show (task locked, or its read failed).
 */
export function StageStepsCard({
  studentId,
  stage,
  readOnly,
  staffOnly = false,
}: {
  studentId: number;
  stage: string;
  readOnly: boolean;
  staffOnly?: boolean;
}) {
  const { dictionary } = useLocale();
  const { data, isError, refetch } = useStudentChecklist(studentId, "active");
  const checklist = data?.checklist ?? null;
  const stageName = useStageName(checklist?.stages);
  const tasks = checklist?.tasks.filter((task) => task.stage === stage) ?? [];
  const builtInTasks = tasks.filter((task) => !isStaffTask(task));
  const { builtIn, staff } = checklist ? stageStepEntries(checklist.tasks, stage) : { builtIn: [], staff: [] };
  const stepMode = staffOnly || builtInTasks.length === 1;
  const stepEntries = staffOnly ? staff : [...builtIn, ...staff];
  const count = stepMode ? stepEntries.length : tasks.length;
  const allDone = count > 0 && (stepMode ? stepEntries.every((e) => e.step.status === "completed") : tasks.every((task) => taskStatus(task) === "completed"));
  // Empty stage: the card says nothing. A staff-only list waits for the checklist without a skeleton.
  if (staffOnly && !data) return null;
  if (!isError && data && count === 0) return null;
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <CardTitle>{stageName(stage)}</CardTitle>
        {allDone && <Badge variant="success">{dictionary.detailLayout.stage.appStatus.completed}</Badge>}
      </CardHeader>
      <CardContent>
        {isError ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {dictionary.checklist.loadError}{" "}
            <button type="button" className="font-semibold underline" onClick={() => void refetch()}>
              {dictionary.checklist.retry}
            </button>
          </p>
        ) : !data ? (
          <SkeletonBlock className="h-24 rounded-xl" />
        ) : (
          <StepList first={stepMode ? "step" : "document"}>
            {stepMode ? (
              <KindStepRows entries={stepEntries} studentId={studentId} readOnly={readOnly} />
            ) : (
              tasks.map((task, i) => (
                <TaskStepRow key={task.id} n={i + 1} task={task} stage={stage} studentId={studentId} readOnly={readOnly} />
              ))
            )}
          </StepList>
        )}
      </CardContent>
    </Card>
  );
}
