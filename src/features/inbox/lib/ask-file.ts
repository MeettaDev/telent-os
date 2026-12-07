import { addDays } from "@/features/students/lib/student-workflow";
import type { RequestableFile } from "../queries";

type Locale = "en" | "my";
const tag = (locale: Locale) => (locale === "my" ? "my-MM" : "en-US");

/** Staff-typed or template text in `{ en, mm }`: an empty Myanmar shows the English. */
export const pickText = (text: { en: string; mm?: string }, locale: Locale) => (locale === "my" && text.mm ? text.mm : text.en);

/** "Oct 5" for a YYYY-MM-DD date (a calendar day, no zone shift). */
export const dayText = (date: string, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** "Mon, Oct 5" for a YYYY-MM-DD date. */
export const longDayText = (date: string, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** "Oct 5" for an instant, read in Yangon. */
export const yangonDayText = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { month: "short", day: "numeric", timeZone: "Asia/Yangon" }).format(new Date(iso));

export const dueChoices = [3, 5, 7] as const;
/** Tomorrow up to 60 days ahead (user's rule); `today` is the Yangon date. */
export const dueRange = (today: string) => ({ min: addDays(today, 1), max: addDays(today, 60) });

/** Papers staff can ask for. */
export const isRequestable = (file: RequestableFile) => file.reason === null;
export const fileKey = (file: RequestableFile) => `${file.taskStepId}:${file.paperCode}`;

const rank = (file: RequestableFile) => (file.reason !== null ? 2 : file.state === "needs_fix" ? 0 : 1);
/** Needs a fix first, then To send, then the disabled ones; the server's order otherwise. */
export const byState = (files: RequestableFile[]) => [...files].sort((a, b) => rank(a) - rank(b));

/** Search over paper and task names (both languages), case-insensitive. */
export function matchesQuery(file: RequestableFile, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [file.title, file.taskTitle].some((t) => `${t.en} ${t.mm}`.toLowerCase().includes(q));
}

/** Groups by stage, keeping the first-seen order of the stages. */
export function groupByStage(files: RequestableFile[]) {
  const groups = new Map<string, RequestableFile[]>();
  for (const file of files) groups.set(file.stage, [...(groups.get(file.stage) ?? []), file]);
  return [...groups];
}
