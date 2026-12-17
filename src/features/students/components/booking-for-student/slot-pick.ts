// Row logic of the Book / Move practice picker (36.5), pure so node --test covers it.
type SlotDay = { date: string; times: { time: string; open: boolean }[] };

const hasOpen = (day: SlotDay) => day.times.some((t) => t.open);

/**
 * The picker's view of the open-slot read: the first five days, the active day (the chosen one while it
 * still has an open time, else the first that does), its open times, and the chosen time while it is still open.
 */
export function pickSlot(days: SlotDay[], day: string | null, time: string | null) {
  const shown = days.slice(0, 5);
  const activeDay = shown.find((d) => d.date === day && hasOpen(d)) ?? shown.find(hasOpen) ?? null;
  const times = (activeDay?.times ?? []).filter((t) => t.open);
  const activeTime = times.some((t) => t.time === time) ? time : null;
  return { days: shown, activeDay, times, activeTime, anyOpen: shown.some(hasOpen) };
}

/** Yangon date and wall time ("YYYY-MM-DD", "HH:mm") of an instant: UTC+6:30, no daylight saving. */
export function yangonSlot(iso: string) {
  const text = new Date(Date.parse(iso) + 6.5 * 3_600_000).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}

/** A move to the very same start and mode changes nothing (the server says INVALID). */
export function isSameSlot(current: { startsAt: string; mode: string }, next: { date: string | null; time: string | null; mode: string }) {
  if (!next.date || !next.time) return false;
  const slot = yangonSlot(current.startsAt);
  return slot.date === next.date && slot.time === next.time && current.mode === next.mode;
}
