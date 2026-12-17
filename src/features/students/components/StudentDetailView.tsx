"use client";
import { useStageName } from "@/features/students/hooks/useStageName";
import { useEffect, useRef, useState } from "react";
import { useIsFetching, useQueryClient, type QueryFilters } from "@tanstack/react-query";
import {
  notFound,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { Pencil } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { BannerAction } from "@/features/students/components/detail/BannerAction";
import { OutcomeNotesSheet } from "@/features/students/components/detail/OutcomeNotesSheet";
import { MarkCompletedDialog } from "@/features/students/components/detail/MarkCompletedDialog";
import { RecordOutcomeSheet } from "@/features/students/components/detail/RecordOutcomeSheet";
import {
  CancelBookingDialog,
  type CancelTarget,
} from "@/features/students/components/booking-for-student/CancelBookingDialog";
import { RescheduleDialog } from "@/features/students/components/detail/RescheduleDialog";
import { ActivityCard } from "@/features/students/components/detail/ActivityCard";
import {
  ConsultationSteps,
  pillActionClass,
} from "@/features/students/components/detail/ConsultationSteps";
import { DetailBanner } from "@/features/students/components/detail/DetailBanner";
import { JourneyStepper } from "@/features/students/components/detail/JourneyStepper";
import { stageDueDates } from "@/features/students/lib/stage-tasks";
import { LongTermGoalsCard } from "@/features/students/components/detail/LongTermGoalsCard";
import { ApplicationSteps } from "@/features/students/components/detail/ApplicationSteps";
import { StageStepsCard } from "@/features/students/components/detail/StageStepsCard";
import { VisaCard } from "@/features/students/components/detail/VisaCard";
import { ArrivalCard } from "@/features/students/components/detail/ArrivalCard";
import { ContactHistoryCard } from "@/features/students/components/detail/ContactHistoryCard";
import { PlanSummaryCard } from "@/features/students/components/detail/PlanSummaryCard";
import { EditIntakeDialog } from "@/features/students/components/EditIntakeDialog";
import { EditProfileDialog } from "@/features/students/components/profile-for-student/EditProfileDialog";
import { OnboardingForStudentDialog } from "@/features/students/components/profile-for-student/OnboardingForStudentDialog";
import { EditUnclaimedStudentDialog } from "@/features/students/components/EditUnclaimedStudentDialog";
import { NextActionDialog } from "@/features/students/components/NextActionDialog";
import { StudentDetailHeader } from "@/features/students/components/StudentDetailHeader";
import { StudentReloadButton } from "@/features/students/components/StudentReloadButton";
import {
  ContactIntake,
  ProfileCard,
  NextActionCard,
  OnboardingAnswers,
  SavedUniversities,
} from "@/features/students/components/StudentDetailPanels";
import { detailBannerState } from "@/features/students/lib/detail-banner";
import {
  yangonDateDay,
  yangonDate,
  yangonDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import {
  isNotFoundError,
  studentKeys,
  useStudent,
  useStudentChecklist,
} from "@/features/students/queries";
import {
  journeyStages,
} from "@/features/students/types/list";
import type { StudentJourney } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

/** A card placeholder: title bar plus label/value rows, like the detail cards. */
function DetailCardSkeleton({ rows }: { rows: number }) {
  return (
    <Card>
      <CardHeader className="pb-4">
        <SkeletonBlock className="h-5 w-40" />
      </CardHeader>
      <CardContent className="space-y-4">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="space-y-1.5">
            <SkeletonBlock className="h-3.5 w-24" />
            <SkeletonBlock className="h-5 w-3/4" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

const tabs = ["overview", "profile"] as const;
type Tab = (typeof tabs)[number];

/** The current time; ticks when `startsAt` passes, so Mark as completed appears without a reload. */
function useNowAt(startsAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startsAt) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      setNow(Date.now());
      const wait = Date.parse(startsAt) - Date.now();
      // setTimeout caps at 2^31 ms; a long wait re-arms itself.
      if (wait > 0) timer = setTimeout(tick, Math.min(wait, 2 ** 31 - 1));
    };
    tick();
    return () => clearTimeout(timer);
  }, [startsAt]);
  return now;
}

export function StudentDetailView({ studentId }: { studentId: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  const { data, error, isError, refetch } = useStudent(id);
  const queryClient = useQueryClient();
  const studentQueries: QueryFilters = {
    queryKey: studentKeys.all,
    // Student-specific keys use the ID after the resource name.
    predicate: ({ queryKey }) => queryKey[2] === id,
  };
  const isFetching = useIsFetching(studentQueries) > 0;
  // Same query as the stage card: the stepper's "by <date>" lines come from the task due dates.
  const checklist = useStudentChecklist(id, "active").data?.checklist ?? null;
  // The journey as it was when the dialog opened: a refetch never closes or reopens the dialog.
  const [editing, setEditing] = useState<StudentJourney | null>(null);
  const [editingStudent, setEditingStudent] = useState(false);
  const [editingIntake, setEditingIntake] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [fillingOnboarding, setFillingOnboarding] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [recordingCallOutcome, setRecordingCallOutcome] = useState(false);
  // The open booking Mark as completed was pressed on, fixed while its confirm is open.
  const [completingCall, setCompletingCall] = useState<string | null>(null);
  const [cancellingCall, setCancellingCall] = useState<CancelTarget | null>(null);
  const [viewingNotes, setViewingNotes] = useState(false);
  // The Set next action button the card hangs under.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab: Tab = params.get("tab") === "profile" ? "profile" : "overview";
  // ?stage= picks the stage shown under the stepper; an invalid value means the current stage.
  const stage: string | null = data?.journey
    ? (data.journey.stages.find((item) => item.key === params.get("stage"))
        ?.key ?? data.journey.stage)
    : null;
  const stageName = useStageName(data?.journey?.stages);
  const now = useNowAt(data?.openBooking?.startsAt);
  if (id === null || (isError && isNotFoundError(error))) notFound();
  const reloadAction = (
    <StudentReloadButton
      fetching={isFetching}
      onReload={() => queryClient.invalidateQueries(studentQueries, { throwOnError: true })}
      errorMessage={s.detailLoadError}
      className={pillActionClass}
    />
  );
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
            actions={reloadAction}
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
          avatar={
            <SkeletonBlock className="mt-0.5 size-10 shrink-0 rounded-full sm:size-14" />
          }
          breadcrumbs={breadcrumbs}
          back={back}
          actions={
            <>
              {reloadAction}
              <SkeletonBlock className="h-8 w-24 rounded-full" />
              <SkeletonBlock className="h-8 w-28 rounded-full" />
              <SkeletonBlock className="h-8 w-28 rounded-full" />
            </>
          }
        >
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-6 w-24 rounded-full" />
            <SkeletonBlock className="h-4 w-56 max-w-full" />
          </div>
        </WorkspacePageHeader>
        <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
          <div className="space-y-1.5 pb-2 pt-1.5 sm:space-y-3">
            <div className="inline-flex max-w-full gap-1 rounded-full border bg-card p-1 shadow-sm">
              {tabs.map((name) => (
                <span
                  key={name}
                  className={
                    "rounded-full px-5 py-1.5 text-sm font-semibold sm:py-2 " +
                    (name === "overview"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground")
                  }
                >
                  {name === "overview"
                    ? dictionary.detailLayout.tabOverview
                    : dictionary.detailLayout.tabProfile}
                </span>
              ))}
            </div>
            <Card className="overflow-hidden sm:rounded-full">
              <CardContent className="overflow-x-auto px-2 py-1.5 sm:px-2.5 sm:py-2">
                <div className="grid min-w-3xl grid-cols-6 gap-1.5">
                  {journeyStages.map((item) => (
                    <div
                      key={item}
                      className="flex items-center justify-center gap-2 rounded-full border px-2.5 py-1.5 sm:px-3 sm:py-2"
                    >
                      <SkeletonBlock className="size-6 shrink-0 rounded-full" />
                      <span className="min-w-0 space-y-1">
                        <SkeletonBlock className="h-3.5 w-16" />
                        <SkeletonBlock className="h-3 w-12" />
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardContent className="flex items-center justify-between gap-3 px-5 py-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <SkeletonBlock className="mt-0.5 size-5 shrink-0 rounded-full" />
                <SkeletonBlock className="h-6 w-2/3" />
              </div>
              <SkeletonBlock className="h-8 w-28 rounded-full" />
            </CardContent>
          </Card>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0 space-y-5">
              <DetailCardSkeleton rows={4} />
              <DetailCardSkeleton rows={3} />
            </div>
            <div className="min-w-0 space-y-5">
              <DetailCardSkeleton rows={3} />
              <DetailCardSkeleton rows={4} />
            </div>
          </div>
        </div>
      </main>
    );
  }
  const journey = data.journey;
  const d = dictionary.detailLayout;
  const b = dictionary.detailBanner;
  const banner = detailBannerState(data, now);
  const { openBooking, lastCompleted, lastClosed, plan } = data;
  const modeLabel: Record<string, string> = dictionary.consultations.mode;
  const outcomeLabels: Record<string, string> =
    dictionary.recordOutcome.outcomes;
  const text = {
    noJourney: b.noJourney,
    confirmed: journey ? stageName(journey.stage) : "",
    changeRequested: b.changeRequested.replace("{name}", data.name),
    planSent: b.planSent
      .replace("{name}", data.name)
      .replace("{version}", String(plan?.version ?? "")),
    recordOutcome: dictionary.consultationCard.banner.recordOutcome.replace(
      "{name}",
      data.name,
    ),
    planToWrite: dictionary.consultationCard.banner.planToWrite.replace(
      "{name}",
      data.name,
    ),
    consultationDone: dictionary.consultationCard.banner.consultationDone
      .replace("{name}", () => data.name)
      .replace(
        "{outcome}",
        () => outcomeLabels[data.latestOutcome?.outcome ?? ""] ?? "",
      ),
    booked: openBooking
      ? b.booked
          .replace("{day}", yangonDay(openBooking.startsAt))
          .replace("{time}", yangonTime(openBooking.startsAt))
          .replace("{mode}", modeLabel[openBooking.mode] ?? openBooking.mode)
      : "",
    notBooked: b.notBooked,
  }[banner.kind];
  const note =
    banner.kind === "notBooked" && lastClosed
      ? (lastClosed.status === "no_show"
          ? b.lastNoShow
          : b.lastCancelled
        ).replace("{day}", yangonDateDay(lastClosed.date))
      : undefined;
  const planHref = "/students/" + data.id + "/plan";
  const action =
    banner.button === "recordOutcome" ? (
      <BannerAction student={data} />
    ) : banner.button ? (
      <Link
        href={
          banner.button === "openPlan"
            ? planHref
            : "/students/" + data.id + "/checklist"
        }
        className={buttonVariants({ size: "sm" }) + " text-sm"}
      >
        {banner.button === "openPlan"
          ? banner.kind === "planToWrite"
            ? dictionary.consultationCard.banner.openPlanEditor
            : b.openPlan
          : b.openChecklist}
      </Link>
    ) : undefined;
  // The tab and the stage share the URL; the default of each is left out.
  const go = (nextTab: Tab, nextStage: string | null) => {
    const query = new URLSearchParams();
    if (nextTab === "profile") query.set("tab", "profile");
    if (nextStage && nextStage !== journey?.stage)
      query.set("stage", nextStage);
    const qs = query.toString();
    router.replace(qs ? pathname + "?" + qs : pathname, { scroll: false });
  };
  const selectTab = (next: Tab) => {
    go(next, stage);
    document.getElementById("student-tab-" + next)?.focus();
  };
  const onTabKey = (event: React.KeyboardEvent, index: number) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : (index + step + tabs.length) % tabs.length;
    if (event.key !== "Home" && event.key !== "End" && step === 0) return;
    event.preventDefault();
    selectTab(tabs[next]);
  };
  const tabLabel: Record<Tab, string> = {
    overview: d.tabOverview,
    profile: d.tabProfile,
  };
  const deactivation = data.deactivation;
  const readOnly = deactivation !== null;
  // 36.6: staff edit the profile and onboarding of a signed-up, active student only.
  const canEditProfile = data.signedUp && !readOnly;
  const deactivationText = deactivation
    ? (deactivation.kind === "self"
        ? s.deactivation.bannerSelf
        : deactivation.byName
          ? s.deactivation.bannerStaff.replace(
              "{name}",
              () => deactivation.byName ?? "",
            )
          : s.deactivation.bannerStaffUnknown
      ).replace("{date}", () => yangonDate(deactivation.at))
    : "";
  const consultation = lastCompleted
    ? ({ state: "done" } as const)
    : openBooking
      ? ({ state: "booked", day: openBooking.date } as const)
      : ({ state: "notBooked" } as const);
  return (
    <main id="main-content" className="[&>header]:static">
      <StudentDetailHeader
        student={data}
        banner={banner}
        reloadAction={reloadAction}
        onSetNext={(element) => {
          opener.current = element;
          setAnchor(element);
          setEditing(journey);
        }}
      />
      <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
        {/* The page header scrolls away here (static above); the tabs and the stepper stay at the top. */}
        <div className="sticky top-0 z-20 -mx-4 space-y-1.5 bg-background px-4 pb-2 pt-1.5 md:-mx-6 md:px-6 xl:-mx-8 xl:px-8 sm:space-y-3">
          <div
            role="tablist"
            aria-label={b.tabsLabel}
            className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full border bg-card p-1 shadow-sm"
          >
            {tabs.map((name, index) => (
              <button
                key={name}
                id={"student-tab-" + name}
                type="button"
                role="tab"
                aria-selected={tab === name}
                aria-controls={"student-panel-" + name}
                tabIndex={tab === name ? 0 : -1}
                onClick={() => selectTab(name)}
                onKeyDown={(event) => onTabKey(event, index)}
                className={
                  "shrink-0 rounded-full px-5 py-1.5 text-sm sm:py-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
                  (tab === name
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground")
                }
              >
                {tabLabel[name]}
              </button>
            ))}
          </div>
          {tab === "overview" && journey && (
            <JourneyStepper
              stage={journey.stage}
              stages={journey.stages}
              selected={stage ?? journey.stage}
              onSelect={(next) => go("overview", next)}
              badge={banner.badge}
              consultation={consultation}
              consultationDoneAt={lastCompleted?.completedAt ?? null}
              dueByStage={checklist ? stageDueDates(checklist.tasks) : {}}
            />
          )}
        </div>
        {tab === "overview" ? (
          <div
            role="tabpanel"
            id="student-panel-overview"
            aria-labelledby="student-tab-overview"
            className="space-y-5"
          >
            {deactivation ? (
              <DetailBanner
                badge={null}
                tone="muted"
                text={deactivationText}
                sub={s.deactivation.bannerHint}
              />
            ) : (
              <DetailBanner
                badge={banner.badge}
                text={text}
                sub={note}
                action={action}
              />
            )}
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="min-w-0 space-y-5">
                {/* 38.1 (Q8): one numbered card per stage, driven by the student's checklist; no second task card. */}
                {journey && stage && stage !== "consultation" && (
                  <>
                    <div id="student-stage-panel" role="tabpanel">
                      {stage === "application" ? (
                        <ApplicationSteps studentId={data.id} stage={stage} readOnly={readOnly} />
                      ) : stage === "visa" ? (
                        <VisaCard studentId={data.id} stage={stage} readOnly={readOnly} />
                      ) : stage === "arrival" ? (
                        <ArrivalCard studentId={data.id} stage={stage} readOnly={readOnly} />
                      ) : (
                        <StageStepsCard studentId={data.id} stage={stage} readOnly={readOnly} />
                      )}
                    </div>
                    {/* 38.1: TOPIK and Bank balance belong to Documents; their card shows there only. */}
                    {stage === "documents" && <LongTermGoalsCard studentId={data.id} stage={stage} />}
                    {/* The study stage keeps the Arrival card as the record of the arrival. */}
                    {stage === "study" && <ArrivalCard studentId={data.id} stage={stage} readOnly={readOnly} />}
                  </>
                )}
                {journey && stage === "consultation" && (
                  <div id="student-stage-panel" role="tabpanel" tabIndex={-1}>
                    <ConsultationSteps
                      booking={
                        openBooking
                          ? {
                              startsAt: openBooking.startsAt,
                              mode: openBooking.mode,
                            }
                          : null
                      }
                      ownerName={journey.owner?.name ?? null}
                      completed={
                        lastCompleted
                          ? {
                              at: lastCompleted.completedAt,
                              byName: lastCompleted.completedByName,
                              startsAt: lastCompleted.startsAt,
                              mode: lastCompleted.mode,
                            }
                          : null
                      }
                      outcome={data.latestOutcome}
                      planSent={plan ? { version: plan.version } : null}
                      nextCheck={journey.nextCheck}
                      onReschedule={(element) => {
                        opener.current = element;
                        setRescheduling(true);
                      }}
                      planHref={planHref}
                      onCancel={(element) => {
                        opener.current = element;
                        if (openBooking)
                          setCancellingCall({
                            bookingId: openBooking.id,
                            startsAt: openBooking.startsAt,
                            mode: openBooking.mode,
                            purpose: "consultation",
                          });
                      }}
                      onMarkCompleted={(element) => {
                        opener.current = element;
                        setCompletingCall(openBooking?.id ?? null);
                      }}
                      onRecordOutcome={(element) => {
                        opener.current = element;
                        setRecordingCallOutcome(true);
                      }}
                      readOnly={readOnly}
                      onViewNotes={(element) => {
                        opener.current = element;
                        setViewingNotes(true);
                      }}
                    />
                  </div>
                )}
                <ContactIntake
                  journey={journey}
                  firstChannel={data.firstChannel}
                  fallbackPhone={data.onboarding?.phone ?? null}
                  onboarding={data.onboarding}
                  action={
                    journey &&
                    !readOnly && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={s.editAction.replace("{name}", data.name)}
                        onClick={(event) => {
                          opener.current = event.currentTarget;
                          setEditingIntake(true);
                        }}
                      >
                        <Pencil aria-hidden="true" className="size-4" />
                      </Button>
                    )
                  }
                />
                <ContactHistoryCard contacts={data.contacts} />
              </div>
              <div className="min-w-0 space-y-5">
                {journey && (
                  <NextActionCard
                    studentId={data.id}
                    studentName={data.name}
                    journey={journey}
                    readOnly={readOnly}
                  />
                )}
                {journey && <ActivityCard entries={data.activity} />}
                {plan && (
                  <PlanSummaryCard
                    href={planHref}
                    version={plan.version}
                    status={plan.status}
                    school={plan.university || null}
                    program={plan.program || null}
                    start={plan.start || null}
                    topik={plan.topik || null}
                  />
                )}
              </div>
            </div>
          </div>
        ) : (
          <div
            role="tabpanel"
            id="student-panel-profile"
            aria-labelledby="student-tab-profile"
            className="grid items-start gap-5 xl:grid-cols-3"
          >
            <div className="min-w-0 space-y-5 xl:col-span-2">
              <ProfileCard
                profile={data.profile}
                email={data.email}
                canEdit={canEditProfile}
                onEdit={(element) => {
                  opener.current = element;
                  setEditingProfile(true);
                }}
              />
              <OnboardingAnswers
                onboarding={data.onboarding}
                canEdit={canEditProfile}
                onFill={(element) => {
                  opener.current = element;
                  setFillingOnboarding(true);
                }}
              />
            </div>
            <div className="min-w-0">
              <SavedUniversities items={data.savedUniversities} />
            </div>
          </div>
        )}
      </div>
      {editing && (
        <NextActionDialog
          studentId={data.id}
          studentName={data.name}
          journey={editing}
          anchor={anchor}
          onClose={() => setEditing(null)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
      <RescheduleDialog
        student={data}
        open={rescheduling}
        onOpenChange={setRescheduling}
        returnFocus={() => opener.current?.focus()}
      />
      {cancellingCall && (
        <CancelBookingDialog
          studentId={data.id}
          studentName={data.name}
          target={cancellingCall}
          onClose={() => {
            setCancellingCall(null);
            const target = opener.current?.isConnected
              ? opener.current
              : document.getElementById("student-stage-panel");
            target?.focus();
          }}
        />
      )}
      <MarkCompletedDialog
        bookingId={completingCall}
        studentName={data.name}
        onClose={() => setCompletingCall(null)}
        returnFocus={() => {
          const target = opener.current?.isConnected
            ? opener.current
            : document.getElementById("student-stage-panel");
          target?.focus();
        }}
      />
      <RecordOutcomeSheet
        student={data}
        open={recordingCallOutcome}
        onOpenChange={setRecordingCallOutcome}
        returnFocus={() => {
          const target = opener.current?.isConnected
            ? opener.current
            : document.getElementById("student-stage-panel");
          target?.focus();
        }}
      />
      <OutcomeNotesSheet
        student={data}
        open={viewingNotes}
        onOpenChange={setViewingNotes}
        returnFocus={() => opener.current?.focus()}
      />
      {editingIntake && journey && (
        <EditIntakeDialog
          studentId={data.id}
          journey={journey}
          onEditIdentity={
            data.signUp.state !== "signedUp"
              ? () => {
                  setEditingIntake(false);
                  setEditingStudent(true);
                }
              : undefined
          }
          onClose={() => setEditingIntake(false)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
      {editingProfile && canEditProfile && (
        <EditProfileDialog
          studentId={data.id}
          profile={data.profile}
          onClose={() => setEditingProfile(false)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
      {fillingOnboarding && canEditProfile && (
        <OnboardingForStudentDialog
          studentId={data.id}
          studentName={data.name}
          latest={data.onboarding?.latest ?? null}
          options={data.savedUniversityOptions}
          onClose={() => setFillingOnboarding(false)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
      {editingStudent && data.signUp.state !== "signedUp" && (
        <EditUnclaimedStudentDialog
          student={data}
          onClose={() => setEditingStudent(false)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
    </main>
  );
}
