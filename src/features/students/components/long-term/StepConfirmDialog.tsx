"use client";
import {
  confirmBankStep,
  confirmTopikStudy,
  confirmTopikTest,
  removeBankReport,
  retakeTopik,
} from "@/app/(workspace)/students/long-term-actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useLocale } from "@/providers/locale-provider";
import { useLongTermWrite } from "./useLongTermWrite";

export type ConfirmKind =
  | { kind: "study" | "test" | "plan" | "hold" }
  | { kind: "retake"; stepKey: "topik:test" | "topik:score" | "topik:upload" }
  | { kind: "remove"; reportId: string; amount: string; date: string };

/** Confirm one step write: Mark study done / test taken, Confirm plan / hold, Retake, Remove report. Mount per open. */
export function StepConfirmDialog({
  studentId,
  studentName,
  action,
  onClose,
}: {
  studentId: number;
  studentName: string;
  action: ConfirmKind;
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.longTermPage;
  const c = t.confirm[action.kind];
  const { submit, isPending, error } = useLongTermWrite(
    (requestId) => {
      switch (action.kind) {
        case "study":
          return confirmTopikStudy({ studentId, requestId });
        case "test":
          return confirmTopikTest({ studentId, requestId });
        case "plan":
          return confirmBankStep({ studentId, stepKey: "bank-balance:plan", requestId });
        case "hold":
          return confirmBankStep({ studentId, stepKey: "bank-balance:hold", requestId });
        case "retake":
          return retakeTopik({ studentId, stepKey: action.stepKey, requestId });
        case "remove":
          return removeBankReport({ studentId, reportId: action.reportId });
      }
    },
    action.kind === "remove" ? t.toasts.removed : t.toasts.done,
    onClose,
  );
  const fill = (text: string) =>
    text
      .replace("{name}", () => studentName)
      .replace("{amount}", () => (action.kind === "remove" ? action.amount : ""))
      .replace("{date}", () => (action.kind === "remove" ? action.date : ""));
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={fill(c.title)}
      description={fill(c.body)}
      confirmLabel={c.confirm}
      pendingLabel={t.confirm.saving}
      cancelLabel={t.confirm.cancel}
      tone={action.kind === "remove" ? "destructive" : "default"}
      isPending={isPending}
      onConfirm={() => void submit()}
    >
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
