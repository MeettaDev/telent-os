import type { JourneyStage } from "@/features/students/types/list";

type Locale = "en" | "my";
const zone = "Asia/Yangon";
const tag = (locale: Locale) => (locale === "my" ? "my-MM" : "en-GB");

/** The database calls the last stage "study"; the dictionary says "career". */
export const stageKey = (stage: JourneyStage) =>
  stage === "study" ? "career" : stage;

/** An instant as a Yangon day, e.g. "1 Dec 2026". */
export const yangonDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: zone,
  }).format(new Date(iso));

/** An instant as a Yangon time, the same digits everywhere in one locale. */
export const yangonTime = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  }).format(new Date(iso));

/** A stored contact channel code as its label; an unknown code is shown as is. */
export const channelLabel = (
  labels: Record<string, string>,
  code: string | null | undefined,
) => (code && Object.hasOwn(labels, code) ? labels[code] : code);

/** An instant as a Yangon weekday and day, e.g. "Wed 2 Dec"; same format as the consultation steps. */
export const yangonDay = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: zone,
  }).format(new Date(iso));

/** A Yangon calendar date ("YYYY-MM-DD") as `yangonDay`. */
export const yangonDateDay = (date: string, locale: Locale) =>
  yangonDay(date + "T12:00:00+06:30", locale);
