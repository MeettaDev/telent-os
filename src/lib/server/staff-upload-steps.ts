import "server-only";
import { z } from "zod";
import { reviewDocuments, staffItemStepKey } from "@/features/students/review-documents";
import { isProtectedKey } from "@/shared/steps/protected-keys";
import { Prisma } from "./generated/prisma/client";
import type { RunSql } from "./sql";
import { evidenceStepRules } from "./staff-uploads";
import { latestRecord } from "./step-records";

// 36.1 (feature doc 36 "36.1 Staff upload on review steps"): the one rule for which steps take a staff
// upload, and the one documentId → step resolver shared by the review read's `upload` block
// (evidence-review.ts) and the write (long-term-uploads.ts), so the pill never shows on a page the
// action refuses.

/** Review pages with a staff upload (registry ids); item-<stepKey> pages resolve by key. */
const UPLOAD_DOCUMENTS = ["passport", "photo-x2", "application-form", "self-introduction", "study-plan", "tb-test", "topik"] as const;
/** 28.3 steps (TOPIK, Bank balance detail pages). */
const LONG_TERM_STEPS: Record<string, string> = { "topik:upload": "topik", "bank-balance:upload": "bank-balance" };
const registrySteps = new Map<string, string>(
  UPLOAD_DOCUMENTS.map((id) => [reviewDocuments[id].stepKeys[0], reviewDocuments[id].taskKey]),
);

/** The step a review page's upload targets: registry (task and step key) or staff-added (key only); else null. */
export function uploadDocumentOf(documentId: string): { taskKey: string | null; stepKey: string } | null {
  if ((UPLOAD_DOCUMENTS as readonly string[]).includes(documentId)) {
    const doc = reviewDocuments[documentId as (typeof UPLOAD_DOCUMENTS)[number]];
    return { taskKey: doc.taskKey, stepKey: doc.stepKeys[0] };
  }
  const stepKey = staffItemStepKey(documentId);
  return stepKey ? { taskKey: null, stepKey } : null;
}

export type UploadStepFacts = { taskKey: string; stepKey: string; kind: string; completion: string; config?: unknown };

/** Paper scope as the app's isPaperScope (meetta-v3 rules.ts). */
const paperScope = (config: unknown) =>
  z.object({ reviewScope: z.unknown() }).safeParse(config).data?.reviewScope === "paper";

/**
 * A step a staff upload may target (createStaffUpload and uploadForStudent): the 28.3 keys, or an
 * attempt-scope upload step that completes on review and is a 36.1 registry step on its own task or
 * staff-added (not a protected key).
 */
export function staffUploadStep(step: UploadStepFacts): boolean {
  if (LONG_TERM_STEPS[step.stepKey] === step.taskKey) return true;
  if (step.kind !== "upload" || step.completion !== "review" || paperScope(step.config)) return false;
  return registrySteps.get(step.stepKey) === step.taskKey || !isProtectedKey(step.stepKey);
}

// --- 36.2 Send for student (feature doc 36 "36.2") ------------------------------------------------

/** The six protected complete-on-send upload steps, each on its own task. */
const SEND_STEPS: Record<string, string> = {
  "topik:register": "topik",
  "tuition-receipt": "university-application",
  "embassy-submit": "visa-application",
  "book-flight": "arrival",
  "school-check-in": "arrival",
  "alien-registration": "arrival",
};

/** A step a staff send may target: one of the six pairs, kind upload, completion submission (never approved at once). */
export function staffSendStep(step: UploadStepFacts): boolean {
  return Object.hasOwn(SEND_STEPS, step.stepKey) && SEND_STEPS[step.stepKey] === step.taskKey
    && step.kind === "upload" && step.completion === "submission";
}

const guidanceSchema = z.object({
  guidance: z.array(z.object({ en: z.string(), mm: z.string().nullish() })).catch([]),
}).catch({ guidance: [] });
export type SendBlock = {
  stepId: string;
  formats: ("image" | "pdf")[];
  maxBytes: number;
  minFiles: number;
  maxFiles: number;
  guidance: { en: string; mm: string }[];
};

type Text = { en: string; mm: string };

/**
 * A send row's pill facts (display only; sendForStudent re-derives everything under the lock). Null unless current
 * with an allowed type. Pure. `fill` fills {{school}} {{course}} {{level}} in the guidance (the caller's
 * student-checklist fillPlaceholders on the student's plan), after Myanmar falls back to English.
 */
export function sendBlock(
  f: { stepId: string; status: string; config: unknown; content: unknown },
  fill: (text: Text) => Text = (text) => text,
): SendBlock | null {
  if (f.status !== "current") return null;
  const rules = uploadFileRules(f.config);
  if (rules.formats.length === 0) return null;
  return {
    stepId: f.stepId,
    formats: rules.formats,
    maxBytes: rules.maxFileBytes,
    minFiles: rules.minimumFiles,
    maxFiles: rules.maxFiles,
    guidance: guidanceSchema.parse(f.content ?? {}).guidance.map((g) => fill({ en: g.en, mm: g.mm || g.en })),
  };
}

const MAX_FILES = 5;
const minimumFiles = z.number().int().min(1).catch(1);

/** An attempt-scope step's file rules (meetta-v3 stepRules): formats, size capped at 25 MB, 1..5 files. */
export function uploadFileRules(config: unknown) {
  const min = minimumFiles.parse(z.object({ minimumFiles: z.unknown() }).safeParse(config).data?.minimumFiles);
  return { ...evidenceStepRules(config), minimumFiles: Math.min(min, MAX_FILES), maxFiles: MAX_FILES };
}

const sql = Prisma.sql;
const stepRow = z.object({
  stepId: z.string(), taskKey: z.string(), stepKey: z.string(), kind: z.string(), completion: z.string(), config: z.unknown(),
});

/**
 * The checklist step a review page's staff upload targets, or null: exactly one step of the
 * checklist matches (a duplicate staff-added key on two tasks is null), and staffUploadStep accepts it.
 */
export async function resolveUploadStep(run: RunSql, checklistId: string, documentId: string): Promise<string | null> {
  const doc = uploadDocumentOf(documentId);
  if (!doc) return null;
  const rows = z.array(stepRow).parse(await run(sql`
    SELECT s.id::text AS "stepId", t.task_key AS "taskKey", s.step_key AS "stepKey", s.kind::text AS kind,
      s.completion::text AS completion, s.config
    FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
      JOIN task_steps s ON s.task_id = t.id AND s.step_key = ${doc.stepKey}
    WHERE ct.checklist_id = ${checklistId}::uuid
      ${doc.taskKey === null ? sql`AND s.kind = 'upload'` : sql`AND t.task_key = ${doc.taskKey}`}`));
  const [row] = rows;
  return rows.length === 1 && row && staffUploadStep(row) ? row.stepId : null;
}

// --- the review read's upload block (evidence-review.ts) -------------------------------------------

const OPEN = ["current", "changes_requested", "submitted"];
const titleText = z.object({ en: z.string().nullish(), mm: z.string().nullish() });
const factsSchema = z.object({
  stepId: z.string(),
  stepKey: z.string(),
  status: z.string(),
  config: z.unknown(),
  waitingAttemptId: z.string().nullable(),
  /** A tb_hospital record exists (latestRecord, the mobile send's rule); read only for tb-test. */
  hospital: z.boolean(),
  papers: z.array(z.object({
    code: z.string(),
    requirement: z.string(),
    config: z.object({ title: titleText.nullish() }).loose().nullish(),
  })),
});
export type ReviewUploadFacts = z.input<typeof factsSchema>;

/** The review page's `upload` block (status table of feature doc 36.1). Display only. Pure. */
export function reviewUploadBlock(raw: unknown) {
  const f = factsSchema.parse(raw);
  const rules = uploadFileRules(f.config);
  const open = OPEN.includes(f.status);
  const refusal = open && f.stepKey === "tb-test" && !f.hospital ? ("HOSPITAL_REQUIRED" as const) : null;
  return {
    stepId: f.stepId,
    formats: rules.formats,
    maxBytes: rules.maxFileBytes,
    minFiles: rules.minimumFiles,
    maxFiles: rules.maxFiles,
    papers: f.papers.map((p) => {
      const en = p.config?.title?.en || p.code;
      return { code: p.code, title: { en, mm: p.config?.title?.mm || en }, required: p.requirement === "required" };
    }),
    waitingAttemptId: f.waitingAttemptId,
    canUpload: open && !refusal && (f.status !== "submitted" || f.waitingAttemptId !== null),
    refusal,
  };
}

/**
 * The facts of a review page's staff upload for the student's active checklist, without the lock
 * (a hint; the action re-derives them). Null: no active checklist, a deactivated student, or no step
 * resolveUploadStep accepts.
 */
export async function readReviewUploadFacts(run: RunSql, studentId: number, documentId: string): Promise<ReviewUploadFacts | null> {
  const [j] = await run(sql`
    SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId"
    FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student' AND u."deactivatedAt" IS NULL
    WHERE j.student_id = ${studentId}::int AND j.status = 'active' AND j.active_checklist_id IS NOT NULL`);
  if (!j) return null;
  const journey = z.object({ journeyId: z.string(), checklistId: z.string() }).parse(j);
  const stepId = await resolveUploadStep(run, journey.checklistId, documentId);
  if (!stepId) return null;
  const [row] = await run(sql`
    SELECT s.id::text AS "stepId", s.step_key AS "stepKey", s.status::text AS status, s.config,
      (SELECT a.id::text FROM submission a WHERE a.task_step_id = s.id AND a.status = 'submitted'
        ORDER BY a.attempt DESC LIMIT 1) AS "waitingAttemptId",
      COALESCE((SELECT json_agg(json_build_object('code', p.paper_code, 'requirement', p.requirement, 'config', p.config)
          ORDER BY (p.config->>'order')::numeric NULLS LAST, p.paper_code)
        FROM task_papers p WHERE p.task_step_id = s.id), '[]'::json) AS papers
    FROM task_steps s WHERE s.id = ${stepId}::uuid`);
  const step = factsSchema.omit({ hospital: true }).parse(row);
  const hospital = step.stepKey === "tb-test" && (await latestRecord(run, journey.journeyId, "tb-test", "tb_hospital")) !== null;
  return { ...step, hospital };
}

// --- 36.3 Staff upload on per-paper steps (feature doc 36 "36.3") ----------------------------------

/** The four Legalized stages and Visa papers, each on its own task. */
const PAPER_STEPS: Record<string, string> = {
  "legalized-papers:stage-originals": "legalized-papers",
  "legalized-papers:stage-notary": "legalized-papers",
  "legalized-papers:stage-mofa": "legalized-papers",
  "legalized-papers:stage-embassy": "legalized-papers",
  "visa-papers": "visa-application",
};

/** A step a staff paper upload may target: one of the five pairs, kind upload, completion review, paper scope. */
export function staffPaperUploadStep(step: UploadStepFacts): boolean {
  return Object.hasOwn(PAPER_STEPS, step.stepKey) && PAPER_STEPS[step.stepKey] === step.taskKey
    && step.kind === "upload" && step.completion === "review" && paperScope(step.config);
}

/**
 * The student's open rule: a Legalized stage current, submitted or changes_requested; Visa papers
 * current or changes_requested with no waiting (`submitted`) attempt (`open`).
 */
export function paperStepOpen(stepKey: string, status: string, open: boolean): boolean {
  if (stepKey === "visa-papers") return (status === "current" || status === "changes_requested") && !open;
  return OPEN.includes(status);
}

/** A paper staff may not upload: reused (Visa), Checking, or Approved; null on To do / Fix needed. */
export function paperRefusal(status: string, reused: boolean) {
  if (reused) return "PAPER_REUSED" as const;
  if (status === "checking") return "PAPER_CHECKING" as const;
  if (status === "approved") return "PAPER_ALREADY_APPROVED" as const;
  return null;
}

/** 39.1: a slot paper takes exactly one file per copied slot; others 1..3 files. */
export const paperFileCounts = (slots: readonly string[]) =>
  slots.length > 0 ? { min: slots.length, max: slots.length } : { min: 1, max: 3 };

type IssueWindow = { min: string; max: string; anchor: { kind: "embassy" | "request"; date: string } | null };
export type PaperUploadFacts = {
  stepId: string;
  stepKey: string;
  stepStatus: string;
  /** The step has a `submitted` attempt. */
  open: boolean;
  /** The student is active (not read-only). */
  active: boolean;
  config: unknown;
  /** status: the shared paperStatus (Legalized) or the derived one (Visa). */
  paper: { id: string; code: string; slots: string[]; status: string; reused: boolean };
  /** Visa `bank`: issueDateWindow with the anchor; null elsewhere. */
  issueDate: IssueWindow | null;
};

/** A paper's `upload` block on the review read (status table of 36.3). Display only; the action re-derives it. Pure. */
export function paperUploadBlock(f: PaperUploadFacts) {
  if (!f.active || !paperStepOpen(f.stepKey, f.stepStatus, f.open) || paperRefusal(f.paper.status, f.paper.reused)) return null;
  const bank = f.stepKey === "visa-papers" && f.paper.code === "bank";
  // The bank paper can't be dated without an anchor (as Approve).
  if (bank && !f.issueDate?.anchor) return null;
  const rules = evidenceStepRules(f.config);
  const count = paperFileCounts(f.paper.slots);
  return {
    stepId: f.stepId,
    paperId: f.paper.id,
    slots: f.paper.slots,
    minFiles: count.min,
    maxFiles: count.max,
    formats: rules.formats,
    maxFileBytes: rules.maxFileBytes,
    issueDate: bank ? f.issueDate : null,
  };
}
