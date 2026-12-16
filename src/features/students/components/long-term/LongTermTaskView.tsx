"use client";
import { useState } from "react";
import { notFound } from "next/navigation";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pillActionClass } from "@/features/students/components/detail/ConsultationSteps";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkipLongTermDialog } from "@/features/students/components/detail/SkipLongTermDialog";
import { PastExamsSection } from "@/features/students/components/detail/LongTermGoalsCard";
import { Progress } from "@/features/students/components/detail/StageTasksCard";
import { BankFacts, BankPapers } from "@/features/students/components/detail/long-term/BankSection";
import { TopikCertificate, TopikFacts } from "@/features/students/components/detail/long-term/TopikSection";
import { useStageName } from "@/features/students/hooks/useStageName";
import {
  isNotFoundError,
  useLongTermGoals,
  useStudent,
  useStudentChecklist,
} from "@/features/students/queries";
import { localized } from "@/features/task-templates/labels";
import { useLocale } from "@/providers/locale-provider";
import { RegistrationsList, ReportsList, ScoresList } from "./GoalLists";
import { StepConfirmDialog } from "./StepConfirmDialog";
import { StepsCard } from "./StepsCard";

const shown = 5;

function DetailCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="@container space-y-5">{children}</CardContent>
    </Card>
  );
}

/** 28.2: one long-term task (TOPIK or Bank balance) for one student: steps, records, and the staff actions. */
export function LongTermTaskView({
  studentId,
  taskKey,
}: {
  studentId: string;
  taskKey: "topik" | "bank-balance";
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.longTermPage;
  const goalsT = dictionary.studentWorkspace.goals;
  const skipT = dictionary.detailLayout.stage.skip;
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  const checklist = useStudentChecklist(id, "active");
  const stageName = useStageName(checklist.data?.checklist?.stages);
  const goals = useLongTermGoals(id);
  const student = useStudent(id).data;
  const [skipDialog, setSkipDialog] = useState<{
    action: "skip" | "undo";
    expectedEventId: string | null;
  } | null>(null);
  const [removing, setRemoving] = useState<{ reportId: string; amount: string; date: string } | null>(null);
  const [all, setAll] = useState(false);
  if (id === null || (checklist.isError && isNotFoundError(checklist.error))) notFound();

  const amount = (value: number) => new Intl.NumberFormat(locale === "my" ? "my-MM" : "en-GB").format(value);
  const name = student?.name ?? "";
  const task = checklist.data?.checklist?.tasks.find((x) => x.taskKey === taskKey) ?? null;
  const title = task ? localized(task.content.title, locale) : taskKey === "topik" ? goalsT.topikTitle : goalsT.bankTitle;
  const readOnly = !!checklist.data?.checklist?.readOnly || !!student?.deactivation;
  const header = (description?: string, actions?: React.ReactNode) => (
    <WorkspacePageHeader
      title={title}
      description={description}
      actions={actions}
      back={
        student
          ? { href: `/students/${student.id}`, label: student.name }
          : { href: "/students", label: dictionary.studentWorkspace.breadcrumb }
      }
      breadcrumbs={[
        { label: dictionary.studentWorkspace.breadcrumb, href: "/students" },
        ...(student ? [{ label: student.name, href: `/students/${student.id}` }] : []),
        { label: title },
      ]}
    />
  );

  if (checklist.isError || goals.isError)
    return (
      <main id="main-content">
        {header()}
        <div role="alert" className="px-4 py-12 text-center">
          <p className="text-sm text-muted-foreground">{t.loadError}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void Promise.all([checklist.refetch(), goals.refetch()])}
          >
            {t.retry}
          </Button>
        </div>
      </main>
    );
  if (!checklist.data || !goals.data || !student)
    return (
      <main id="main-content" aria-busy="true">
        <LoadingStatus />
        {header()}
        <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:px-8">
          <SkeletonBlock className="h-64 rounded-2xl" />
          <SkeletonBlock className="h-64 rounded-2xl" />
        </div>
      </main>
    );

  const topik = taskKey === "topik" ? goals.data.topik : null;
  const bank = taskKey === "bank-balance" ? goals.data.bank : null;
  const section = topik ?? bank;
  if (!task || !section)
    return (
      <main id="main-content">
        {header()}
        <div className="mx-4 rounded-xl border border-dashed px-4 py-8 text-center md:mx-6 xl:mx-8">
          <p className="font-medium">{t.notOnChecklist.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t.notOnChecklist.body.replace("{name}", () => name).replace("{task}", () => title)}
          </p>
        </div>
      </main>
    );

  const done = task.steps.filter((step) => step.status === "completed").length;
  const skipped = task.status === "completed" ? null : task.skip?.skipped ?? null;
  const canSkip = !!task.skip && task.status !== "completed" && !readOnly;
  const actions = (
    <>
      {skipped && (
        <Badge variant="purple" className="text-xs">
          {skipT.badge}
        </Badge>
      )}
      {canSkip && (
        <Button
          type="button"
          variant="outline"
          className="rounded-full border-primary-hover px-4 text-sm text-primary-hover"
          onClick={() =>
            setSkipDialog({
              action: skipped ? "undo" : "skip",
              expectedEventId: task.skip?.lastEventId ?? null,
            })
          }
        >
          {skipped ? skipT.undoPill : skipT.pill}
        </Button>
      )}
    </>
  );
  const description = [
    stageName(task.stage),
    t.description.replace("{done}", String(done)).replace("{total}", String(task.steps.length)),
    skipped && skipT.by.replace("{name}", () => skipped.byName).replace("{date}", () =>
      new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Yangon" }).format(new Date(skipped.at)),
    ),
  ]
    .filter(Boolean)
    .join(" · ");

  const rows = bank ? (all ? bank.reports : bank.reports.slice(0, shown)) : [];
  return (
    <main id="main-content">
      {header(description, actions)}
      <div className="px-4 pb-4 md:px-6 xl:px-8">
        <Progress
          steps={task.steps.map((step) => ({ id: step.id, title: step.content.title, status: step.status }))}
        />
      </div>
      <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:px-8">
        <div className="min-w-0 space-y-5">
          <StepsCard
            studentId={id!}
            studentName={name}
            task={task}
            steps={section.steps}
            topik={topik}
            upload={section.upload}
            readOnly={readOnly}
          />
          {topik && (
            <>
              <DetailCard title={goalsT.registrations}>
                <RegistrationsList registrations={topik.registrations} hideTitle />
              </DetailCard>
              <DetailCard title={goalsT.scores}>
                <ScoresList scores={topik.scores} hideTitle />
              </DetailCard>
            </>
          )}
          {bank && (
            <DetailCard title={goalsT.reports}>
              <ReportsList
                hideTitle
                rows={rows}
                action={(row) =>
                  row.removable && !readOnly ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={cn(pillActionClass, "border-primary/60")}
                      aria-label={t.removeLabel.replace("{amount}", () => goalsT.mmk.replace("{amount}", amount(row.amountMmk)))}
                      onClick={() =>
                        setRemoving({
                          reportId: row.id,
                          amount: amount(row.amountMmk),
                          date: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Yangon" }).format(new Date(row.reportedAt)),
                        })
                      }
                    >
                      {t.actions.remove}
                    </Button>
                  ) : null
                }
              />
              {bank.reports.length > shown && !all && (
                <Button type="button" variant="outline" size="sm" className="text-sm" onClick={() => setAll(true)}>
                  {goalsT.showAll}
                </Button>
              )}
            </DetailCard>
          )}
        </div>
        <div className="min-w-0 space-y-5">
          <DetailCard title={t.details}>
            {topik && (
              <>
                <TopikFacts topik={topik} />
                <TopikCertificate topik={topik} studentId={id!} />
              </>
            )}
            {bank && (
              <>
                <BankFacts bank={bank} />
                <BankPapers bank={bank} studentId={id!} />
              </>
            )}
          </DetailCard>
          {topik && goals.data.pastExams.length > 0 && (
            <Card>
              <CardContent className="@container pt-6">
                <PastExamsSection exams={goals.data.pastExams} />
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {skipDialog && (
        <SkipLongTermDialog
          action={skipDialog.action}
          studentId={id!}
          studentName={name}
          taskId={task.id}
          taskTitle={title}
          expectedEventId={skipDialog.expectedEventId}
          onClose={() => setSkipDialog(null)}
        />
      )}
      {removing && (
        <StepConfirmDialog
          studentId={id!}
          studentName={name}
          action={{ kind: "remove", ...removing }}
          onClose={() => setRemoving(null)}
        />
      )}
    </main>
  );
}
