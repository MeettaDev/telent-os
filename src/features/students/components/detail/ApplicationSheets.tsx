"use client";
import { ApplicationHistorySheet } from "./ApplicationHistorySheet";
import { RecordApplicationSheet } from "./RecordApplicationSheet";
import type { ApplicationRecord, ApplicationStepRead, ApplicationCase } from "./application-types";

export type RecordKind = "sent" | "interview" | "result" | "invoice" | "certificate";
export type SheetState =
  | { type: "record"; kind: RecordKind; change: boolean; step: ApplicationStepRead; latest: ApplicationRecord | null; opener: HTMLElement }
  | { type: "history"; title: string; records: ApplicationRecord[]; opener: HTMLElement };

// shortcut: unmounts on close, so the sheet's close animation is skipped; keep the last sheet if it matters.
export function ApplicationSheets({
  studentId,
  studentName,
  task,
  sheet,
  onClose,
}: {
  studentId: number;
  studentName: string;
  task: ApplicationCase;
  sheet: SheetState | null;
  onClose: () => void;
}) {
  if (sheet?.type === "record") {
    const latestOf = (kind: ApplicationRecord["kind"]) => task.records.find((r) => r.kind === kind);
    const result = latestOf("application_result");
    return (
      <RecordApplicationSheet
        open
        onOpenChange={(open) => !open && onClose()}
        studentId={studentId}
        studentName={studentName}
        kind={sheet.kind}
        mode={sheet.change ? "change" : "record"}
        stepId={sheet.step.id}
        uploadStepId={task.steps.find((s) => s.key === "acceptance-tuition")?.id ?? sheet.step.id}
        latest={sheet.latest}
        invoice={sheet.kind === "result" ? (latestOf("tuition_invoice") ?? null) : undefined}
        decidedOn={
          sheet.kind === "invoice" && result?.outcome === "accepted" && typeof result.details.decidedOn === "string"
            ? result.details.decidedOn
            : undefined
        }
        openPractice={sheet.kind === "interview" ? task.practice.open : undefined}
        pendingPlanVersion={task.pendingReplacementPlan?.version}
        returnFocus={() => sheet.opener.focus()}
      />
    );
  }
  if (sheet?.type !== "history") return null;
  return (
    <ApplicationHistorySheet
      open
      onOpenChange={(open) => !open && onClose()}
      studentName={studentName}
      title={sheet.title}
      records={sheet.records}
      returnFocus={() => sheet.opener.focus()}
    />
  );
}
