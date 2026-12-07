"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useLocale } from "@/providers/locale-provider";
import { longDayText } from "../lib/ask-file";
import { whenLabel } from "../lib/format";
import { useBookCall, useBookingSlots } from "../queries";
import { ActionDrawer, DrawerBody, DrawerFooter, DrawerLabel } from "./ActionDrawer";
import { SegmentedToggle, SlotDays, SlotTimes } from "./SlotPicker";

type Mode = "online" | "office";
type Props = { open: boolean; onOpenChange: (open: boolean) => void; studentId: number; studentName: string };

/** Book a call (SCREEN-011): books a real 45-minute consultation from the same open slots the student sees. */
export function BookCallDrawer({ open, onOpenChange, studentId, studentName }: Props) {
  const t = useLocale().dictionary.inboxWorkspace.action.call;
  return (
    <ActionDrawer open={open} onOpenChange={onOpenChange} title={t.title} description={studentName}>
      <BookForm studentId={studentId} firstName={studentName.split(" ")[0] || studentName} onBooked={() => onOpenChange(false)} />
    </ActionDrawer>
  );
}

function BookForm({ studentId, firstName, onBooked }: { studentId: number; firstName: string; onBooked: () => void }) {
  const { dictionary, locale } = useLocale();
  const a = dictionary.inboxWorkspace.action;
  const t = a.call;
  const [mode, setMode] = useState<Mode>("online");
  const slots = useBookingSlots(studentId, mode, true);
  const book = useBookCall();
  // One id per drawer open, reused on retry.
  const [requestId] = useState(() => crypto.randomUUID());
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [error, setError] = useState("");

  const data = slots.data;
  const open = (d: { times: { open: boolean }[] }) => d.times.some((x) => x.open);
  const days = (data?.days ?? []).slice(0, 5);
  const activeDay = days.find((d) => d.date === day && open(d)) ?? days.find(open);
  const times = (activeDay?.times ?? []).filter((x) => x.open);
  const activeTime = times.some((x) => x.time === time) ? time : null;
  const when = activeDay && activeTime ? `${longDayText(activeDay.date, locale)} · ${activeTime}` : "";
  const canSend = Boolean(activeDay && activeTime && data?.hasJourney && !data.openBooking && !data.consultationCompleted && !data.studentDeactivated) && !book.isPending;

  function changeMode(next: Mode) {
    setMode(next);
    setDay(null);
    setTime(null);
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend || !activeDay || !activeTime) return;
    setError("");
    try {
      const result = await book.mutateAsync({ studentId, mode, date: activeDay.date, time: activeTime, requestId });
      if (result.ok) {
        toast.success(t.booked.replace("{name}", firstName).replace("{when}", when));
        return onBooked();
      }
      setTime(null);
      if (result.code === "SLOT_TAKEN") setError(t.slotTaken);
      else if (result.code === "SLOT_UNAVAILABLE") setError(t.unavailable);
      else if (result.code === "INVALID") setError(t.invalid);
      else if (result.code === "CONSULTATION_COMPLETED") setError(t.completed);
      else if (result.code === "STUDENT_DEACTIVATED") setError(t.deactivated);
      else if (result.code === "FORBIDDEN") setError(t.failed);
      else setError("");
      // Taken, unavailable, existing or no journey: the open times and booking changed.
      if (result.code !== "INVALID") void slots.refetch();
    } catch {
      setError(t.failed);
    }
  }

  const modeName = mode === "online" ? t.modeOnline : t.modeOffice;
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <DrawerBody>
        <section aria-labelledby="book-how">
          <DrawerLabel id="book-how">{t.how}</DrawerLabel>
          <SegmentedToggle
            groupLabel={t.how}
            value={mode}
            onChange={changeMode}
            options={[{ value: "online", label: t.online }, { value: "office", label: t.office }]}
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
            <p className="text-sm font-medium">{t.loadError}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void slots.refetch()}>{a.retry}</Button>
          </div>
        ) : slots.data.studentDeactivated ? (
          <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">{t.deactivated}</p>
        ) : !slots.data.hasJourney ? (
          <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">{t.noJourney}</p>
        ) : slots.data.openBooking ? (
          <div role="status" className="space-y-2 rounded-2xl bg-muted p-4">
            <p className="text-sm font-medium">
              {(slots.data.openBooking.purpose === "interview_practice" ? t.existingPractice : t.existing).replace("{name}", firstName).replace("{when}", whenLabel(slots.data.openBooking.startsAt, locale))}
            </p>
            <Link href="/consultations" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-hover">
              {t.openConsultations}
            </Link>
          </div>
        ) : slots.data.consultationCompleted ? (
          <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">{t.completed}</p>
        ) : days.some(open) ? (
          <>
            <section aria-labelledby="book-day">
              <DrawerLabel id="book-day">{t.day}</DrawerLabel>
              {days.some((d) => !open(d)) && <p className="mb-2 text-xs text-muted-foreground">{t.noTimesLeft}</p>}
              <SlotDays
                groupLabel={t.day}
                value={activeDay?.date ?? null}
                onChange={(v) => { setDay(v); setTime(null); setError(""); }}
                days={days.map((d) => ({
                  value: d.date,
                  weekday: new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d.date}T00:00:00Z`)),
                  day: String(Number(d.date.slice(8))),
                  disabled: !open(d),
                }))}
              />
            </section>
            <section aria-labelledby="book-time">
              <DrawerLabel id="book-time">{activeDay ? t.time.replace("{date}", longDayText(activeDay.date, locale)) : t.timeGroup}</DrawerLabel>
              <SlotTimes
                groupLabel={t.timeGroup}
                value={activeTime}
                onChange={(v) => { setTime(v); setError(""); }}
                times={times.map((x) => ({ value: x.time, label: x.time }))}
              />
            </section>
            {when && (
              <section aria-labelledby="book-sees">
                <DrawerLabel id="book-sees">{a.file.seesSection}</DrawerLabel>
                <div className="rounded-2xl bg-muted px-4 py-3">
                  <p className="text-base font-semibold wrap-anywhere">{t.seesTitle.replace("{when}", when)}</p>
                  <p className="text-sm text-muted-foreground">{t.seesDetail.replace("{mode}", modeName)}</p>
                </div>
              </section>
            )}
          </>
        ) : (
          <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">{t.noDays}</p>
        )}
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </DrawerBody>
      <DrawerFooter>
        <Button type="submit" className="min-h-11 rounded-full px-6" disabled={!canSend}>
          {book.isPending ? t.sending : t.send}
        </Button>
      </DrawerFooter>
    </form>
  );
}
