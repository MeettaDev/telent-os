"use client";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChecklistTaskList } from "@/features/students/components/checklist/ChecklistTaskList";
import { stageKey } from "@/features/students/lib/detail-labels";
import { useStudentChecklist } from "@/features/students/queries";
import type { JourneyStage } from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";

/** The selected stage's tasks from the student's active checklist (left column, Overview). */
export function StageChecklistCard({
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
  const tasks = checklist?.tasks.filter((task) => task.stage === stage) ?? [];
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>
          {dictionary.studentWorkspace.stages[stageKey(stage)]}
        </CardTitle>
      </CardHeader>
      <CardContent>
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
        ) : tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{d.noTasks}</p>
        ) : (
          // The list is built for a full-width page: in this column it drops the Type and Due columns.
          <div className="@container min-w-0">
            <div className="@max-3xl:[&_td:nth-child(2)]:hidden @max-3xl:[&_td:nth-child(4)]:hidden @max-3xl:[&_th:nth-child(2)]:hidden @max-3xl:[&_th:nth-child(4)]:hidden">
              <ChecklistTaskList tasks={tasks} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
