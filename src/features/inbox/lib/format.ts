const zone = "Asia/Yangon";
/** Dates and times read in English in both languages (user's call, 2026-12-11). */
const tag = "en-US";

/** "08:40" in Yangon time. */
export const timeLabel = (at: Date) =>
  new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).format(at);

/** "Oct 1" in Yangon time. */
export const dayLabel = (at: Date) =>
  new Intl.DateTimeFormat(tag, { month: "short", day: "numeric", timeZone: zone }).format(at);

const dayKey = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: zone });

/** Thread row time: today the time, yesterday the word, older the date; "" without a message. */
export function rowTime(iso: string | undefined, locale: "en" | "my", yesterday: string, now = new Date()): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  if (dayKey(at) === dayKey(now)) return timeLabel(at);
  if (dayKey(at) === dayKey(new Date(now.getTime() - 86_400_000))) return yesterday;
  return dayLabel(at);
}

/** "Wed, Aug 12 · 09:30" in Yangon time. */
export const whenLabel = (iso: string) =>
  `${new Intl.DateTimeFormat(tag, { weekday: "short", month: "short", day: "numeric", timeZone: zone }).format(new Date(iso))} · ${timeLabel(new Date(iso))}`;
