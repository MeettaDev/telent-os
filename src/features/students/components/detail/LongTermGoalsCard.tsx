"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BankSection } from "@/features/students/components/detail/long-term/BankSection";
import { TopikSection } from "@/features/students/components/detail/long-term/TopikSection";
import { useLongTermGoals } from "@/features/students/queries";
import type { JourneyStage } from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";

// 09.3: view-only card under the stage tasks. It shows when the active checklist has the TOPIK or
// Bank balance task (the server returns null for a missing one); until then it stays out of the way.
export function LongTermGoalsCard({
  studentId,
  stage,
}: {
  studentId: number;
  stage: JourneyStage;
}) {
  void stage;
  const { data, isError, refetch } = useLongTermGoals(studentId);
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  if (!data && !isError) return null;
  if (data && !data.topik && !data.bank) return null;
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{t.title}</CardTitle>
      </CardHeader>
      <CardContent className="@container space-y-5">
        {isError || !data ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-muted-foreground">
              {t.loadError}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              {t.retry}
            </Button>
          </div>
        ) : (
          <>
            {data.topik && (
              <TopikSection topik={data.topik} studentId={studentId} />
            )}
            {data.bank && (
              <BankSection bank={data.bank} studentId={studentId} />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
