import { z } from "zod";
import { slotIdSchema } from "@/features/task-templates/tree-schema";
import { uploadSchema as longTermUploadSchema } from "./long-term-goals";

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
/** 39.1: a paper's upload side is any slot id of its copied config.slots (front, back, side-3…). */
export { slotIdSchema };

/** "guidance-1" … "guidance-n": the position of a line in the copied step's content.guidance; 39.1 also check-<n>. */
export const checkIdSchema = z.string().regex(/^(guidance-[1-9]\d?|check-[1-9]\d{0,2})$/);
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
  /** Paper scope: the paper this file belongs to and its side (a slot id, named by the paper's `sides`); null on attempt scope. */
  paperCode: z.string().nullable(),
  side: slotIdSchema.nullable(),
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
  /** 28.3: closed the attempt because staff uploaded over it ("Replaced by Meetta's upload"); not a Fix. */
  replacement: z.boolean(),
});

export const reviewAttemptSchema = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(attemptStatuses),
  submittedAt: z.string(),
  /** The lines the student ticked. */
  acknowledgments: z.array(z.string()),
  /** 28.3: the sender; staff → "Uploaded by {name}" (a staff upload, approved at once). */
  submittedBy: z.object({ role: z.enum(["student", "staff"]), name: z.string() }),
  /** 28.3: closed by a staff upload over it → "Replaced by Meetta's upload" (never Fix needed). */
  replaced: z.boolean(),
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

/** 09.0 side boxes on the review page (one per document kind). */
export const reviewSideSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("topik"),
    /** null: no level set (any level counts). */
    target: z
      .object({ level: z.number().int(), source: z.enum(["plan", "program", "route"]) })
      .nullable(),
    /** Latest topik_score; outcome derived against the target now (Q19). */
    score: z
      .object({
        level: z.number().int(),
        totalScore: z.number().int().nullable(),
        outcome: z.enum(["target_level_reached", "below_target"]),
        recordedAt: z.string(),
      })
      .nullable(),
    /** The student used "I already have a TOPIK certificate" (Q21). */
    certificateHeld: z.boolean(),
  }),
  z.object({
    kind: z.literal("bank"),
    /** null: no bank target (no amount anywhere). `source: none`: no savings goal. mmk null: no rate. */
    target: z
      .object({
        source: z.enum(["program", "route", "none"]),
        krw: z.number(),
        mmk: z.number().nullable(),
      })
      .nullable(),
    latest: z
      .object({
        amountMmk: z.number(),
        owner: z.enum(["father", "mother", "mine", "joint"]),
        reportedAt: z.string(),
        /** Lower than the report before it. */
        lowerThanLast: z.boolean(),
      })
      .nullable(),
    /** Parent-support as decided at the latest send; null before any send. */
    parentSupport: z
      .object({
        needed: z.boolean(),
        owner: z.enum(["father", "mother", "mine", "joint"]).nullable(),
      })
      .nullable(),
  }),
  z.object({
    kind: z.literal("tb"),
    /**
     * The latest tb_hospital choice. The template stores only ids (acceptedHospitals), so `name` is
     * null and the page names the id from the dictionary.
     */
    hospital: z.object({ id: z.string(), name: textSchema.nullable() }).nullable(),
  }),
]);

/**
 * 36.1: the staff upload on an attempt-scope review page (null: no upload here). `canUpload` is
 * display-only; uploadForStudent re-derives everything under the journey lock.
 */
export const reviewUploadSchema = z.object({
  /** Sent back as uploadForStudent's expectedStepId and createStaffUpload's stepId. */
  stepId: z.string(),
  formats: z.array(z.enum(["image", "pdf"])),
  maxBytes: z.number().int(),
  minFiles: z.number().int(),
  maxFiles: z.number().int(),
  /** The step's papers (staff-added steps list them; read-only in the dialog). */
  papers: z.array(z.object({ code: z.string(), title: textSchema, required: z.boolean() })),
  /** A student send waiting for review: the dialog asks "Upload anyway" (replaceAttemptId). */
  waitingAttemptId: z.string().nullable(),
  canUpload: z.boolean(),
  refusal: z.enum(["HOSPITAL_REQUIRED"]).nullable(),
});

/** GET /api/students/[id]/review/(passport|photo-x2|application-form) */
export const documentReviewSchema = z.object({
  student: studentSchema,
  scope: z.literal("attempt"),
  /** null: no such step yet (plan not confirmed). */
  step: reviewStepSchema.nullable(),
  /** 09.0: false on a read-only page (embassy receipt): no decide buttons. */
  decide: z.boolean().default(true),
  side: reviewSideSchema.nullable().default(null),
  upload: reviewUploadSchema.nullable().default(null),
});

/** 09.0 visa papers: where a reused paper's approval lives (the dictionary labels each source). */
export const reuseSources = [
  "passport",
  "legalized",
  "tb",
  "topik",
  "bank",
  "admission",
  "tuition",
  "studyPlan",
] as const;

/** YYYY-MM-DD (Asia/Yangon). */
const isoDate = z.iso.date();

/** The allowed issue-date window on an Approve that needs one (bank certificate, visa bank). */
export const issueDateWindowSchema = z.object({
  /** Earliest allowed: a year back, or the freshness start (visa bank), whichever is later. */
  min: isoDate,
  /** Latest allowed: today, or the embassy date when earlier (visa bank). */
  max: isoDate,
  /** Visa bank only: the date the window is anchored to and why. */
  anchor: z
    .object({ kind: z.enum(["embassy", "request"]), date: isoDate })
    .nullable(),
});

/**
 * 36.3: a paper's staff upload on a Legalized stage or Visa papers (null: no pill). Display only;
 * uploadPaperForStudent re-derives everything under the journey lock.
 */
export const paperUploadSchema = z.object({
  /** Sent back as uploadPaperForStudent's expectedStepId and createStaffUpload's stepId. */
  stepId: z.string(),
  paperId: z.string(),
  /** [] or the copied slot ids: a slot paper takes exactly one file per side (minFiles = maxFiles = the count). */
  slots: z.array(slotIdSchema),
  minFiles: z.number().int(),
  maxFiles: z.number().int(),
  formats: z.array(z.enum(["image", "pdf"])),
  maxFileBytes: z.number().int(),
  /** Visa `bank` only: the issue date's window (always with an anchor). */
  issueDate: issueDateWindowSchema.nullable(),
});

export const reviewPaperSchema = z.object({
  /** task_papers id: decideSubmission's paperId. */
  id: z.string(),
  code: z.string(),
  title: textSchema,
  requirement: z.enum(["required", "optional"]),
  group: z.string().nullable(),
  order: z.number().nullable(),
  /** The copied slot ids, in order ([] = no sides). */
  slots: z.array(slotIdSchema),
  /**
   * 39.1 (L3): one per slot, in slot order. `label`: the live template's sample label for that id
   * (the copy's when the live paper row is gone); null → Front / Back for front/back, else "Side N".
   */
  sides: z.array(z.object({ id: slotIdSchema, label: textSchema.nullable() })).default([]),
  /** 39.1 (L8): the paper's own What we check (its copy); [] = none, the stage's `checks` apply. */
  checks: z.array(z.object({ id: z.string(), label: textSchema })).default([]),
  status: z.enum(paperStatuses),
  /** How many attempts hold this paper (v{n}). */
  versions: z.number().int(),
  /** 09.0 visa papers: approved from an earlier source, never decided here; null otherwise. */
  reusedFrom: z
    .object({
      source: z.enum(reuseSources),
      /** The source's review page, when it has one (staff reopen there). */
      documentId: z.string().nullable(),
    })
    .nullable()
    .default(null),
  /** 09.0 visa bank: approved earlier but outside the freshness window ("Issued … · too old for …"). */
  tooOld: z
    .object({ issuedOn: isoDate.nullable(), freshFrom: isoDate, anchorDate: isoDate })
    .nullable()
    .default(null),
  /** 09.0: Approve needs an issue date in this window (bank certificate, visa bank); null otherwise. */
  issueDate: issueDateWindowSchema.nullable().default(null),
  /** 36.3: the staff upload for this paper; null when it isn't open to one. */
  upload: paperUploadSchema.nullable().default(null),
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
  side: reviewSideSchema.nullable().default(null),
  /** 36.3: the Bank balance page header's 28.3 upload (the Bank detail page's `bank.upload`); null elsewhere. */
  bankUpload: longTermUploadSchema.nullable().default(null),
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
  /** 19.1: Notify the student (push); unticked by default. */
  notifyStudent: z.boolean().default(false),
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
  /** 09.0: the certificate's issue date, required on Approve of a paper whose `issueDate` is set. */
  issuedOn: isoDate.optional(),
  reasons: z.array(paperReasonSchema).max(25),
  feedback: optionalText.pipe(z.string().max(2000).optional()),
  staffNote: optionalText.pipe(z.string().max(2000).optional()),
  /** 19.1: Notify the student (push); unticked by default. */
  notifyStudent: z.boolean().default(false),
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
  // 08.4: reopen of a Legalized paper that is in an open attempt.
  "PAPER_CHECKING",
  // 09.0
  "ISSUE_DATE_REQUIRED",
  "ISSUE_DATE_INVALID",
  "EVIDENCE_TOO_OLD",
  "NOT_REVIEWABLE",
  "LATER_STEP_STARTED",
  "RECORD_LOCKED",
  // 16.1: the student's account is closed.
  "STUDENT_DEACTIVATED",
] as const;

export type ReviewText = z.infer<typeof textSchema>;
export type ReviewUpload = z.infer<typeof reviewUploadSchema>;
export type PaperUpload = z.infer<typeof paperUploadSchema>;
export type ReviewSide = z.infer<typeof reviewSideSchema>;
export type IssueDateWindow = z.infer<typeof issueDateWindowSchema>;
export type ReuseSource = (typeof reuseSources)[number];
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

/**
 * 39.1 (L8): the Ask to fix reasons of a paper (plus "other"): its own What we check when it has
 * any, else the stage's. The admin offer and the server (paperDecisionIssue) use this one rule.
 */
export const fixReasonChecks = <T>(paperChecks: T[], stageChecks: T[]): T[] =>
  paperChecks.length > 0 ? paperChecks : stageChecks;

// Stored check label: a plain string is English; an empty Myanmar shows the English text.
const storedCheckLabel = z.union([
  z.string().transform((en) => ({ en, mm: en })),
  z
    .object({ en: z.string(), mm: z.string().nullish() })
    .transform((t) => ({ en: t.en, mm: t.mm?.trim() ? t.mm : t.en })),
]);
const paperChecksConfig = z.object({
  preparationChecks: z.array(z.object({ id: z.string().min(1), label: storedCheckLabel })).nullish(),
});

/**
 * 39.1 (L8): a copied paper config's own What we check: [] when it has none; null when
 * `preparationChecks` is there but can't be read. Both callers fail closed on null: the review
 * read throws (500), a decision on that paper is INVALID (never the stage's list).
 */
export function paperChecksOf(config: unknown): { id: string; label: ReviewText }[] | null {
  const parsed = paperChecksConfig.safeParse(config ?? {});
  return parsed.success ? (parsed.data.preparationChecks ?? []) : null;
}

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
