"use client";
import { useRef, useState } from "react";
import { notFound } from "next/navigation";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { JourneyProgress } from "@/features/students/components/JourneyProgress";
import { NextActionDialog } from "@/features/students/components/NextActionDialog";
import { StudentDetailHeader } from "@/features/students/components/StudentDetailHeader";
import {
  CaseDetails,
  OnboardingAnswers,
  SavedUniversities,
} from "@/features/students/components/StudentDetailPanels";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { isNotFoundError, useStudent } from "@/features/students/queries";
import type { StudentJourney } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

export function StudentDetailView({ studentId }: { studentId: string }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  const { data, error, isError, refetch } = useStudent(id);
  // The journey as it was when the dialog opened: a refetch never closes or reopens the dialog.
  const [editing, setEditing] = useState<StudentJourney | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  if (id === null || (isError && isNotFoundError(error))) notFound();
  if (!data) {
    const breadcrumbs = [{ label: t.breadcrumb, href: "/students" }];
    const back = { href: "/students", label: t.breadcrumb };
    if (isError)
      return (
        <main id="main-content">
          <WorkspacePageHeader
            title={t.breadcrumb}
            breadcrumbs={breadcrumbs}
            back={back}
          />
          <div role="alert" className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{s.detailLoadError}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-3"
              onClick={() => void refetch()}
            >
              {s.listRetry}
            </Button>
          </div>
        </main>
      );
    return (
      <main id="main-content" aria-busy="true">
        <LoadingStatus />
        <WorkspacePageHeader
          title={<SkeletonBlock className="h-8 w-48 max-w-full" />}
          breadcrumbs={breadcrumbs}
          back={back}
        />
        <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
          <SkeletonBlock className="h-20 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
          <div className="grid items-start gap-5 xl:grid-cols-3">
            <SkeletonBlock className="h-80 rounded-2xl xl:col-span-2" />
            <SkeletonBlock className="h-64 rounded-2xl" />
          </div>
        </div>
      </main>
    );
  }
  const journey = data.journey;
  const dueDate =
    journey?.nextCheck &&
    (journey.nextCheck === yangonToday()
      ? t.today
      : new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(journey.nextCheck + "T00:00:00Z")));
  return (
    <main id="main-content">
      <StudentDetailHeader
        student={data}
        onSetNext={(element) => {
          opener.current = element;
          setEditing(journey);
        }}
      />
      <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
        {journey ? (
          <>
            <JourneyProgress stage={journey.stage} />
            <Card className="border-primary/40 bg-primary-tint/60">
              <CardContent className="flex flex-col gap-4 px-5 py-4.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase leading-4 text-primary-hover">
                    {s.detailNow} · {t[journey.turn]} · {s.detailDue}{" "}
                    {dueDate || t.noDate}
                  </p>
                  <h2 className="mt-1 text-lg font-bold leading-6 wrap-anywhere">
                    {journey.customAction || s.detailNoAction}
                  </h2>
                  {!journey.customAction && (
                    <p className="mt-1 text-sm leading-5 text-muted-foreground">
                      {s.detailNoActionHint}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="shrink-0 text-sm"
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setEditing(journey);
                  }}
                >
                  {s.detailSetNext}
                </Button>
              </CardContent>
            </Card>
          </>
        ) : (
          <Card>
            <CardContent className="px-5 py-4.5 text-sm text-muted-foreground">
              {s.detailNoJourney}
            </CardContent>
          </Card>
        )}
        <div className="grid items-start gap-5 xl:grid-cols-3">
          <div className="min-w-0 xl:col-span-2">
            <OnboardingAnswers onboarding={data.onboarding} />
          </div>
          <div className="min-w-0 space-y-5">
            <SavedUniversities items={data.savedUniversities} />
            <CaseDetails journey={journey} />
          </div>
        </div>
      </div>
      {editing && (
        <NextActionDialog
          studentId={data.id}
          studentName={data.name}
          journey={editing}
          onClose={() => setEditing(null)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
    </main>
  );
}
