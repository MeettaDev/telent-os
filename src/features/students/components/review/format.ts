import { dictionaries, type Dictionary, type Locale } from "@/common/i18n/dictionaries";
import type { AttemptDocumentId } from "@/features/students/queries";
import type { reviewDocuments } from "@/features/students/review-documents";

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

/** The name key (`review.papers`) of each attempt-scope review page. */
export type DocKey = (typeof reviewDocuments)[AttemptDocumentId]["nameKey"];

/** The `review.papers` name key of any review page. */
export type ReviewNameKey =
  (typeof reviewDocuments)[keyof typeof reviewDocuments]["nameKey"];

/** The review page's document name in a language. */
export function reviewDocName(language: Locale, key: ReviewNameKey) {
  return dictionaries[language].studentWorkspace.review.papers[key];
}

/** Messages of the 09.0 decide codes the shared hooks don't know; null for any other code. */
export function decideErrorText(
  review: Dictionary["studentWorkspace"]["review"],
  code: string,
) {
  switch (code) {
    case "ISSUE_DATE_REQUIRED":
      return review.issueDate.required;
    case "ISSUE_DATE_INVALID":
      return review.issueDate.invalid;
    case "EVIDENCE_TOO_OLD":
      return review.issueDate.tooOld;
    case "NOT_REVIEWABLE":
      return review.decideErrors.NOT_REVIEWABLE;
    case "LATER_STEP_STARTED":
      return review.decideErrors.LATER_STEP_STARTED;
    case "RECORD_LOCKED":
      return review.decideErrors.RECORD_LOCKED;
    default:
      return null;
  }
}
