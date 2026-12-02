"use client";

import { useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { completeBooking } from "@/app/(workspace)/consultations/actions";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useStaffAction } from "@/features/consultations/hooks/useStaffAction";
import type { BookingActionError } from "@/features/consultations/types";
import { useLocale } from "@/providers/locale-provider";

/**
 * Mark as completed for the student's open booking, as on the Consultations page (the server
 * re-checks the start time and status). Every outcome refetches student data, so a stale page
 * shows the error toast and then the real state.
 */
export function BannerAction({
  bookingId,
  studentName,
}: {
  bookingId: string;
  studentName: string;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.consultations;
  const errors: Record<BookingActionError | "INVALID_LINK" | "failed", string> =
    t.errors;
  const { run, pending } = useStaffAction<"complete">(errors);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // `locked` spans the whole confirm, refetch included: `pending` clears before the refetch ends.
  const [locked, setLocked] = useState(false);
  const busy = pending !== null || locked;
  return (
    <>
      <Button
        ref={opener}
        type="button"
        size="sm"
        className="text-sm"
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        {busy && (
          <LoaderCircle className="animate-spin motion-reduce:animate-none" />
        )}
        {dictionary.detailBanner.markCompleted}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTimeout(() => opener.current?.focus(), 50);
        }}
        title={t.complete.title.replace("{name}", studentName)}
        description={t.complete.description}
        confirmLabel={t.complete.action}
        cancelLabel={t.cancel}
        isPending={busy}
        onConfirm={async () => {
          if (locked) return;
          setLocked(true);
          try {
            await run(
              "complete",
              () => completeBooking({ bookingId }),
              t.completeDone,
            );
          } finally {
            setLocked(false);
          }
          setOpen(false);
        }}
      />
    </>
  );
}
