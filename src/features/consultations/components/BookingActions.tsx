"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  completeBooking,
  markDelayed,
  markNoShow,
  setMeetingLink,
} from "@/app/(workspace)/consultations/actions";
import { NotifyStudentCheckbox } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import { MeetingLinkForm } from "@/features/consultations/components/MeetingLinkForm";
import { useStaffAction } from "@/features/consultations/hooks/useStaffAction";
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
  const { dictionary } = useLocale();
  const t = dictionary.consultations;
  const errors: Record<BookingActionError | "INVALID_LINK" | "failed", string> = {
    ...t.errors,
    STUDENT_DEACTIVATED: dictionary.errors.studentDeactivated,
  };
  const { run: runAction, pending } = useStaffAction<Step>(errors);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  // Kept apart from `open` so the title doesn't flip while the dialog fades out.
  const [kind, setKind] = useState<Kind>("complete");
  const [notify, setNotify] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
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

  /** Save and clear show their error under the field, so they don't toast. */
  const run = (
    step: Step,
    call: () => Promise<BookingActionResult>,
    done: string,
  ) =>
    runAction(step, call, done, { quiet: step === "save" || step === "clear" });
  const bookingId = booking.id;
  const hint = started ? undefined : `${bookingId}-hint`;
  const disabled = pending !== null;
  const practice = booking.purpose === "interview_practice";
  // A consultation may complete before its start time; a practice and No-show wait for it.
  const completeLocked = !started && practice;
  // Practice calls never notify the student: they keep their own copy and no tickbox.
  const copy = practice
    ? {
        action: kind === "complete" ? t.complete.action : t.noShow.action,
        title: kind === "complete" ? t.purpose.completeTitle : t.noShow.title.replace("{name}", booking.studentName),
        description: kind === "complete" ? t.purpose.completeDescription : t.noShow.description,
      }
    : {
        action: kind === "complete" ? notifyCopy.actions.complete : notifyCopy.actions.noShow,
        title: notifyCopy.title(kind === "complete" ? "completed" : "noShow"),
        description: notifyCopy.description(kind === "complete" ? "completed" : "noShow"),
      };
  function ask(next: Kind, event: React.MouseEvent<HTMLElement>) {
    if (next === "complete" ? completeLocked : !started) return;
    opener.current = event.currentTarget;
    setKind(next);
    setNotify(false);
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
          aria-disabled={completeLocked}
          aria-describedby={completeLocked ? hint : undefined}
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
          {practice ? t.notStartedHint : t.noShowNotStartedHint}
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
        title={copy.title}
        description={copy.description}
        confirmLabel={copy.action}
        cancelLabel={t.cancel}
        tone={kind === "complete" ? "default" : "destructive"}
        isPending={pending === "complete" || pending === "noShow"}
        onConfirm={async () => {
          const isComplete = kind === "complete";
          const card = root.current?.closest<HTMLElement>("article");
          const error = await run(
            kind,
            () =>
              isComplete
                ? completeBooking({ bookingId, notifyStudent: !practice && notify })
                : markNoShow({ bookingId, notifyStudent: !practice && notify }),
            isComplete ? t.completeDone : t.noShowDone,
          );
          setOpen(false);
          // A closed card drops these actions, so move focus to the card itself once the dialog is gone.
          // On failure the opener is back if the card is still open; otherwise (closed by the refetch) the card.
          setTimeout(() => {
            if (error === null || !opener.current?.isConnected) card?.focus();
            else opener.current.focus();
          }, 50);
        }}
      >
        {!practice && (
          <NotifyStudentCheckbox
            checked={notify}
            disabled={pending !== null}
            helper={notifyCopy.notifyHelper}
            label={notifyCopy.notifyLabel}
            onCheckedChange={setNotify}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
