"use client";

import { useState } from "react";
import { completeBooking } from "@/app/(workspace)/consultations/actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useStaffAction } from "@/features/consultations/hooks/useStaffAction";
import { useLocale } from "@/providers/locale-provider";

/**
 * Mark as completed on the student's open call, as Complete on the Consultations page: the booking
 * becomes completed and the student data refetches, so step 3 (Record the outcome) is current.
 * A stale page shows the server's error toast, then the real state.
 */
export function MarkCompletedDialog({
  bookingId,
  studentName,
  onClose,
  returnFocus,
}: {
  /** The open booking to complete; null keeps the confirm closed. */
  bookingId: string | null;
  studentName: string;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.consultations;
  const { run, pending } = useStaffAction<"complete">({
    ...t.errors,
    STUDENT_DEACTIVATED: dictionary.errors.studentDeactivated,
  });
  // Spans the refetch too: `pending` clears before it ends.
  const [locked, setLocked] = useState(false);
  const close = () => {
    onClose();
    // The button is gone once the call is completed; returnFocus picks what is left.
    setTimeout(returnFocus, 50);
  };
  return (
    <ConfirmDialog
      open={bookingId !== null}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={t.complete.title.replace("{name}", studentName)}
      description={t.complete.description}
      confirmLabel={dictionary.consultationCard.markCompleted}
      cancelLabel={t.cancel}
      tone="default"
      isPending={pending !== null || locked}
      onConfirm={async () => {
        if (locked || !bookingId) return;
        setLocked(true);
        try {
          await run("complete", () => completeBooking({ bookingId }), t.completeDone);
        } finally {
          setLocked(false);
        }
        close();
      }}
    />
  );
}
