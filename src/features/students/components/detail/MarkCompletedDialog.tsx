"use client";

import { useState } from "react";
import { completeBooking } from "@/app/(workspace)/consultations/actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { NotifyStudentCheckbox } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import { useStaffAction } from "@/features/consultations/hooks/useStaffAction";
import { useLocale } from "@/providers/locale-provider";

/**
 * Mark as completed on the student's open call, as Complete on the Consultations page: the booking
 * becomes completed and the student data refetches, so step 3 (Record the outcome) is current.
 * A stale page shows the server's error toast, then the real state.
 */
export function MarkCompletedDialog({
  bookingId,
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
  const [notify, setNotify] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const close = () => {
    onClose();
    setNotify(false);
    // The button is gone once the call is completed; returnFocus picks what is left.
    setTimeout(returnFocus, 50);
  };
  return (
    <ConfirmDialog
      open={bookingId !== null}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={notifyCopy.title("completed")}
      description={notifyCopy.description("completed")}
      confirmLabel={notifyCopy.actions.complete}
      cancelLabel={t.cancel}
      tone="default"
      isPending={pending !== null || locked}
      onConfirm={async () => {
        if (locked || !bookingId) return;
        setLocked(true);
        try {
          await run("complete", () => completeBooking({ bookingId, notifyStudent: notify }), t.completeDone);
        } finally {
          setLocked(false);
        }
        close();
      }}
    >
      <NotifyStudentCheckbox
        checked={notify}
        disabled={pending !== null || locked}
        helper={notifyCopy.notifyHelper}
        label={notifyCopy.notifyLabel}
        onCheckedChange={setNotify}
      />
    </ConfirmDialog>
  );
}
