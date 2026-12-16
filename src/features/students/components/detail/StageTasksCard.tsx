"use client";
import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { stageSubtitle, staffTurn } from "@/features/students/components/detail/stage-task-subtitle";
import { RemindTaskDialog } from "@/features/students/components/detail/RemindTaskDialog";
import { SkipLongTermDialog } from "@/features/students/components/detail/SkipLongTermDialog";
import { stageKey } from "@/features/students/lib/detail-labels";
import {
  actionsFor,
  openUploadDocument,
  groupStageTasks,
  type StageTaskGroup,
  type StageTaskRow,
  type StageTaskStep,
  type TaskGroup,
} from "@/features/students/lib/stage-tasks";
import { useStudentChecklist } from "@/features/students/queries";
import type {
  ChecklistTask,
  WorkflowStatus,
} from "@/features/students/types/checklist";
import type { JourneyStage } from "@/features/students/types/list";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const headingTone: Record<TaskGroup, string> = {
  checking: "text-muted-foreground",
  todo: "text-primary-hover",
  longTerm: "text-violet-700 dark:text-violet-300",
  later: "text-muted-foreground",
  done: "text-emerald-700 dark:text-emerald-300",
};
const statusVariant = {
  locked: "secondary",
  current: "warning",
  submitted: "secondary",
  changes_requested: "destructive",
  completed: "success",
} as const satisfies Record<WorkflowStatus, string>;
const turnVariant = {
  checking: "tint",
  todo: "warning",
  longTerm: "purple",
} as const;

// Phone: title, app-shows badge and due on one line, whose turn under it, the action button last and full width.
// Wide: four columns, plus a fifth for the action pill when a row in this card has one.
const rowGrid = (withAction: boolean) =>
  cn(
    "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2",
    withAction
      ? "@xl:grid-cols-[minmax(0,1fr)_9rem_6rem_3.5rem_8rem]"
      : "@xl:grid-cols-[minmax(0,1fr)_9rem_6rem_3.5rem]",
  );



// relative z-10 keeps the pill clickable above a long-term row's whole-row link.
const actionPill =
  "relative z-10 h-9 flex-1 rounded-full border-primary-hover px-4 text-sm text-primary-hover @xl:h-auto @xl:min-h-9 @xl:flex-none @xl:whitespace-normal @xl:px-3 @xl:py-1";

export function Progress({ steps }: { steps: StageTaskStep[] }) {
  const { locale } = useLocale();
  return (
    <ol className="order-5 col-span-full flex gap-1.5 @xl:order-none">
      {steps.map((step) => {
        const done = step.status === "completed";
        const active =
          step.status === "current" ||
          step.status === "submitted" ||
          step.status === "changes_requested";
        return (
          <li key={step.id} className="min-w-0 flex-1">
            <div
              className={cn(
                "h-1.5 rounded-full",
                done
                  ? "bg-violet-700 dark:bg-violet-400"
                  : active
                    ? "bg-violet-300 dark:bg-violet-700"
                    : "bg-border",
              )}
            />
            <p
              className={cn(
                "mt-1.5 flex items-center gap-1 text-xs leading-4",
                done
                  ? "text-violet-700 dark:text-violet-300"
                  : active
                    ? "font-semibold"
                    : "text-muted-foreground",
              )}
            >
              {done && <Check aria-hidden="true" className="size-3 shrink-0" />}
              <span className="truncate">{localized(step.title, locale)}</span>
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function TaskRow({
  row,
  task,
  group,
  studentId,
  studentName,
  stage,
  withAction,
  readOnly,
}: {
  row: StageTaskRow;
  task: ChecklistTask | undefined;
  group: TaskGroup;
  studentId: number;
  studentName: string;
  stage: JourneyStage;
  withAction: boolean;
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const d = dictionary.detailLayout.stage;
  const [reminding, setReminding] = useState(false);
  // Frozen at click: a refetch while the dialog is open must not turn Skip into Undo of someone else's skip.
  const [skipDialog, setSkipDialog] = useState<{
    action: "skip" | "undo";
    expectedEventId: string | null;
  } | null>(null);
  const date = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Yangon",
    }).format(new Date(iso));
  const due = row.dueAt ? date(row.dueAt) : "—";
  const attempt = task?.latestAttempt ?? null;
  // The server feeds latestAttempt only from registry review steps, and names the page to open.
  const reviewHref = `/students/${studentId}/review/${attempt?.documentId ?? (task ? openUploadDocument(task) : null) ?? ""}`;
  const actions = actionsFor(task, readOnly);
  // A completed task can still carry an old skip: no badge for it.
  const skipped = row.status === "completed" ? null : (task?.skip?.skipped ?? null);
  const opensOn = task?.steps.find((step) => step.opensOn)?.opensOn;
  const opensText = opensOn
    ? d.opensOn.replace(
        "{date}",
        date(opensOn + "T00:00:00+06:30"),
      )
    : null;
  const stepsText = row.stepsTotal
    ? d.stepsDone
        .replace("{done}", String(row.stepsDone))
        .replace("{total}", String(row.stepsTotal))
    : null;
  // The pill and the line under the title follow the registry step's latest attempt, not the task's status.
  const kind = stageSubtitle({
    attempt,
    group,
    status: row.status,
    steps: task?.steps ?? [],
  });
  const baseSubtitle =
    kind === "sent" && attempt
      ? d.sentAt
          .replace("{date}", date(attempt.submittedAt))
          .replace("{n}", String(attempt.attempt))
      : kind === "sentBack" && attempt
        ? d.sentBackAt
            .replace("{date}", date(attempt.submittedAt))
            .replace("{n}", String(attempt.attempt))
        : kind === "approved" && attempt
          ? (attempt.decidedBy ? d.approvedBy : d.approvedNoName)
              .replace("{n}", String(attempt.attempt))
              .replace("{name}", attempt.decidedBy ?? "")
          : kind === "notSent"
            ? d.notSentYet
            : [
                stepsText,
                opensText,
                row.status === "changes_requested" ? d.needsChanges : null,
              ]
                .filter(Boolean)
                .join(" · ");
  const skipLine = skipped
    ? d.skip.by
        .replace("{name}", () => skipped.byName)
        .replace("{date}", date(skipped.at))
    : null;
  const subtitle = [baseSubtitle, skipLine].filter(Boolean).join(" · ");
  // A current task whose open steps staff or the school act on (application sent, result, certificate) is Meetta's turn.
  const meettaTurn = group === "checking" || (group === "todo" && staffTurn(task?.steps ?? []));
  const turn = meettaTurn
    ? turnVariant.checking
    : group === "todo" || group === "longTerm"
      ? turnVariant[group]
      : null;
  // A multi-stage task stays "current" while one stage is with staff: show it as waiting for review.
  const shownStatus = group === "checking" ? "submitted" : row.status;
  const title = localized(row.title, locale);
  return (
    <li
      className={cn(
        rowGrid(withAction),
        "relative border-t py-3 first:border-t-0",
        group === "longTerm" && "hover:bg-muted/40",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 wrap-anywhere">{title}</p>
        {subtitle && (
          <p className="text-xs leading-5 text-muted-foreground">{subtitle}</p>
        )}
      </div>
      <div className="order-2 col-span-full flex flex-wrap items-center gap-1.5 @xl:order-none @xl:col-span-1">
        <Badge variant={statusVariant[shownStatus]} className="text-xs">
          {d.appStatus[shownStatus]}
        </Badge>
        {skipped && (
          <Badge variant="purple" className="text-xs">
            {d.skip.badge}
          </Badge>
        )}
      </div>
      <p className="order-3 col-span-full text-sm @xl:order-none @xl:col-span-1">
        {turn ? (
          <Badge variant={turn} className="text-xs">
            {meettaTurn ? d.turns.meetta : d.turns.student}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </p>
      <p className="order-1 text-sm tabular-nums @xl:order-none">{due}</p>
      {withAction &&
        (actions.length > 0 ? (
          <div className="order-last col-span-full flex flex-wrap gap-2 @xl:order-none @xl:col-span-1 @xl:flex-col @xl:items-stretch @xl:justify-self-end">
            {actions.map((action) =>
              action === "remind" ? (
                <Button
                  key={action}
                  type="button"
                  variant="outline"
                  className={actionPill}
                  onClick={() => setReminding(true)}
                >
                  {d.remind}
                </Button>
              ) : action === "skip" || action === "undoSkip" ? (
                <Button
                  key={action}
                  type="button"
                  variant="outline"
                  className={actionPill}
                  onClick={() =>
                    setSkipDialog({
                      action: action === "undoSkip" ? "undo" : "skip",
                      expectedEventId: task?.skip?.lastEventId ?? null,
                    })
                  }
                >
                  {action === "skip" ? d.skip.pill : d.skip.undoPill}
                </Button>
              ) : (
                <Link
                  key={action}
                  href={reviewHref}
                  // cn merges, so rounded-full beats the variant's default radius (same pill as Remind).
                  className={cn(buttonVariants({ variant: "outline" }), actionPill)}
                >
                  {action === "view" ? d.view : d.openReview}
                </Link>
              ),
            )}
            {reminding && (
              <RemindTaskDialog
                studentId={studentId}
                studentName={studentName}
                taskId={row.id}
                taskTitle={title}
                onClose={() => setReminding(false)}
              />
            )}
            {skipDialog && (
              <SkipLongTermDialog
                action={skipDialog.action}
                studentId={studentId}
                studentName={studentName}
                taskId={row.id}
                taskTitle={title}
                expectedEventId={skipDialog.expectedEventId}
                onClose={() => setSkipDialog(null)}
              />
            )}
          </div>
        ) : (
          <span className="hidden text-muted-foreground @xl:block @xl:justify-self-end">
            —
          </span>
        ))}
      {group === "longTerm" && <Progress steps={row.steps} />}
      {group === "longTerm" && (
        // 28.2: the whole row opens the task's detail page (task.skip is set on topik and bank-balance only; other long-term tasks keep the checklist link).
        <Link
          href={
            task && task.skip
              ? `/students/${studentId}/long-term/${task.taskKey}`
              : `/students/${studentId}/checklist?stage=${stage}&task=${row.id}`
          }
          aria-label={title}
          className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}
    </li>
  );
}

function Group({
  item,
  taskOf,
  studentId,
  studentName,
  stage,
  withAction,
  readOnly,
}: {
  item: StageTaskGroup;
  taskOf: (row: StageTaskRow) => ChecklistTask | undefined;
  studentId: number;
  studentName: string;
  stage: JourneyStage;
  withAction: boolean;
  readOnly: boolean;
}) {
  const { dictionary } = useLocale();
  return (
    <section>
      <h3
        className={cn("mb-1 mt-4 text-sm font-bold", headingTone[item.group])}
      >
        {dictionary.detailLayout.stage.groups[item.group]}
      </h3>
      <ul>
        {item.rows.map((row) => (
          <TaskRow
            key={row.id}
            row={row}
            task={taskOf(row)}
            group={item.group}
            studentId={studentId}
            studentName={studentName}
            stage={stage}
            withAction={withAction}
            readOnly={readOnly}
          />
        ))}
      </ul>
    </section>
  );
}

/** The selected stage's tasks from the student's active checklist, grouped by who acts (left column, Overview). */
export function StageTasksCard({
  studentId,
  studentName,
  stage,
  readOnly = false,
}: {
  studentId: number;
  studentName: string;
  stage: JourneyStage;
  /** 16.2: a deactivated student: no Remind. */
  readOnly?: boolean;
}) {
  const { dictionary } = useLocale();
  const d = dictionary.detailLayout.stage;
  const { data, isError } = useStudentChecklist(studentId, "active");
  const checklist = data?.checklist ?? null;
  const groups = checklist ? groupStageTasks(checklist.tasks, stage) : [];
  const taskOf = (row: StageTaskRow) =>
    checklist?.tasks.find((task) => task.id === row.id);
  const withAction = groups.some((item) =>
    item.rows.some((row) => {
      const task = taskOf(row);
      return (
        actionsFor(task, readOnly).length > 0
      );
    }),
  );
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>
          {dictionary.studentWorkspace.stages[stageKey(stage)]}
        </CardTitle>
      </CardHeader>
      <CardContent className="@container">
        {isError ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {dictionary.checklist.loadError}
          </p>
        ) : !data ? (
          <SkeletonBlock className="h-24 rounded-xl" />
        ) : !checklist ? (
          <p className="text-sm text-muted-foreground">
            {d.notConfirmed.replace("{name}", studentName)}
          </p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{d.noTasks}</p>
        ) : (
          <>
            <div
              aria-hidden="true"
              className={cn(
                rowGrid(withAction),
                "hidden text-xs font-semibold uppercase text-muted-foreground @xl:grid",
              )}
            >
              <span>{d.columns.document}</span>
              <span>{d.columns.appShows}</span>
              <span>{d.columns.turn}</span>
              <span>{d.columns.due}</span>
              {withAction && <span />}
            </div>
            {groups.map((item) => (
              <Group
                key={item.group}
                item={item}
                taskOf={taskOf}
                studentId={studentId}
                studentName={studentName}
                stage={stage}
                withAction={withAction}
                readOnly={readOnly}
              />
            ))}
          </>
        )}
      </CardContent>
    </Card>
  );
}
