import { z } from "zod";

// 07.2 document review (Passport now): the page's read model and the decideSubmission input.
// One rule source for the form and the server: reviewInputSchema + decisionIssue.

export const workflowStatuses = [
  "locked",
  "current",
  "submitted",
  "changes_requested",
  "completed",
] as const;
export const attemptStatuses = [
  "submitted",
  "changes_requested",
  "approved",
] as const;
export const reviewStatuses = ["approved", "changes_requested"] as const;

/** "guidance-1" … "guidance-n": the position of a line in the copied step's content.guidance. */
export const checkIdSchema = z.string().regex(/^guidance-[1-9]\d?$/);
export const checkValueSchema = z.enum(["ok", "fix"]);
export const reasonIdSchema = z.union([checkIdSchema, z.literal("other")]);
export const checkIdOf = (index: number) => `guidance-${index + 1}`;

const textSchema = z.object({ en: z.string(), mm: z.string() });
const checksSchema = z.record(checkIdSchema, checkValueSchema);

export const reviewFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  /** A 5-minute signed GET; null when the object is missing ("File unavailable"). */
  url: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

export const reviewDecisionSchema = z.object({
  id: z.string(),
  sequence: z.number().int(),
  status: z.enum(reviewStatuses),
  checks: checksSchema,
  reasons: z.array(reasonIdSchema),
  /** The message to the student. */
  feedback: z.string().nullable(),
  /** Staff only. */
  staffNote: z.string().nullable(),
  reviewer: z.object({ id: z.number().int(), name: z.string() }),
  reviewedAt: z.string(),
  /** Made on the original attempt this one was carried from. */
  carried: z.boolean(),
});

export const reviewAttemptSchema = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(attemptStatuses),
  submittedAt: z.string(),
  /** The lines the student ticked. */
  acknowledgments: z.array(z.string()),
  carriedFrom: z.object({ attempt: z.number().int() }).nullable(),
  /** This attempt's own review count: decideSubmission's expectedSequence. */
  expectedSequence: z.number().int(),
  files: z.array(reviewFileSchema),
  /** Oldest first, the original's first when carried. */
  reviews: z.array(reviewDecisionSchema),
});

export const reviewStepSchema = z.object({
  id: z.string(),
  status: z.enum(workflowStatuses),
  title: textSchema,
  /** The copied guidance lines are the review checks. */
  checks: z.array(z.object({ id: z.string(), label: textSchema })),
  /** Newest first: attempts[0] is the one staff decide. */
  attempts: z.array(reviewAttemptSchema),
});

/** GET /api/students/[id]/review/passport */
export const documentReviewSchema = z.object({
  student: z.object({ id: z.number().int(), name: z.string() }),
  /** null: no Passport step yet (plan not confirmed). */
  step: reviewStepSchema.nullable(),
});

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((s) => s || undefined);

/** decideSubmission input. Shape only; decisionIssue holds the decision rules. */
export const reviewInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  submissionId: z.uuid(),
  expectedSequence: z.number().int().min(0).max(1000),
  decision: z.enum(reviewStatuses),
  checks: checksSchema,
  reasons: z.array(reasonIdSchema).max(25),
  feedback: optionalText.pipe(z.string().max(2000).optional()),
  staffNote: optionalText.pipe(z.string().max(2000).optional()),
});

export const decideCodes = [
  "UNAUTHORIZED",
  "INVALID",
  "NOT_FOUND",
  "STALE_ATTEMPT",
  "ALREADY_DECIDED",
  "CHECKS_INCOMPLETE",
  "REASON_REQUIRED",
  "FEEDBACK_REQUIRED",
] as const;

export type ReviewText = z.infer<typeof textSchema>;
export type CheckValue = z.infer<typeof checkValueSchema>;
export type ReviewFile = z.infer<typeof reviewFileSchema>;
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
export type ReviewAttempt = z.infer<typeof reviewAttemptSchema>;
export type ReviewStep = z.infer<typeof reviewStepSchema>;
export type DocumentReview = z.infer<typeof documentReviewSchema>;
export type ReviewInput = z.input<typeof reviewInputSchema>;
export type ParsedReviewInput = z.output<typeof reviewInputSchema>;
export type DecideCode = (typeof decideCodes)[number];
export type DecideResult =
  | { ok: true; reviewId: string; sequence: number }
  | {
      ok: false;
      code: DecideCode;
      /** With ALREADY_DECIDED: the decision made since the page loaded. */
      decidedBy?: {
        name: string;
        status: (typeof reviewStatuses)[number];
        reviewedAt: string;
      };
    };

type IssueInput = Pick<
  ParsedReviewInput,
  "decision" | "checks" | "reasons" | "feedback"
>;

/** The `fix` check ids, in check order, plus `other` when chosen: the stored reasons. */
export function reasonsOf(
  input: Pick<IssueInput, "checks" | "reasons">,
  checkIds: string[],
): string[] {
  const fixes = checkIds.filter((id) => input.checks[id] === "fix");
  return input.reasons.includes("other") ? [...fixes, "other"] : fixes;
}

/**
 * The first rule a decision breaks, or null. `checkIds` are the step's check ids in order.
 * A check id the step doesn't have is INVALID. Approve needs every check `ok`. Request fix and
 * Request a new copy need a `fix` check or `other`, and a message of 1–2000 characters.
 */
export function decisionIssue(
  input: IssueInput,
  checkIds: string[],
): DecideCode | null {
  if (Object.keys(input.checks).some((id) => !checkIds.includes(id)))
    return "INVALID";
  if (input.reasons.some((r) => r !== "other" && !checkIds.includes(r)))
    return "INVALID";
  if (input.decision === "approved")
    return checkIds.every((id) => input.checks[id] === "ok")
      ? null
      : "CHECKS_INCOMPLETE";
  if (reasonsOf(input, checkIds).length === 0) return "REASON_REQUIRED";
  const feedback = input.feedback?.trim() ?? "";
  if (feedback.length < 1 || feedback.length > 2000) return "FEEDBACK_REQUIRED";
  return null;
}
