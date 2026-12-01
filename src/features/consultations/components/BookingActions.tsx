"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  completeBooking,
  markDelayed,
  markNoShow,
  setMeetingLink,
} from "@/app/(workspace)/consultations/actions";
import { MeetingLinkForm } from "@/features/consultations/components/MeetingLinkForm";
import { consultationKeys } from "@/features/consultations/queries";
import type {
  BookingActionError,
  BookingActionResult,
  ConsultationBooking,
} from "@/features/consultations/types";
import { useLocale } from "@/providers/locale-provider";

type Step = "complete" | "noShow" | "delayed" | "save" | "clear";
type Kind = "complete" | "noShow";

// Disabled-looking but still focusable, so the hint stays reachable.
const lockedClass = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/** Staff actions of one open (scheduled or delayed) booking; the server re-checks every rule. */
export function BookingActions({
  booking,
  startsAt,
}: {
  booking: ConsultationBooking;
  startsAt: string;
}) {
  const t = useLocale().dictionary.consultations;
  const errors: Record<BookingActionError | "INVALID_LINK" | "failed", string> =
    t.errors;
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [pending, setPending] = useState<Step | null>(null);
  const [open, setOpen] = useState(false);
  // Kept apart from `open` so the title doesn't flip while the dialog fades out.
  const [kind, setKind] = useState<Kind>("complete");
  const [started, setStarted] = useState(
    () => Date.parse(startsAt) <= Date.now(),
  );
  // Unlock Complete and No-show the moment the call starts, without a reload.
  useEffect(() => {
    const wait = Date.parse(startsAt) - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(
      () => setStarted(true),
      Math.min(wait, 2 ** 31 - 1),
    );
    return () => clearTimeout(timer);
  }, [startsAt]);

  /** Runs one action; resolves to an error message, or null on success. Always refreshes the data. */
  async function run(
    step: Step,
    call: () => Promise<BookingActionResult>,
    done: string,
  ): Promise<string | null> {
    if (busy.current) return errors.failed;
    busy.current = true;
    setPending(step);
    let message: string | null = null;
    try {
      const result = await call();
      if (result.ok) toast.success(done);
      else message = errors[result.code] ?? errors.failed;
    } catch {
      message = errors.failed;
    }
    if (message && step !== "save" && step !== "clear") toast.error(message);
    busy.current = false;
    setPending(null);
    // A failure can mean the booking changed under us, so refresh after every result.
    await queryClient.invalidateQueries({ queryKey: consultationKeys.all });
    return message;
  }

  const bookingId = booking.id;
  const hint = started ? undefined : `${bookingId}-hint`;
  const disabled = pending !== null;
  const copy = kind === "complete" ? t.complete : t.noShow;
  function ask(next: Kind, event: React.MouseEvent<HTMLElement>) {
    if (!started) return;
    opener.current = event.currentTarget;
    setKind(next);
    setOpen(true);
  }

  return (
    <div ref={root} className="space-y-3 pt-1">
      <div className="flex flex-wrap gap-2">
        {booking.status === "scheduled" && (
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              run("delayed", () => markDelayed({ bookingId }), t.delayedDone)
            }
          >
            {pending === "delayed" && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {t.delayed}
          </Button>
        )}
        <Button
          size="sm"
          className={lockedClass}
          disabled={disabled}
          aria-disabled={!started}
          aria-describedby={hint}
          onClick={(event) => ask("complete", event)}
        >
          {t.complete.action}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className={lockedClass}
          disabled={disabled}
          aria-disabled={!started}
          aria-describedby={hint}
          onClick={(event) => ask("noShow", event)}
        >
          {t.noShow.action}
        </Button>
      </div>
      {!started && (
        <p id={hint} className="text-sm text-muted-foreground">
          {t.notStartedHint}
        </p>
      )}
      {booking.mode === "online" && (
        <MeetingLinkForm
          id={bookingId}
          saved={booking.meetingLink}
          pending={pending === "save" || pending === "clear" ? pending : null}
          onSave={(link) =>
            run(
              link === null ? "clear" : "save",
              () => setMeetingLink({ bookingId, link }),
              link === null ? t.linkCleared : t.linkSaved,
            )
          }
        />
      )}
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          // Cancel or Escape: the dialog has no Trigger, so return focus to the opening button.
          if (!next) setTimeout(() => opener.current?.focus(), 50);
        }}
        title={copy.title.replace("{name}", booking.studentName)}
        description={copy.description}
        confirmLabel={copy.action}
        cancelLabel={t.cancel}
        isPending={pending === "complete" || pending === "noShow"}
        onConfirm={async () => {
          const isComplete = kind === "complete";
          const card = root.current?.closest<HTMLElement>("article");
          const error = await run(
            kind,
            () =>
              isComplete
                ? completeBooking({ bookingId })
                : markNoShow({ bookingId }),
            isComplete ? t.completeDone : t.noShowDone,
          );
          setOpen(false);
          // A closed card drops these actions, so move focus to the card itself once the dialog is gone.
          if (error === null) setTimeout(() => card?.focus(), 50);
        }}
      />
    </div>
  );
}
