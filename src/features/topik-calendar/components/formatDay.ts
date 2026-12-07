/** A YYYY-MM-DD calendar date as "7 Dec 2026" in the staff's language. */
export function formatDay(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}
