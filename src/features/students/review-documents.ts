// The one registry of review pages (07.2, 08.3), client-safe: the URL key of each page, its task,
// review steps in stage order, scope, and its name key in the dictionary's `review.papers`.
// The server read and decide import it (src/lib/server/evidence-review.ts); 09–11 add theirs.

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
} as const;

export type ReviewDocumentId = keyof typeof reviewDocuments;
export type ReviewScope = (typeof reviewDocuments)[ReviewDocumentId]["scope"];

/** A URL key with a review page (own keys only: "toString" is not one). */
export const isReviewDocument = (id: string): id is ReviewDocumentId =>
  Object.hasOwn(reviewDocuments, id);

/** The review document whose task is `taskKey`, or null. */
export const reviewDocumentOfTask = (taskKey: string): ReviewDocumentId | null =>
  (Object.keys(reviewDocuments) as ReviewDocumentId[]).find(
    (id) => reviewDocuments[id].taskKey === taskKey,
  ) ?? null;

/** Every review step key: the steps the Documents to review tile and filter count. */
export const reviewStepKeys: readonly string[] = Object.values(
  reviewDocuments,
).flatMap((d) => d.stepKeys);
