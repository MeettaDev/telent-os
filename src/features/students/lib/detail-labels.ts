import type { JourneyStage } from "@/features/students/types/list";

const zone = "Asia/Yangon";
/** Dates and times read in English in both languages (user's call, 2026-12-11). */
const tag = "en-GB";

/** The database calls the last stage "study"; the dictionary says "career". */
export const stageKey = (stage: JourneyStage) =>
  stage === "study" ? "career" : stage;

/** An instant as a Yangon day, e.g. "1 Dec 2026". */
export const yangonDate = (iso: string) =>
  new Intl.DateTimeFormat(tag, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: zone,
  }).format(new Date(iso));

/** An instant as a Yangon time, the same digits everywhere in one locale. */
export const yangonTime = (iso: string) =>
  new Intl.DateTimeFormat(tag, {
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
export const yangonDay = (iso: string) =>
  new Intl.DateTimeFormat(tag, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: zone,
  }).format(new Date(iso));

/** A Yangon calendar date ("YYYY-MM-DD") as `yangonDay`. */
export const yangonDateDay = (date: string) =>
  yangonDay(date + "T12:00:00+06:30");
