import type { Locale } from "@/common/i18n/dictionaries";

/** A stored time as Myanmar (Asia/Yangon) date and clock time, in the staff's language. */
export function reviewTime(iso: string, locale: Locale) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
    timeZone: "Asia/Yangon",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function fileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? (bytes / 1024 / 1024).toFixed(1) + " MB"
    : Math.max(1, Math.round(bytes / 1024)) + " KB";
}

/** A stored time as its Myanmar (Asia/Yangon) date only. */
export function reviewDate(iso: string, locale: Locale) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
    timeZone: "Asia/Yangon",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

/** The dictionary key (`review.papers`) of each attempt-scope review page. */
export type DocKey = "passport" | "photo" | "application";
