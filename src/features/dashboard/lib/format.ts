type Locale = "en" | "my";

const tag = (locale: Locale) => (locale === "my" ? "my-MM" : "en-GB");

/** "2026-12-08 Tue": the server's Yangon day plus its weekday (Myanmar weekday in Myanmar). */
export function headerDate(day: string, locale: Locale) {
  const weekday = new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-US", {
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
  return `${day} ${weekday}`;
}

/** "8 Dec" for a Yangon calendar day (YYYY-MM-DD). */
export function dayLabel(day: string, locale: Locale) {
  return new Intl.DateTimeFormat(tag(locale), {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Yangon",
  }).format(new Date(`${day}T00:00:00+06:30`));
}

/** "14:00" in Yangon time. */
export function timeLabel(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(tag(locale), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Yangon",
  }).format(new Date(iso));
}

/** The Yangon calendar day (YYYY-MM-DD) of an instant. */
export function yangonDay(iso: string) {
  return new Date(new Date(iso).getTime() + 6.5 * 3_600_000)
    .toISOString()
    .slice(0, 10);
}

/** Minutes, hours or days since `iso`, as the template strings' `{n}` values: the largest whole unit. */
export function elapsed(iso: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return { unit: "minutes", n: minutes } as const;
  if (minutes < 48 * 60) return { unit: "hours", n: Math.floor(minutes / 60) } as const;
  return { unit: "days", n: Math.floor(minutes / 1440) } as const;
}
