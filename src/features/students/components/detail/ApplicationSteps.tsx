"use client";
import { useState } from "react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useStudent } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";
import { ApplicationRow, type StepState } from "./ApplicationRow";
import { ApplicationSheets, type RecordKind, type SheetState } from "./ApplicationSheets";
import { applicationBadge, applicationRows, type ButtonId, type CardBadge, type CardRow } from "./application-rows";
import { useApplication } from "./useApplication";
import { EarlierApplications } from "./EarlierApplications";
import { localized } from "@/features/task-templates/labels";
import { UploadDialog } from "@/features/students/components/long-term/UploadDialog";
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
  readOnly = false,
}: {
  studentId: number;
  stage: string;
  /** 16.2: a deactivated student: no Record or Change buttons. */
  readOnly?: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.application;
  const on = stage === "application";
  const { data, isPending, isError } = useApplication(studentId, on);
  const student = useStudent(on ? studentId : null).data;
  const [sheet, setSheet] = useState<SheetState | null>(null);
  // 36.2: the send block read at click; the dialog keeps it.
  const [sending, setSending] = useState<SendBlock | null>(null);
  if (!on) return null;
  if (isPending)
    return (
      <Card>
        <CardContent className="pt-6">
          <SkeletonBlock className="h-40 rounded-xl" />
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

  const rows = applicationRows(task, studentId);
  const badge = applicationBadge(task, rows);
  const firstOpen = rows.findIndex((r) => !r.done);

  function onButton(id: ButtonId, row: CardRow, opener: HTMLElement) {
    if (id === "history") {
      const title = row.step ? localized(row.step.title, locale) : "";
      return setSheet({ type: "history", title, records: row.records, opener });
    }
    if (id === "sendForStudent") return setSending(task.send?.tuitionReceipt ?? null);
    const target = sheetOf[id];
    if (!target || !row.step) return;
    setSheet({
      type: "record",
      ...target,
      step: row.step,
      latest: task.records.find((r) => r.kind === target.record) ?? null,
      opener,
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
        <ol className="space-y-4">
          {rows.map((row, index) => {
            const state: StepState = row.done ? "done" : index === firstOpen && task.task.status !== "locked" ? "current" : "later";
            return (
              <ApplicationRow
                key={row.key}
                n={index + 1}
                row={row}
                state={state}
                schoolName={task.school}
                onButton={onButton}
                readOnly={readOnly}
              />
            );
          })}
        </ol>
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
