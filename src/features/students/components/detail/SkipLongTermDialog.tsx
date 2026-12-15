"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { skipLongTermTask, undoLongTermSkip } from "@/app/(workspace)/students/long-term-actions";

import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

/** 28.1: confirm Skip for now / Undo skip. Mount per open so each click has its own requestId, reused on retry. */
export function SkipLongTermDialog({
  action,
  studentId,
  studentName,
  taskId,
  taskTitle,
  expectedEventId,
  onClose,
}: {
  action: "skip" | "undo";
  studentId: number;
  studentName: string;
  taskId: string;
  taskTitle: string;
  /** The newest skip event the screen showed (task.skip.lastEventId). */
  expectedEventId: string | null;
  onClose: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.detailLayout.stage.skip;
  const [requestId] = useState(() => crypto.randomUUID());
  const [failed, setFailed] = useState(false);
  const queryClient = useQueryClient();
  // Defined here by the lead's call (not in queries.ts). Any result refetches: a conflict shows the real state, and a stage move changes the lists.
  const mutation = useMutation({
    mutationFn: (input: { taskId: string; expectedEventId: string | null; requestId: string }) =>
      (action === "skip" ? skipLongTermTask : undoLongTermSkip)({ studentId, ...input }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: studentKeys.all, refetchType: "all" }),
  });
  const fill = (text: string) =>
    text.replace("{name}", () => studentName).replace("{task}", () => taskTitle);
  const skipping = action === "skip";

  async function confirm() {
    if (mutation.isPending) return;
    setFailed(false);
    let result;
    try {
      result = await mutation.mutateAsync({ taskId, expectedEventId, requestId });
    } catch {
      setFailed(true);
      return;
    }
    if (result.ok) {
      toast.success(skipping ? t.skipDone : t.undoDone);
    } else if (["STALE", "ALREADY_SKIPPED", "NOT_SKIPPED", "COMPLETED", "NOT_FOUND"].includes(result.error)) {
      toast.error(t.errors.conflict);
    } else if (result.error === "READ_ONLY") {
      toast.error(t.errors.readOnly);
    } else {
      toast.error(t.errors.failed);
    }
    onClose();
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={fill(skipping ? t.skipTitle : t.undoTitle)}
      description={fill(skipping ? t.skipBody : t.undoBody)}
      confirmLabel={skipping ? t.skipConfirm : t.undoConfirm}
      pendingLabel={t.saving}
      cancelLabel={t.cancel}
      tone="default"
      isPending={mutation.isPending}
      onConfirm={() => void confirm()}
    >
      {failed && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t.errors.failed}
        </p>
      )}
    </ConfirmDialog>
  );
}
