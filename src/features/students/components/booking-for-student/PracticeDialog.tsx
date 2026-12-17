"use client";
import { useId, useState } from "react";
import { bookPracticeForStudent, movePracticeForStudent } from "@/app/(workspace)/students/booking-actions";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Button } from "@/components/ui/button";
import { SegmentedToggle, SlotDays, SlotTimes } from "@/features/inbox/components/SlotPicker";
import { longDayText } from "@/features/inbox/lib/ask-file";
import { useBookingSlots } from "@/features/inbox/queries";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";
import { isSameSlot, pickSlot } from "./slot-pick";
import { useBookingForStudentWrite, type ExistingBooking } from "./useBookingForStudentWrite";

type Mode = "online" | "office";

/** What the dialog opens on, frozen at the click: a new practice, or the open practice to move. */
export type PracticeTarget = { kind: "book" } | { kind: "move"; bookingId: string; startsAt: string; mode: Mode };

/**
 * 36.5: Book practice / Move practice for the student, from the same open slots as Book a call.
 * Mount per open. A BOOKING_EXISTS on a practice switches this same dialog to Move (never a second modal).
 */
export function PracticeDialog({
  studentId,
  studentName,
  target: opened,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  target: PracticeTarget;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const [target, setTarget] = useState(opened);
  return (
    <PracticeForm
      // A new key resets the picker and the frozen move target when the dialog switches to Move.
      key={target.kind === "move" ? target.bookingId : "book"}
      studentId={studentId}
      studentName={studentName}
      target={target}
      onClose={onClose}
      returnFocus={returnFocus}
      onMove={(booking) => setTarget({ kind: "move", bookingId: booking.id, startsAt: booking.startsAt, mode: booking.mode })}
    />
  );
}

function PracticeForm({
  studentId,
  studentName,
  target,
  onClose,
  returnFocus,
  onMove,
}: {
  studentId: number;
  studentName: string;
  target: PracticeTarget;
  onClose: () => void;
  returnFocus: () => void;
  onMove: (booking: ExistingBooking) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.bookingForStudent;
  const p = t.practice;
  const id = useId();
  const moving = target.kind === "move" ? target : null;
  const [mode, setMode] = useState<Mode>(moving?.mode ?? "online");
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  // Slots do not depend on the mode, so one read serves both.
  const slots = useBookingSlots(studentId, "online", true);
  const [existing, setExisting] = useState<ExistingBooking | null>(null);
  const pick = pickSlot(slots.data?.days ?? [], day, time);
  const when = pick.activeDay && pick.activeTime ? `${longDayText(pick.activeDay.date)} · ${pick.activeTime}` : "";
  const modeName = mode === "online" ? p.online : p.office;
  const same = moving ? isSameSlot(moving, { date: pick.activeDay?.date ?? null, time: pick.activeTime, mode }) : false;

  const { submit, isPending, error } = useBookingForStudentWrite(
    () => {
      if (!pick.activeDay || !pick.activeTime) throw new Error("no slot");
      const slot = { studentId, mode, date: pick.activeDay.date, time: pick.activeTime };
      return moving
        ? movePracticeForStudent({ ...slot, bookingId: moving.bookingId, expectedStartsAt: moving.startsAt })
        : bookPracticeForStudent(slot);
    },
    moving ? p.toasts.moved : p.toasts.booked,
    onClose,
  );

  // The student's own open booking, from the read or from a BOOKING_EXISTS: a practice can be moved, a call is moved with Reschedule.
  const open = existing ?? (moving ? null : (slots.data?.openBooking ?? null));
  const canSave =
    !isPending && !!pick.activeDay && !!pick.activeTime && !same && !open && !!slots.data?.hasJourney && !slots.data.studentDeactivated;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    const failure = await submit();
    if (!failure) return;
    if (failure.code === "BOOKING_EXISTS" && failure.openBooking) setExisting(failure.openBooking);
    if (failure.code === "SLOT_TAKEN" || failure.code === "SLOT_UNAVAILABLE") {
      setTime(null);
      void slots.refetch();
    }
  }

  const formId = id + "form";
  const first = studentName.split(" ")[0] || studentName;
  return (
    <StudentDialogFrame
      title={(moving ? p.moveTitle : p.bookTitle).replace("{name}", () => studentName)}
      description={
        moving
          ? p.moveDescription
              .replace("{day}", yangonDay(moving.startsAt))
              .replace("{time}", yangonTime(moving.startsAt))
              .replace("{mode}", moving.mode === "online" ? p.online : p.office)
          : p.bookDescription
      }
      busy={isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button type="submit" form={formId} className="h-11 px-5 sm:px-10" disabled={!canSave}>
              {isPending ? p.saving : moving ? t.buttons.movePractice : t.buttons.bookPractice}
            </Button>
            <Button type="button" variant="outline" className="h-11 border-primary/80 px-5 sm:px-10" disabled={isPending} onClick={onClose}>
              {p.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form id={formId} noValidate className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8" onSubmit={save}>
        <fieldset disabled={isPending} aria-busy={isPending} className="min-w-0 space-y-5">
          <section aria-labelledby={id + "how"} className="space-y-2">
            <h3 id={id + "how"} className="text-sm font-semibold">
              {p.how}
            </h3>
            <SegmentedToggle
              groupLabel={p.how}
              value={mode}
              onChange={(next: Mode) => setMode(next)}
              options={[
                { value: "online", label: p.online },
                { value: "office", label: p.office },
              ]}
            />
          </section>
          {slots.isPending ? (
            <div aria-busy="true" className="space-y-3">
              <LoadingStatus />
              <SkeletonBlock className="h-16 rounded-2xl" />
              <SkeletonBlock className="h-24 rounded-2xl" />
            </div>
          ) : slots.isError ? (
            <div role="alert" className="space-y-2 rounded-2xl bg-destructive-tint p-4 text-destructive-foreground">
              <p className="text-sm font-medium">{p.loadError}</p>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => void slots.refetch()}>
                {p.retry}
              </Button>
            </div>
          ) : slots.data.studentDeactivated ? (
            <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
              {p.deactivated}
            </p>
          ) : !slots.data.hasJourney ? (
            <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
              {p.noJourney}
            </p>
          ) : open ? (
            <div role="status" className="space-y-2 rounded-2xl bg-muted p-4">
              <p className="text-sm font-medium">
                {(open.purpose === "interview_practice" ? p.existingPractice : p.existingConsultation)
                  .replace("{name}", () => first)
                  .replace("{day}", yangonDay(open.startsAt))
                  .replace("{time}", yangonTime(open.startsAt))}
              </p>
              {open.purpose === "interview_practice" && (
                <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => onMove(open)}>
                  {p.moveInstead}
                </Button>
              )}
            </div>
          ) : pick.anyOpen ? (
            <>
              <section aria-labelledby={id + "day"} className="space-y-2">
                <h3 id={id + "day"} className="text-sm font-semibold">
                  {p.day}
                </h3>
                {pick.days.some((d) => !d.times.some((x) => x.open)) && <p className="text-xs text-muted-foreground">{p.noTimesLeft}</p>}
                <SlotDays
                  groupLabel={p.day}
                  value={pick.activeDay?.date ?? null}
                  onChange={(value) => {
                    setDay(value);
                    setTime(null);
                  }}
                  days={pick.days.map((d) => ({
                    value: d.date,
                    weekday: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d.date}T00:00:00Z`)),
                    day: String(Number(d.date.slice(8))),
                    disabled: !d.times.some((x) => x.open),
                  }))}
                />
              </section>
              <section aria-labelledby={id + "time"} className="space-y-2">
                <h3 id={id + "time"} className="text-sm font-semibold">
                  {pick.activeDay ? p.time.replace("{date}", () => longDayText(pick.activeDay!.date)) : p.timeGroup}
                </h3>
                <SlotTimes
                  groupLabel={p.timeGroup}
                  value={pick.activeTime}
                  onChange={setTime}
                  times={pick.times.map((x) => ({ value: x.time, label: x.time }))}
                />
              </section>
              {same && <p className="text-sm text-muted-foreground">{p.sameSlot}</p>}
              {when && !same && (
                <div className="rounded-2xl bg-muted px-4 py-3">
                  <p className="text-base font-semibold wrap-anywhere">{when}</p>
                  <p className="text-sm text-muted-foreground">{p.summary.replace("{mode}", modeName)}</p>
                </div>
              )}
            </>
          ) : (
            <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
              {p.noDays}
            </p>
          )}
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
