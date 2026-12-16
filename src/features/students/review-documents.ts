// The one registry of review pages (07.2, 08.3, 09.0), client-safe: the URL key of each page, its
// task, review steps in stage order, scope, and its name key in the dictionary's
// `studentWorkspace.review.papers`. The server read and decide import it
// (src/lib/server/evidence-review.ts). Areas 09–11 use it; only 09.0 edits it.
//
// onTaskRow (default true): the page attaches to its task's row on the stage card (pill).
// decide (default true): staff decide attempts here; false is a read-only page (never counted as
// waiting, decide → NOT_REVIEWABLE).

import { isProtectedKey } from "@/shared/steps/protected-keys";

type ReviewDocument = {
  taskKey: string;
  scope: "attempt" | "paper";
  nameKey: string;
  stepKeys: readonly string[];
  onTaskRow?: boolean;
  decide?: boolean;
};

export const reviewDocuments = {
  passport: {
    taskKey: "passport-copy",
    scope: "attempt",
    nameKey: "passport",
    stepKeys: ["passport-copy:upload"],
  },
  "photo-x2": {
    taskKey: "photo-x2",
    scope: "attempt",
    nameKey: "photo",
    stepKeys: ["photo-x2:upload"],
  },
  "application-form": {
    taskKey: "application-form",
    scope: "attempt",
    nameKey: "application",
    stepKeys: ["application-form:upload"],
  },
  "legalized-papers": {
    taskKey: "legalized-papers",
    scope: "paper",
    nameKey: "legalized",
    stepKeys: [
      "legalized-papers:stage-originals",
      "legalized-papers:stage-notary",
      "legalized-papers:stage-mofa",
      "legalized-papers:stage-embassy",
    ],
  },
  topik: {
    taskKey: "topik",
    scope: "attempt",
    nameKey: "topik",
    stepKeys: ["topik:upload"],
  },
  "bank-balance": {
    taskKey: "bank-balance",
    scope: "paper",
    nameKey: "bankBalance",
    stepKeys: ["bank-balance:upload"],
  },
  "self-introduction": {
    taskKey: "university-application",
    scope: "attempt",
    nameKey: "selfIntroduction",
    stepKeys: ["self-introduction"],
    onTaskRow: false,
  },
  "study-plan": {
    taskKey: "university-application",
    scope: "attempt",
    nameKey: "studyPlan",
    stepKeys: ["study-plan"],
    onTaskRow: false,
  },
  "tb-test": {
    taskKey: "visa-application",
    scope: "attempt",
    nameKey: "tbTest",
    stepKeys: ["tb-test"],
  },
  "visa-papers": {
    taskKey: "visa-application",
    scope: "paper",
    nameKey: "visaPapers",
    stepKeys: ["visa-papers"],
  },
  "embassy-receipt": {
    taskKey: "visa-application",
    scope: "attempt",
    nameKey: "embassyReceipt",
    stepKeys: ["embassy-submit"],
    decide: false,
  },
  // 12.1: arrival files complete on send; read-only pages opened from the Arrival card.
  "arrival-ticket": {
    taskKey: "arrival",
    scope: "attempt",
    nameKey: "arrivalTicket",
    stepKeys: ["book-flight"],
    decide: false,
  },
  "arrival-contract": {
    taskKey: "arrival",
    scope: "attempt",
    nameKey: "arrivalContract",
    stepKeys: ["school-check-in"],
    decide: false,
  },
  "arrival-arc": {
    taskKey: "arrival",
    scope: "attempt",
    nameKey: "arrivalArc",
    stepKeys: ["alien-registration"],
    decide: false,
  },
} as const satisfies Record<string, ReviewDocument>;

export type ReviewDocumentId = keyof typeof reviewDocuments;
export type ReviewScope = (typeof reviewDocuments)[ReviewDocumentId]["scope"];

const ids = Object.keys(reviewDocuments) as ReviewDocumentId[];
const entry = (id: ReviewDocumentId): ReviewDocument => reviewDocuments[id];

/** A URL key with a review page (own keys only: "toString" is not one). */
export const isReviewDocument = (id: string): id is ReviewDocumentId =>
  Object.hasOwn(reviewDocuments, id);

/** The review document holding step `stepKey`, or null. */
export const reviewDocumentOfStep = (stepKey: string): ReviewDocumentId | null =>
  ids.find((id) => entry(id).stepKeys.includes(stepKey)) ?? null;

/** Staff decide attempts on this document (false: read-only page). */
export const isDecidable = (id: ReviewDocumentId): boolean =>
  entry(id).decide !== false;

/** The review documents shown on a task's stage-card row, in registry order. */
export const taskRowDocuments = (taskKey: string): ReviewDocumentId[] =>
  ids.filter((id) => entry(id).taskKey === taskKey && entry(id).onTaskRow !== false);

/** The first review document on the task's row, or null (kept for 07/08 callers). */
export const reviewDocumentOfTask = (taskKey: string): ReviewDocumentId | null =>
  taskRowDocuments(taskKey)[0] ?? null;

/**
 * Every decidable review step key: the steps the Documents to review tile and filter count, and
 * the steps decideSubmission accepts. A `decide: false` page (embassy receipt) is left out.
 */
export const reviewStepKeys: readonly string[] = ids
  .filter(isDecidable)
  .flatMap((id) => entry(id).stepKeys);

/** Step keys whose attempts may open on a task row (decidable and onTaskRow). */
export const taskRowStepKeys: readonly string[] = ids
  .filter((id) => isDecidable(id) && entry(id).onTaskRow !== false)
  .flatMap((id) => entry(id).stepKeys);

/** Every step key with a review page, read-only ones included (the read accepts these). */
export const readableStepKeys: readonly string[] = ids.flatMap((id) => entry(id).stepKeys);

// 35.4 staff-added uploads: no registry entry; one attempt-scope review page per step, at
// "item-<stepKey>". The read checks the key is staff-added and an upload step on the student's
// active checklist (lib/server/evidence-review.ts); a registry id never starts with this prefix.

/** A staff-added upload's review page id. */
export type StaffItemDocumentId = `item-${string}`;

/** The review page id of a staff-added upload step. */
export const staffItemDocumentId = (stepKey: string): StaffItemDocumentId => `item-${stepKey}`;

/** The step key of a staff-item review id, or null when it isn't one (protected keys never are). */
export const staffItemStepKey = (documentId: string): string | null => {
  if (!documentId.startsWith("item-")) return null;
  const key = documentId.slice("item-".length);
  return key.length <= 100 && /^[a-z0-9]+(?:[-:][a-z0-9]+)*$/.test(key) && !isProtectedKey(key) ? key : null;
};

/** The review page of a step: its registry page, else "item-<stepKey>" for a staff-added step, else null. */
export const reviewPageOfStep = (stepKey: string): string | null =>
  reviewDocumentOfStep(stepKey) ?? (isProtectedKey(stepKey) ? null : staffItemDocumentId(stepKey));
