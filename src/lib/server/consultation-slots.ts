// Mirror of meetta-v3 shared/consultation/slots.ts: keep identical (same test vectors in consultation-slots.test.ts).
// Consultation slot rules shared by the app and the server (feature doc 03, Decisions 3-4).
// Asia/Yangon is a fixed UTC+06:30 with no daylight saving, so a constant offset is exact.

export const consultationTimezone = 'Asia/Yangon';
export const consultationMinutes = 45;
export const consultationDayCount = 5;
export const bookingLeadMs = 2 * 60 * 60 * 1000;
export const cancelCutoffMs = 2 * 60 * 60 * 1000;

const yangonOffsetMs = 6.5 * 60 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

/** Hourly starts 09:00-20:00 (12 a day). */
export const consultationTimes: readonly string[] = Array.from(
  { length: 12 },
  (_, index) => `${String(9 + index).padStart(2, '0')}:00`,
);

/** The Yangon calendar date (YYYY-MM-DD) of an instant. */
export function yangonDate(at: Date | number) {
  return new Date(new Date(at).getTime() + yangonOffsetMs)
    .toISOString()
    .slice(0, 10);
}

/** Today and the next 4 days in Yangon. */
export function consultationDates(now: Date | number = Date.now()) {
  const start = new Date(now).getTime();
  return Array.from({ length: consultationDayCount }, (_, index) =>
    yangonDate(start + index * dayMs),
  );
}

export function toStartsAt(date: string, time: string) {
  return new Date(`${date}T${time}:00+06:30`);
}

export function fromStartsAt(startsAt: Date | string) {
  const local = new Date(
    new Date(startsAt).getTime() + yangonOffsetMs,
  ).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

/** On the grid, inside the 5-day window, and at least 2 hours ahead. Ignores bookings and blocks. */
export function isSlotInWindow(
  date: string,
  time: string,
  now: Date | number = Date.now(),
) {
  if (!consultationTimes.includes(time)) return false;
  if (!consultationDates(now).includes(date)) return false;
  return (
    toStartsAt(date, time).getTime() >= new Date(now).getTime() + bookingLeadMs
  );
}

export function canCancelBooking(
  startsAt: Date | string,
  now: Date | number = Date.now(),
) {
  return (
    new Date(startsAt).getTime() > new Date(now).getTime() + cancelCutoffMs
  );
}
