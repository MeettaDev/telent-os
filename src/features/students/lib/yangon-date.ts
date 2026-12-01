/** A date (and optionally the time) in Yangon time, in the staff member's language. */
export function yangonDate(iso: string, locale: string, withTime = false) {
  return new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Yangon",
  }).format(new Date(iso));
}
