"use client";
import { notFound } from "next/navigation";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { MmkRateWarning } from "@/features/students/components/plan/MmkRateWarning";
import { PlanEditor } from "@/features/students/components/PlanEditor";
import { isNotFoundError, useStudentPlan } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

/** The plan page: loads the plan data, then hands it to the editor. */
export function StudentPlanView({ studentId }: { studentId: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  const { data, error, isError, refetch } = useStudentPlan(id);
  if (id === null || (isError && isNotFoundError(error))) notFound();
  if (data)
    return (
      <>
        <MmkRateWarning />
        <PlanEditor key={id} data={data} />
      </>
    );
  const breadcrumbs = [
    { label: t.breadcrumb, href: "/students" },
    { label: t.plan.title },
  ];
  const back = {
    href: "/students/" + studentId,
    label: dictionary.students.student,
  };
  if (isError)
    return (
      <main id="main-content">
        <WorkspacePageHeader
          title={t.plan.title}
          breadcrumbs={breadcrumbs}
          back={back}
        />
        <div role="alert" className="px-4 py-12 text-center">
          <p className="text-sm text-muted-foreground">{t.plan.loadError}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void refetch()}
          >
            {t.plan.retry}
          </Button>
        </div>
      </main>
    );
  return (
    <main id="main-content" aria-busy="true">
      <LoadingStatus />
      <WorkspacePageHeader
        title={t.plan.title}
        breadcrumbs={breadcrumbs}
        back={back}
      />
      <div className="grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-3 xl:px-8">
        <div className="grid gap-5 rounded-2xl border bg-card p-5 sm:grid-cols-2 xl:col-span-2">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-2">
              <SkeletonBlock className="h-4 w-1/2" />
              <SkeletonBlock className="h-10" />
            </div>
          ))}
          <SkeletonBlock className="h-28 sm:col-span-2" />
        </div>
        <SkeletonBlock className="h-64 rounded-2xl" />
      </div>
    </main>
  );
}
