"use client";

import Link from "next/link";
import { useLocale } from "@/providers/locale-provider";
import { useInboxBooking } from "../queries";
import type { ChatEvent } from "../lib/chat-events";
import { eventText } from "../lib/event-text";
import { timeLabel, whenLabel } from "../lib/format";
import { BookingCard, type BookingCardStatus } from "./BookingCard";
import { EventPill } from "./EventPill";

type Props = {
  event: ChatEvent;
  at: Date;
  /** Current staff name for an actor id; undefined when unknown. */
  nameOf: (id: number) => string | undefined;
};

const titleKey = { scheduled: "bookingTitleBooked", cancelled: "bookingTitleCancelled", completed: "bookingTitleCompleted", no_show: "bookingTitleNoShow" } as const;

/** The booking card of a "Consultation booked" event: always the booking's current state, read-only. */
function ThreadBookingCard({ event }: { event: Extract<ChatEvent, { kind: "consultation_booked" }> }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace;
  const booking = useInboxBooking(event.bookingId);
  const data = booking.data;
  const status: BookingCardStatus = data?.status === "cancelled" || data?.status === "completed" || data?.status === "no_show" ? data.status : "scheduled";
  const mode = data?.mode ?? event.mode;
  const dateLine = `${whenLabel(data?.startsAt ?? event.startsAt, locale)} · ${t[mode === "online" ? "bookingOnline" : "bookingOffice"]}`;
  // No read yet, or it failed: the posted details, dimmed, with no link.
  if (!data)
    return (
      <div className="flex flex-col opacity-60" aria-live="polite">
        <BookingCard title={t.bookingTitleBooked} status="scheduled" statusLabel={t.bookingStatusScheduled} dateLine={dateLine} />
        {booking.isError && <p className="pt-1 text-center text-xs text-muted-foreground">{t.bookingLoadError}</p>}
      </div>
    );
  return (
    <BookingCard
      title={t.bookingTitleBooked}
      status={status}
      statusLabel={status === "scheduled" ? t.bookingStatusScheduled : t[titleKey[status]]}
      dateLine={dateLine}
      link={status === "scheduled" ? <Link href="/consultations">{t.bookingOpen}</Link> : undefined}
    />
  );
}

/** A system event in the conversation: a pill (with the staff name where staff acted), plus the booking card. */
export function ThreadEvent({ event, at, nameOf }: Props) {
  const { dictionary, locale } = useLocale();
  const text = eventText(event, dictionary.inboxWorkspace, locale, nameOf);
  return (
    <div className="flex flex-col gap-2">
      <EventPill text={text} time={timeLabel(at, locale)} />
      {event.kind === "consultation_booked" && <ThreadBookingCard event={event} />}
    </div>
  );
}
