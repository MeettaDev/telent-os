/** A date (and optionally the time) in Yangon time, in English. */
export function yangonDate(iso: string, locale: string, withTime = false) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Yangon",
  }).format(new Date(iso));
}
