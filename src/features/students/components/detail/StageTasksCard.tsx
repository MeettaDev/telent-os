"use client";
import { Check } from "lucide-react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { stageKey } from "@/features/students/lib/detail-labels";
import {
  groupStageTasks,
  type StageTaskGroup,
  type StageTaskRow,
  type TaskGroup,
} from "@/features/students/lib/stage-tasks";
import { useStudentChecklist } from "@/features/students/queries";
import type { WorkflowStatus } from "@/features/students/types/checklist";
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

// Phone: title, app-shows badge and due on one line, whose turn under it. Wide: four columns.
const rowGrid =
  "grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-x-3 gap-y-2 @lg:grid-cols-[minmax(0,1fr)_9.5rem_7rem_4rem]";

function Progress({ row }: { row: StageTaskRow }) {
  const { locale } = useLocale();
  return (
    <ol className="col-span-full flex gap-1.5">
      {row.steps.map((step) => {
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

function TaskRow({ row, group }: { row: StageTaskRow; group: TaskGroup }) {
  const { dictionary, locale } = useLocale();
  const d = dictionary.detailLayout.stage;
  const due = row.dueAt
    ? new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "Asia/Yangon",
      }).format(new Date(row.dueAt))
    : "—";
  const detail = [
    row.stepsTotal
      ? d.stepsDone
          .replace("{done}", String(row.stepsDone))
          .replace("{total}", String(row.stepsTotal))
      : null,
    row.status === "changes_requested" ? d.needsChanges : null,
  ].filter(Boolean);
  const turn =
    group === "checking" || group === "todo" || group === "longTerm"
      ? turnVariant[group]
      : null;
  return (
    <li className={cn(rowGrid, "border-t py-3 first:border-t-0")}>
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 wrap-anywhere">
          {localized(row.title, locale)}
        </p>
        {detail.length > 0 && (
          <p className="text-xs leading-5 text-muted-foreground">
            {detail.join(" · ")}
          </p>
        )}
      </div>
      <Badge variant={statusVariant[row.status]} className="text-xs">
        {d.appStatus[row.status]}
      </Badge>
      <p className="order-last col-span-full text-sm @lg:order-none @lg:col-span-1">
        {turn ? (
          <Badge variant={turn} className="text-xs">
            {group === "checking" ? d.turns.meetta : d.turns.student}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </p>
      <p className="text-sm tabular-nums">{due}</p>
      {group === "longTerm" && <Progress row={row} />}
    </li>
  );
}

function Group({ item }: { item: StageTaskGroup }) {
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
          <TaskRow key={row.id} row={row} group={item.group} />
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
}: {
  studentId: number;
  studentName: string;
  stage: JourneyStage;
}) {
  const { dictionary } = useLocale();
  const d = dictionary.detailLayout.stage;
  const { data, isError } = useStudentChecklist(studentId, "active");
  const checklist = data?.checklist ?? null;
  const groups = checklist ? groupStageTasks(checklist.tasks, stage) : [];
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
                rowGrid,
                "hidden text-xs font-semibold uppercase text-muted-foreground @lg:grid",
              )}
            >
              <span>{d.columns.document}</span>
              <span>{d.columns.appShows}</span>
              <span>{d.columns.turn}</span>
              <span>{d.columns.due}</span>
            </div>
            {groups.map((item) => (
              <Group key={item.group} item={item} />
            ))}
          </>
        )}
      </CardContent>
    </Card>
  );
}
