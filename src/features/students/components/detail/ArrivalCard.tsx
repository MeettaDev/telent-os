"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys, useStudent, useStudentChecklist } from "@/features/students/queries";
import { ConfirmForStudentDialog, type ConfirmTarget } from "@/features/students/components/long-term/ConfirmForStudentDialog";
import { UploadDialog } from "@/features/students/components/long-term/UploadDialog";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import type { ArrivalCase } from "@/lib/server/arrival-case";
import { useLocale } from "@/providers/locale-provider";
import { arrivalRows, type ConfirmRow, type SendRow } from "./arrival-card-rows";
import { FlightDetailsEditor } from "./FlightDetailsEditor";
import { showsAction } from "./shows-action";
import { KindStepRow, StepButton, StepLink, useRemindStep, useRemindable } from "./KindStepRow";
import { StepList, StepListSkeleton, TurnBadge, useStepColumns } from "./step-columns";
import { StageStepsCard, KindStepRows } from "./StageStepsCard";
import { StepRow, stepLineTone } from "./StepRow";
import { orderSteps, stageStepEntries, stepState } from "./stage-step-entries";
import type { WorkflowStatus } from "@/features/students/types/checklist";

/** One arrival row as the card draws it (12.1). */
export type ArrivalRowView = {
  key: string;
  stepId: string;
  status: WorkflowStatus;
  /** Row title, already localized. */
  title: string;
  /** Secondary line, already localized; null hides it. */
  detail: string | null;
  badge: { label: string; variant: "secondary" | "warning" | "tint" | "destructive" | "success" };
  /** Pill on the right: a link (View) or a button (Add / Change). */
  action: { label: string; ariaLabel: string; href?: string; onClick?: (element: HTMLElement) => void } | null;
};

const sendStepKey = { ticket: "book-flight", dorm: "school-check-in", arc: "alien-registration" } as const;

function ArrivalStepRow({
  n,
  row,
  flight,
  studentId,
  readOnly,
}: {
  n: number;
  row: ArrivalRowView;
  /** Flight details are not a step: their line and button sit under the ticket step. */
  flight: ArrivalRowView | null;
  studentId: number;
  readOnly: boolean;
}) {
  const state = stepState(row.status);
  // 16.2: a deactivated student keeps the View link; the Add, Change and Send buttons go.
  const action = showsAction(readOnly, row.action) ? row.action : null;
  const flightAction = flight && showsAction(readOnly, flight.action) ? flight.action : null;
  const remind = useRemindStep(studentId, useRemindable(studentId, row.stepId, readOnly));
  const columns = useStepColumns(studentId, row.stepId);
  return (
    <>
      <StepRow
        n={n}
        state={state}
        title={row.title}
        status={
          <Badge variant={row.badge.variant} className="text-xs">
            {row.badge.label}
          </Badge>
        }
        turn={<TurnBadge turn={columns.turn} />}
        due={columns.due}
        lines={[
          ...(row.detail ? [<p key="detail" className={stepLineTone(state)}>{row.detail}</p>] : []),
          ...(flight
            ? [
                <div key="flight" className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className={stepLineTone(state)}>{flight.detail}</p>
                  {flightAction && (
                    <StepButton label={flightAction.ariaLabel} onClick={(element) => flightAction.onClick?.(element)}>
                      {flightAction.label}
                    </StepButton>
                  )}
                </div>,
              ]
            : []),
        ]}
        buttons={[
          ...(action
            ? [
                action.href ? (
                  <StepLink key="action" href={action.href} label={action.ariaLabel}>
                    {action.label}
                  </StepLink>
                ) : (
                  <StepButton key="action" label={action.ariaLabel} onClick={(element) => action.onClick?.(element)}>
                    {action.label}
                  </StepButton>
                ),
              ]
            : []),
          ...remind.buttons,
        ]}
      />
      {remind.dialog}
    </>
  );
}

/** The Arrival card's read: GET /api/students/[id]/arrival, refetched after every save. */
function useArrivalCase(studentId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.arrival(studentId),
    enabled,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: false,
    retry: (count, error) => !(error instanceof Error && /: 4\d\d$/.test(error.message)) && count < 3,
    queryFn: async (): Promise<{ case: ArrivalCase | null }> => {
      const response = await fetch(`/api/students/${studentId}/arrival`, { cache: "no-store" });
      if (response.status === 401) {
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      if (!response.ok) throw new Error(`Arrival request failed: ${response.status}`);
      return response.json();
    },
  });
}

/** The student page's Arrival card (feature doc 12.1): hidden until the visa is Issued, then one row per step. */
export function ArrivalCard({
  studentId,
  stage,
  readOnly,
}: {
  studentId: number;
  stage: string;
  /** 16.2: a deactivated student: no Add or Change button. */
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.arrival;
  // The arrival task opens at Issued, so the stage is arrival or later; the server hides it otherwise.
  const { data, isError, refetch } = useArrivalCase(studentId, stage === "arrival" || stage === "study");
  const [open, setOpen] = useState<number | null>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const studentName = useStudent(stage === "arrival" || stage === "study" ? studentId : null).data?.name ?? "";
  // 36.2: the row's send block at click; the dialog keeps it.
  const [sending, setSending] = useState<{ row: SendRow; send: SendBlock } | null>(null);

  // 36.4: the confirm's step id and version at click; the dialog keeps them.
  const [confirming, setConfirming] = useState<ConfirmTarget | null>(null);
  const checklist = useStudentChecklist(studentId, "active").data?.checklist ?? null;

  if (stage !== "arrival" && stage !== "study") return null;
  if (isError || !data) {
    return (
      <>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          {isError ? (
            <p role="alert" className="text-sm text-muted-foreground">
              {t.loadError}{" "}
              <button type="button" className="font-semibold underline" onClick={() => void refetch()}>
                {t.retry}
              </button>
            </p>
          ) : (
            <StepListSkeleton rows={5} />
          )}
        </CardContent>
      </Card>
      {isError && <StageStepsCard studentId={studentId} stage="arrival" readOnly={readOnly} staffOnly />}
      </>
    );
  }
  const arrival = data.case;
  // No Arrival case (task locked or missing): the staff-added steps still need their menu and Remind.
  // Arrival not open yet (visa not issued): the checklist still lists its steps, locked.
  if (!arrival) return <StageStepsCard studentId={studentId} stage="arrival" readOnly={readOnly} />;

  const close = () => setOpen(null);
  // Someone else saved first: load the latest and reopen the dialog on it; a failed load closes it.
  const reload = async () => {
    const latest = await refetch();
    if (latest.isError || !latest.data?.case?.steps.bookFlight) {
      toast.error(t.errors.failed);
      close();
      return;
    }
    setOpen((current) => (current === null ? current : current + 1));
  };
  const rows = arrivalRows({
    c: arrival,
    studentId,
    t,
    locale,
    openFlight: (element) => {
      setTrigger(element);
      setOpen(0);
    },
    sendLabel: dictionary.sendForStudent.button,
    openSend: (row, element) => {
      setTrigger(element);
      const step = { ticket: arrival.steps.bookFlight, dorm: arrival.steps.schoolCheckIn, arc: arrival.steps.alienRegistration }[row];
      if (step?.send) setSending({ row, send: step.send });
    },
    confirmLabel: dictionary.confirmForStudent.confirm,
    openConfirm: (row: ConfirmRow, element) => {
      setTrigger(element);
      const step = row === "beforeFlight" ? arrival.steps.beforeFlight : arrival.steps.confirmArrival;
      if (step) setConfirming({ kind: row, stepId: step.stepId, expectedLatestId: step.latestRecordId });
    },
  });
  const { bookFlight } = arrival.steps;
  const itinerary = arrival.itinerary;
  // The arrival task's steps sit in the arrival stage, also when the page shows the study stage.
  const entries = checklist ? stageStepEntries(checklist.tasks, "arrival") : null;
  const flight = rows.find((row) => row.key === "flight") ?? null;
  const items = orderSteps(entries?.builtIn ?? null, rows.filter((row) => row !== flight));
  const staff = entries?.staff ?? [];
  const statuses = [...items.map((i) => (i.kind === "known" ? i.row.status : i.entry.step.status)), ...staff.map((e) => e.step.status)];
  const allDone = statuses.length > 0 && statuses.every((status) => status === "completed");

  return (
    <>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
          <CardTitle>{t.title}</CardTitle>
          {allDone && <Badge variant="success">{t.badge.done}</Badge>}
        </CardHeader>
        <CardContent>
          <StepList first="step">
            {items.map((item, i) =>
              item.kind === "known" ? (
                <ArrivalStepRow
                  key={item.row.stepId}
                  n={i + 1}
                  row={item.row}
                  flight={item.row.key === "ticket" ? flight : null}
                  studentId={studentId}
                  readOnly={readOnly}
                />
              ) : (
                <KindStepRow key={item.entry.step.id} n={i + 1} entry={item.entry} studentId={studentId} readOnly={readOnly} />
              ),
            )}
            <KindStepRows entries={staff} startAt={items.length + 1} studentId={studentId} readOnly={readOnly} />
          </StepList>
        </CardContent>
      </Card>
      {sending && (
        <UploadDialog
          kind="send"
          studentId={studentId}
          studentName={studentName}
          stepKey={sendStepKey[sending.row]}
          document={sending.row}
          send={sending.send}
          onClose={() => setSending(null)}
        />
      )}
      {confirming && (
        <ConfirmForStudentDialog
          studentId={studentId}
          studentName={studentName}
          target={confirming}
          onClose={() => setConfirming(null)}
        />
      )}
      {open !== null && bookFlight && (
        <FlightDetailsEditor
          key={open}
          studentId={studentId}
          stepId={bookFlight.stepId}
          latest={itinerary && { id: itinerary.id, details: itinerary.details, staffNote: itinerary.staffNote }}
          onClose={close}
          onStale={() => void reload()}
          returnFocus={() => trigger?.focus()}
        />
      )}
    </>
  );
}
