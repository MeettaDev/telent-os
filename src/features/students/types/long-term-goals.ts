import { z } from "zod";
import { longTermPastExamSchema } from "@/features/topik-calendar/schema";

// GET /api/students/[id]/long-term-goals (feature doc 09 "09.3 Long-term goals card"): the card's
// data. Staff only; staff names in enteredBy are admin-side data.

const workflowStatus = z.enum(["locked", "current", "submitted", "changes_requested", "completed"]);
const isoDate = z.string(); // YYYY-MM-DD
const timestamp = z.string(); // ISO

const enteredBySchema = z.object({
  role: z.enum(["student", "staff"]),
  /** Staff name; null for the student. */
  name: z.string().nullable(),
});

const topikSessionSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  testDate: isoDate,
  scoreReleaseOn: isoDate,
  retired: z.boolean(),
});

const slipFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  /** Signed 5-minute link; null when the file is unavailable. */
  url: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

/**
 * 28.2: the task's top-level steps in order. doneAt/doneBy only on a completed step: doneBy is the writer
 * of the first write at or after its completed_at (a record on the step; Study also the registration;
 * Save also a bank report), null when none (e.g. carried over by a plan confirmation).
 */
const stepsSchema = z.array(
  z.object({ key: z.string(), status: workflowStatus, doneAt: timestamp.nullable(), doneBy: enteredBySchema.nullable() }),
);

/**
 * 28.3: the upload step (Upload certificate / Upload bank papers). waiting: the student's send waiting for
 * review (a hint the dialog freezes; the server re-checks under the lock, STALE on a mismatch). papers
 * (bank only, [] for TOPIK): not yet approved, parent-support decided by the latest not-removed report.
 */
export const uploadSchema = z.object({
  stepId: z.string(),
  status: workflowStatus,
  formats: z.array(z.enum(["image", "pdf"])),
  maxFileBytes: z.number().int(),
  waiting: z.object({ attemptId: z.string(), submittedAt: timestamp }).nullable(),
  papers: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      title: z.object({ en: z.string(), mm: z.string() }),
      required: z.boolean(),
    }),
  ),
});

const topikSchema = z.object({
  target: z.object({ level: z.number().int(), source: z.enum(["plan", "program", "route"]) }).nullable(),
  /** The first step not completed (else the last); opensOn while a gated step waits for its date. */
  step: z.object({ key: z.string(), status: workflowStatus, opensOn: isoDate.nullable() }).nullable(),
  /** The current cycle's session (retake rule). */
  session: topikSessionSchema.nullable(),
  /** Certificate held (Q21) in the current cycle; level from the current-cycle score. */
  held: z.object({ level: z.number().int().nullable() }).nullable(),
  /** Newest first, across the journey's checklists. slip null: a staff registration. */
  registrations: z.array(
    z.object({
      id: z.string(),
      sentAt: timestamp,
      session: topikSessionSchema.nullable(),
      slip: z.object({ attempt: z.number().int(), files: z.array(slipFileSchema) }).nullable(),
      retakeFollowed: z.boolean(),
      enteredBy: enteredBySchema,
    }),
  ),
  /** Newest first; outcome derived against the current target. */
  scores: z.array(
    z.object({
      id: z.string(),
      level: z.number().int(),
      totalScore: z.number().int().nullable(),
      outcome: z.enum(["target_level_reached", "below_target"]),
      recordedAt: timestamp,
      enteredBy: enteredBySchema,
    }),
  ),
  certificate: z.object({ status: workflowStatus }).nullable(),
  steps: stepsSchema,
  /** 28.2: expectedLatestId for Change session (the current-cycle registration) and Record score. */
  currentRegistrationId: z.string().nullable(),
  currentScoreId: z.string().nullable(),
  /** 28.3; null without the step. */
  upload: uploadSchema.nullable(),
  /**
   * 36.2: the Register / Change session dialog's optional slip (topik:register's rules); null: no slip
   * field (Register not current and outside the fix window, or no type allowed).
   */
  registerSlip: z
    .object({
      stepId: z.string(),
      formats: z.array(z.enum(["image", "pdf"])),
      maxBytes: z.number().int(),
      minFiles: z.number().int(),
      maxFiles: z.number().int(),
    })
    .nullable(),
  /** Retake is allowed on the current step (step.key), by the server's rule (retakeRefusal). */
  canRetake: z.boolean(),
  /** Already has a certificate is allowed (heldAllowed: Study current, no Register attempt, no registration this cycle). */
  canHold: z.boolean(),
});

const ownerSchema = z.enum(["father", "mother", "mine", "joint"]);

const bankSchema = z.object({
  /** null: "No bank target"; mmk null: no MMK rate; source none: no savings goal. */
  target: z
    .object({ source: z.enum(["program", "route", "none"]), krw: z.number(), mmk: z.number().nullable() })
    .nullable(),
  latest: z
    .object({ amountMmk: z.number(), owner: ownerSchema, reportedAt: timestamp, belowTarget: z.boolean() })
    .nullable(),
  /**
   * Newest first, removed reports left out. lowerThanLast: below the previous one, both made after Save
   * completed. removable (28.2): staff-added, not the only report left, Hold not completed.
   */
  reports: z.array(
    z.object({
      id: z.string(),
      amountMmk: z.number(),
      owner: ownerSchema,
      reportedAt: timestamp,
      change: z.number().nullable(),
      lowerThanLast: z.boolean(),
      enteredBy: enteredBySchema,
      removable: z.boolean(),
    }),
  ),
  /** Hold was confirmed while the latest report made by then was below a known MMK goal (later reports do not change it). */
  holdBelowTarget: z.boolean(),
  papers: z.object({ status: workflowStatus, issuedOn: isoDate.nullable() }).nullable(),
  steps: stepsSchema,
  /** 28.3; null without the step. */
  upload: uploadSchema.nullable(),
});

/** null section: the active checklist has no such task. pastExams (09.5): staff history, newest test date first, always present. */
export const longTermGoalsSchema = z.object({
  topik: topikSchema.nullable(),
  bank: bankSchema.nullable(),
  pastExams: z.array(longTermPastExamSchema),
});

export type LongTermGoals = z.infer<typeof longTermGoalsSchema>;
export type LongTermTopik = z.infer<typeof topikSchema>;
export type LongTermBank = z.infer<typeof bankSchema>;
export type LongTermEnteredBy = z.infer<typeof enteredBySchema>;
export type LongTermSession = z.infer<typeof topikSessionSchema>;
export type LongTermUpload = z.infer<typeof uploadSchema>;
export type LongTermStep = z.infer<typeof stepsSchema>[number];
