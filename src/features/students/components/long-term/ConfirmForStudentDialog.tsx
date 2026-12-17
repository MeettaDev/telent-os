"use client";
import { useState } from "react";
import {
  confirmForStudent,
  markItemDoneForStudent,
} from "@/app/(workspace)/students/confirm-actions";
import { TriangleAlert } from "lucide-react";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useLocale } from "@/providers/locale-provider";
import { useConfirmForStudentWrite } from "./useConfirmForStudentWrite";

/** What the dialog confirms. The ids and the version are frozen at the click that opened it. */
export type ConfirmTarget = {
  kind: "finishPapers" | "beforeFlight" | "arrived" | "markDone";
  stepId: string;
  /** The latest record the page showed (step_confirmed; the newest record of any kind on a staff-added step); null when none. */
  expectedLatestId: string | null;
  /** markDone: the staff-added step's title. */
  itemTitle?: string;
};

/** 36.4: Finish papers, Confirm before flight / arrival, Mark done for the student. Mount per open. */
export function ConfirmForStudentDialog({
  studentId,
  studentName,
  target: liveTarget,
  onClose,
}: {
  studentId: number;
  studentName: string;
  target: ConfirmTarget;
  onClose: () => void;
}) {
  // Frozen at the click that opened the dialog: a refetch must not move expectedLatestId (the server then says STALE).
  const [target] = useState(liveTarget);
  const { dictionary } = useLocale();
  const t = dictionary.confirmForStudent;
  const { submit, isPending, error } = useConfirmForStudentWrite(
    (requestId) => {
      const { stepId, expectedLatestId } = target;
      return target.kind === "markDone"
        ? markItemDoneForStudent({ studentId, stepId, requestId, expectedLatestId })
        : confirmForStudent({ studentId, stepId, requestId, expectedLatestId });
    },
    t.toasts.done,
    onClose,
  );
  const body = t.body[target.kind].replace("{item}", () => target.itemTitle ?? "");
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t.title.replace("{action}", () => t.actions[target.kind]).replace("{name}", () => studentName)}
      description={`${body} ${t.notice}`}
      confirmLabel={t.confirmButton}
      pendingLabel={t.saving}
      cancelLabel={t.cancel}
      tone="default"
      isPending={isPending}
      onConfirm={() => void submit()}
    >
      {target.kind === "arrived" && (
        <Alert className="mt-4 p-3">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <AlertDescription>{t.arrivedWarning}</AlertDescription>
        </Alert>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
