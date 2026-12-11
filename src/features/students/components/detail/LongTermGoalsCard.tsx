"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BankSection } from "@/features/students/components/detail/long-term/BankSection";
import { TopikSection } from "@/features/students/components/detail/long-term/TopikSection";
import { dateOnly } from "@/features/students/components/detail/long-term/format";
import { GoalSection, listItem } from "@/features/students/components/detail/long-term/parts";
import { useLongTermGoals } from "@/features/students/queries";
import type { LongTermGoals } from "@/features/students/types/long-term-goals";
import type { JourneyStage } from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";

/** 09.5: the student's past exams, read-only; staff add and edit them on the TOPIK calendar. */
function PastExamsSection({
  exams,
}: {
  exams: LongTermGoals["pastExams"];
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const p = dictionary.topikCalendar.pastExams;
  return (
    <GoalSection title={t.pastExams}>
      <ul className="divide-y divide-border">
        {exams.map((exam) => {
          const facts = [
            dateOnly(exam.testDate, locale),
            exam.level !== null && `${p.columns.level} ${exam.level}`,
            exam.totalScore !== null && `${p.columns.total} ${exam.totalScore}`,
          ].filter(Boolean);
          return (
            <li key={exam.id} className={listItem}>
              <p className="text-sm font-semibold wrap-anywhere">{exam.examLabel}</p>
              <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
              {exam.file?.url && (
                <a
                  href={exam.file.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block rounded-sm text-sm font-semibold text-primary-hover underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {p.viewFile}
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <Link
        href="/topik-calendar?view=students"
        className="inline-block rounded-sm text-sm font-semibold text-primary-hover underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t.managePastExams}
      </Link>
    </GoalSection>
  );
}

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
  if (data && !data.topik && !data.bank && data.pastExams.length === 0) return null;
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
            {data.pastExams.length > 0 && (
              <PastExamsSection exams={data.pastExams} />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
