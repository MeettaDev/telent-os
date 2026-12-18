"use client";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useStudent, useStudentChecklist } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";
import { ApplicationRow, type StepState } from "./ApplicationRow";
import { ApplicationSheets, type RecordKind, type SheetState } from "./ApplicationSheets";
import { applicationBadge, applicationRows, type ButtonId, type CardBadge, type CardRow } from "./application-rows";
import { useApplication } from "./useApplication";
import { KindStepRow, statusVariant, useRemindStep, useRemindable } from "./KindStepRow";
import { StepList, StepListSkeleton, TurnBadge, useStepColumns } from "./step-columns";
import { KindStepRows } from "./StageStepsCard";
import { orderSteps, stageStepEntries } from "./stage-step-entries";
import { EarlierApplications } from "./EarlierApplications";
import { localized } from "@/features/task-templates/labels";
import { UploadDialog } from "@/features/students/components/long-term/UploadDialog";
import { CancelBookingDialog, type CancelTarget } from "@/features/students/components/booking-for-student/CancelBookingDialog";
import { PracticeDialog, type PracticeTarget } from "@/features/students/components/booking-for-student/PracticeDialog";
import { practicePills } from "@/features/students/components/booking-for-student/practice-buttons";
import type { SendBlock } from "@/lib/server/staff-upload-steps";

const badgeVariant = {
  locked: "secondary",
  writing: "tint",
  checking: "warning",
  toSend: "tint",
  interview: "tint",
  waitingResult: "secondary",
  notAccepted: "destructive",
  tuition: "tint",
  certificateToRecord: "warning",
  done: "success",
} as const satisfies Record<CardBadge, string>;

// Which record sheet a button opens, and which of the row's records it prefills from.
const sheetOf: Partial<Record<ButtonId, { kind: RecordKind; change: boolean; record: string }>> = {
  recordSent: { kind: "sent", change: false, record: "application_sent" },
  changeSent: { kind: "sent", change: true, record: "application_sent" },
  recordInterview: { kind: "interview", change: false, record: "school_interview" },
  changeInterview: { kind: "interview", change: true, record: "school_interview" },
  recordResult: { kind: "result", change: false, record: "application_result" },
  changeResult: { kind: "result", change: true, record: "application_result" },
  changeInvoice: { kind: "invoice", change: true, record: "tuition_invoice" },
  recordCertificate: { kind: "certificate", change: false, record: "admission_certificate" },
  changeCertificate: { kind: "certificate", change: true, record: "admission_certificate" },
};

/** The University application card (10.2): shows on the application stage once the checklist has the task. */
export function ApplicationSteps({
  studentId,
  stage,
  readOnly,
}: {
  studentId: number;
  stage: string;
  /** 16.2: a deactivated student: no Record or Change buttons. */
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.application;
  const on = stage === "application";
  const { data, isPending, isError } = useApplication(studentId, on);
  const student = useStudent(on ? studentId : null).data;
  const [sheet, setSheet] = useState<SheetState | null>(null);
  // 36.2: the send block read at click; the dialog keeps it.
  const [sending, setSending] = useState<SendBlock | null>(null);
  // 36.5: the booking dialogs keep the ids they opened with; the opener takes focus back.
  const [practice, setPractice] = useState<PracticeTarget | null>(null);
  const [cancelling, setCancelling] = useState<CancelTarget | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const checklist = useStudentChecklist(studentId, "active").data?.checklist ?? null;
  if (!on) return null;
  if (isPending)
    return (
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <StepListSkeleton rows={5} />
        </CardContent>
      </Card>
    );
  if (isError)
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-destructive-foreground" role="alert">
          {t.loadError}
        </CardContent>
      </Card>
    );
  if (!data.task) return null;
  const task = data;

  const rows = applicationRows(task, studentId).map((row) =>
    row.key === "interview" && student
      ? { ...row, buttons: [...practicePills(student).map((id) => ({ id })), ...row.buttons] }
      : row,
  );
  const badge = applicationBadge(task, rows);
  const firstOpen = rows.findIndex((r) => !r.done);
  // 38.1: the checklist decides which steps show and in what order; a step the card has no row for gets a kind row.
  const entries = checklist ? stageStepEntries(checklist.tasks, "application") : null;
  const items = orderSteps(entries?.builtIn ?? null, rows.map((row) => ({ row, stepId: row.step?.id ?? "" })));
  const staff = entries?.staff ?? [];

  function onButton(id: ButtonId, row: CardRow, opener_: HTMLElement) {
    if (id === "history") {
      const title = row.step ? localized(row.step.title, locale) : "";
      return setSheet({ type: "history", title, records: row.records, opener: opener_ });
    }
    if (id === "bookPractice" || id === "movePractice" || id === "cancelBooking") {
      opener.current = opener_;
      const open = student?.openPractice;
      if (id === "bookPractice") return setPractice({ kind: "book" });
      if (!open) return;
      if (id === "movePractice") return setPractice({ kind: "move", bookingId: open.id, startsAt: open.startsAt, mode: open.mode });
      return setCancelling({ bookingId: open.id, startsAt: open.startsAt, mode: open.mode, purpose: "interview_practice" });
    }
    if (id === "sendForStudent") return setSending(task.send?.tuitionReceipt ?? null);
    const target = sheetOf[id];
    if (!target || !row.step) return;
    setSheet({
      type: "record",
      ...target,
      step: row.step,
      latest: task.records.find((r) => r.kind === target.record) ?? null,
      opener: opener_,
    });
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <CardTitle>{t.title}</CardTitle>
        <Badge variant={badgeVariant[badge]}>{t.badge[badge]}</Badge>
      </CardHeader>
      <CardContent>
        {task.task.status === "locked" && <p className="mb-4 text-sm text-muted-foreground">{t.locked}</p>}
        <StepList first="step">
          {items.map((item, index) => {
            if (item.kind === "generic")
              return <KindStepRow key={item.entry.step.id} n={index + 1} entry={item.entry} studentId={studentId} readOnly={readOnly} />;
            const { row } = item.row;
            const state: StepState = row.done ? "done" : rows.indexOf(row) === firstOpen && task.task.status !== "locked" ? "current" : "later";
            return (
              <KnownRow
                key={row.key}
                n={index + 1}
                row={row}
                state={state}
                schoolName={task.school}
                onButton={onButton}
                readOnly={readOnly}
                studentId={studentId}
              />
            );
          })}
          <KindStepRows entries={staff} startAt={items.length + 1} studentId={studentId} readOnly={readOnly} />
        </StepList>
        <EarlierApplications
          items={task.earlierApplications}
          steps={task.steps}
          onHistory={(title, records, opener) => setSheet({ type: "history", title, records, opener })}
        />
      </CardContent>
      {sending && (
        <UploadDialog
          kind="send"
          studentId={studentId}
          studentName={student?.name ?? ""}
          stepKey="tuition-receipt"
          document="tuitionReceipt"
          send={sending}
          onClose={() => setSending(null)}
        />
      )}
      {practice && (
        <PracticeDialog
          studentId={studentId}
          studentName={student?.name ?? ""}
          target={practice}
          onClose={() => setPractice(null)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
      {cancelling && (
        <CancelBookingDialog studentId={studentId} studentName={student?.name ?? ""} target={cancelling}
          onClose={() => {
            setCancelling(null);
            if (opener.current?.isConnected) opener.current.focus();
          }}
        />
      )}
      <ApplicationSheets
        studentId={studentId}
        studentName={student?.name ?? ""}
        task={task}
        sheet={sheet}
        onClose={() => setSheet(null)}
      />
    </Card>
  );
}

/** A rich row with Remind where `canRemindStep` allows (its step is found in the checklist by id). */
function KnownRow({
  studentId,
  ...props
}: React.ComponentProps<typeof ApplicationRow> & { studentId: number }) {
  const { dictionary } = useLocale();
  const remind = useRemindStep(studentId, useRemindable(studentId, props.row.step?.id ?? "", props.readOnly ?? false));
  const columns = useStepColumns(studentId, props.row.step?.id ?? "");
  const status = columns.step?.status;
  return (
    <>
      <ApplicationRow
        {...props}
        status={
          status ? (
            <Badge variant={statusVariant[status]} className="text-xs">
              {dictionary.detailLayout.stage.appStatus[status]}
            </Badge>
          ) : undefined
        }
        turn={<TurnBadge turn={columns.turn} />}
        due={columns.due}
        extraButtons={remind.buttons}
      />
      {remind.dialog}
    </>
  );
}
