"use client";
import { useState } from "react";
import { cancelBookingForStudent } from "@/app/(workspace)/students/booking-actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";
import { useBookingForStudentWrite } from "./useBookingForStudentWrite";

/** What the dialog cancels: the booking the page showed at the click. */
export type CancelTarget = {
  bookingId: string;
  /** The start the page showed; the server refuses (BOOKING_CHANGED) when it moved since. */
  startsAt: string;
  mode: string;
  purpose: "consultation" | "interview_practice";
};

/** 36.5: Cancel booking for the student, any time. Mount per open; the ids are frozen at the click. */
export function CancelBookingDialog({
  studentId,
  studentName,
  target: liveTarget,
  onClose,
}: {
  studentId: number;
  studentName: string;
  target: CancelTarget;
  onClose: () => void;
}) {
  const [target] = useState(liveTarget);
  const { dictionary } = useLocale();
  const t = dictionary.bookingForStudent;
  const modes: Record<string, string> = dictionary.detailLayout.steps;
  const { submit, isPending, error } = useBookingForStudentWrite(
    () => cancelBookingForStudent({ studentId, bookingId: target.bookingId, expectedStartsAt: target.startsAt }),
    t.toasts.cancelled,
    onClose,
  );
  const body = (target.purpose === "consultation" ? t.cancel.consultation : t.cancel.practice)
    .replace("{day}", () => yangonDay(target.startsAt))
    .replace("{time}", () => yangonTime(target.startsAt))
    .replace("{mode}", () => modes[target.mode] ?? target.mode);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t.cancel.title.replace("{name}", () => studentName)}
      description={`${body} ${t.cancel.notice}`}
      confirmLabel={t.buttons.cancelBooking}
      pendingLabel={t.cancel.cancelling}
      cancelLabel={t.cancel.keep}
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
