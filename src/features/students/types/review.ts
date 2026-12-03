import { z } from "zod";

// Document review (07.2 attempt scope; 08.3 adds paper scope): the page's read model and the
// decideSubmission input. One rule source for the form and the server: reviewInputSchema +
// decisionIssue (attempt scope), paperReviewInputSchema + paperDecisionIssue (paper scope).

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
/** A paper's derived status on its stage (mobile 08.2 rule; staff see every review). */
export const paperStatuses = [
  "to_do",
  "checking",
  "approved",
  "changes_requested",
] as const;
export const sides = ["front", "back"] as const;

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
  /** Paper scope: the paper this file belongs to and its NRC side; null on attempt scope. */
  paperCode: z.string().nullable(),
  side: z.enum(sides).nullable(),
});

export const reviewDecisionSchema = z.object({
  id: z.string(),
  sequence: z.number().int(),
  status: z.enum(reviewStatuses),
  checks: checksSchema,
  /** Attempt scope: fix check ids + other. Paper scope: stage check ids + other. */
  reasons: z.array(z.string()),
  /** Paper scope: the paper decided; null on attempt scope. */
  paperCode: z.string().nullable(),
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
  /** Paper scope: the codes of the papers sent in this attempt; [] on attempt scope. */
  papers: z.array(z.string()),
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

const studentSchema = z.object({ id: z.number().int(), name: z.string() });

/** GET /api/students/[id]/review/(passport|photo-x2|application-form) */
export const documentReviewSchema = z.object({
  student: studentSchema,
  scope: z.literal("attempt"),
  /** null: no such step yet (plan not confirmed). */
  step: reviewStepSchema.nullable(),
});

export const reviewPaperSchema = z.object({
  /** task_papers id: decideSubmission's paperId. */
  id: z.string(),
  code: z.string(),
  title: textSchema,
  requirement: z.enum(["required", "optional"]),
  group: z.string().nullable(),
  order: z.number().nullable(),
  slots: z.array(z.enum(sides)),
  status: z.enum(paperStatuses),
  /** How many attempts hold this paper (v{n}). */
  versions: z.number().int(),
  /** Where a decision or reopen on this paper goes: the newest attempt holding it; null when never sent. */
  target: z
    .object({
      submissionId: z.string(),
      attempt: z.number().int(),
      /** This paper's own review count on that attempt: decideSubmission's expectedPaperCount. */
      expectedPaperCount: z.number().int(),
    })
    .nullable(),
});

export const reviewStageSchema = z.object({
  stepId: z.string(),
  key: z.string(),
  title: textSchema,
  status: z.enum(workflowStatuses),
});

export const paperStepSchema = z.object({
  id: z.string(),
  key: z.string(),
  status: z.enum(workflowStatuses),
  title: textSchema,
  /** 1-based position among `stages`. */
  stageIndex: z.number().int(),
  stageCount: z.number().int(),
  /** The stage's preparation checks: the Fix reasons (plus "other"). */
  checks: z.array(z.object({ id: z.string(), label: textSchema })),
  papers: z.array(reviewPaperSchema),
  /** Newest first. */
  attempts: z.array(reviewAttemptSchema),
});

/** GET /api/students/[id]/review/legalized-papers[?stage=<step key>] */
export const paperDocumentReviewSchema = z.object({
  student: studentSchema,
  scope: z.literal("paper"),
  /** Every stage of the task, in order. */
  stages: z.array(reviewStageSchema),
  /** The stage shown; null when the task has no stage step yet. */
  step: paperStepSchema.nullable(),
});

/** Either read model, by `scope`. */
export const anyDocumentReviewSchema = z.discriminatedUnion("scope", [
  documentReviewSchema,
  paperDocumentReviewSchema,
]);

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

/** A paper-scope reason: a stage check id ("check-2-2") or "other". */
export const paperReasonSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);

/** decideSubmission input for a paper-scope step. Shape only; paperDecisionIssue holds the rules. */
export const paperReviewInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  submissionId: z.uuid(),
  paperId: z.uuid(),
  expectedPaperCount: z.number().int().min(0).max(1000),
  /**
   * "decide": Approve or Fix while the attempt is open (also changing an earlier decision on it).
   * "reopen": Fix an approved paper of a closed attempt while the stage is open. A page whose
   * intent no longer fits (the attempt closed meanwhile) gets STALE_ATTEMPT.
   */
  intent: z.enum(["decide", "reopen"]),
  decision: z.enum(reviewStatuses),
  reasons: z.array(paperReasonSchema).max(25),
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
  "PAPER_SCOPE_MISMATCH",
  "PAPER_NOT_IN_ATTEMPT",
  "STAGE_COMPLETED",
] as const;

export type ReviewText = z.infer<typeof textSchema>;
export type CheckValue = z.infer<typeof checkValueSchema>;
export type ReviewFile = z.infer<typeof reviewFileSchema>;
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
export type ReviewAttempt = z.infer<typeof reviewAttemptSchema>;
export type ReviewStep = z.infer<typeof reviewStepSchema>;
export type DocumentReview = z.infer<typeof documentReviewSchema>;
export type ReviewPaper = z.infer<typeof reviewPaperSchema>;
export type ReviewStage = z.infer<typeof reviewStageSchema>;
export type PaperStep = z.infer<typeof paperStepSchema>;
export type PaperDocumentReview = z.infer<typeof paperDocumentReviewSchema>;
export type AnyDocumentReview = z.infer<typeof anyDocumentReviewSchema>;
export type PaperStatus = (typeof paperStatuses)[number];
export type PaperReviewInput = z.input<typeof paperReviewInputSchema>;
export type ParsedPaperReviewInput = z.output<typeof paperReviewInputSchema>;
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

/**
 * The first rule a paper decision breaks, or null. `checkIds` are the stage's check ids. A reason
 * the stage doesn't have is INVALID. Approve has no further rule (reasons and message are not
 * stored). Fix and Reopen need a reason (a check or `other`) and a message of 1–2000 characters.
 */
export function paperDecisionIssue(
  input: Pick<ParsedPaperReviewInput, "decision" | "reasons" | "feedback">,
  checkIds: string[],
): DecideCode | null {
  if (input.reasons.some((r) => r !== "other" && !checkIds.includes(r)))
    return "INVALID";
  if (input.decision === "approved") return null;
  if (input.reasons.length === 0) return "REASON_REQUIRED";
  const feedback = input.feedback?.trim() ?? "";
  if (feedback.length < 1 || feedback.length > 2000) return "FEEDBACK_REQUIRED";
  return null;
}
