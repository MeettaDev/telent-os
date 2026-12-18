import "server-only";
import { z } from "zod";
import {
  anyDocumentReviewSchema,
  attemptStatuses,
  checkIdOf,
  reviewStatuses,
  slotIdSchema,
  workflowStatuses,
  type AnyDocumentReview,
  type ReviewFile,
} from "@/features/students/types/review";
import {
  isDecidable,
  isReviewDocument,
  reviewDocuments,
  staffItemDocumentId,
  staffItemStepKey,
  type ReviewDocumentId,
} from "@/features/students/review-documents";
import { yangonToday } from "@/shared/checklist/status";
import { papersOf, studentPaperStatus } from "./evidence-review-papers";
import { readReviewSide } from "./review-side";
import {
  anchorDateOf,
  deriveVisa,
  issueDateWindow,
  loadVisaFacts,
  reuseLabelOf,
  type VisaAttempt,
  type VisaFacts,
} from "./visa-papers";
import { Prisma } from "./generated/prisma/client";
import { REPLACEMENT_REVIEW } from "./plan-confirmation-papers";
import { prop } from "./pg-errors";
import { defaultR2, viewLink, type R2Reader } from "./r2";
import type { Staff } from "./staff";
import { runDb, type RunSql } from "./sql";
import {
  paperUploadBlock,
  readReviewUploadFacts,
  reviewUploadBlock,
  staffPaperUploadStep,
} from "./staff-upload-steps";
import { fillPlaceholders } from "./student-checklist";

// Document review read (staff session): the active checklist's document step, its attempts newest
// first with signed view links, and every decision (staff note included: staff only). Attempt
// scope (07.2) and paper scope (08.3: Legalized stages, per-paper status, files by side).

export {
  isReviewDocument,
  reviewDocuments,
  reviewStepKeys,
  type ReviewDocumentId,
} from "@/features/students/review-documents";

export type GetStaff = () => Promise<Pick<Staff, "userId"> | null>;
export type LogError = (line: string, error: unknown) => void;

export type ReviewReader = {
  /** { id, name } of a student (role student), or null. */
  student(studentId: number): Promise<unknown>;
  /**
   * The task's review steps on the active checklist in stage order: { id, key, status, content,
   * config, school, course, level } (the last three from the checklist's plan snapshot).
   * 35.4: taskKey null = a staff-added upload step, read by its key (any task, kind upload).
   */
  steps(
    studentId: number,
    taskKey: string | null,
    stepKeys: readonly string[],
  ): Promise<unknown[]>;
  /** The step's attempts, newest first, each with papers, files (storage keys) and reviews. */
  attempts(stepId: string): Promise<unknown[]>;
  /** Paper scope: the step's task_papers { id, code, requirement, config, live, liveGuide } (39.1: the published template row's guide). */
  papers(stepId: string): Promise<unknown[]>;
  /** 09.0: the side box raw shape (reviewSideSchema), or null when the page has none. */
  side(studentId: number, documentId: ReviewDocumentId): Promise<unknown>;
  /** 09.0 visa papers: the reuse derivation's facts for the student's active checklist. */
  visaFacts(
    studentId: number,
    stepId: string,
    attempts: readonly VisaAttempt[],
  ): Promise<VisaFacts | null>;
  /** Today in Asia/Yangon. */
  today(): string;
  /** 36.1: the staff upload's facts for this review page (staff-upload-steps), or null. */
  upload(studentId: number, documentId: string): Promise<unknown>;
  /** 36.3: a paper step's { active, taskKey, kind, completion, config } (paperUploadFacts), or null. */
  paperUpload(studentId: number, stepId: string): Promise<unknown>;
  /** 36.3: the Bank balance page header's 28.3 upload (LongTermUpload), or null when closed or read-only. */
  bankUpload(studentId: number): Promise<unknown>;
};

const sql = Prisma.sql;

export function sqlReviewReader(run: RunSql): ReviewReader {
  return {
    side: (studentId, documentId) => readReviewSide(run, studentId, documentId),
    async visaFacts(studentId, stepId, attempts) {
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId"
        FROM student_journeys j WHERE j.student_id = ${studentId}::int AND j.status = 'active'
          AND j.active_checklist_id IS NOT NULL`);
      if (!row) return null;
      const at = z.object({ journeyId: z.string(), checklistId: z.string() }).parse(row);
      return loadVisaFacts(run, { ...at, stepId }, attempts);
    },
    today: () => yangonToday(),
    upload: (studentId, documentId) => readReviewUploadFacts(run, studentId, documentId),
    async paperUpload(studentId, stepId) {
      const [row] = await run(sql`
        SELECT u."deactivatedAt" IS NULL AS active, t.task_key AS "taskKey", s.step_key AS "stepKey",
          s.kind::text AS kind, s.completion::text AS completion, s.config
        FROM task_steps s JOIN tasks t ON t.id = s.task_id
          JOIN student_journeys j ON j.id = t.journey_id AND j.status = 'active'
          JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE s.id = ${stepId}::uuid AND j.student_id = ${studentId}::int`);
      return row ?? null;
    },
    async bankUpload(studentId) {
      const [j] = await run(sql`
        SELECT j.active_checklist_id::text AS "checklistId"
        FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student' AND u."deactivatedAt" IS NULL
        WHERE j.student_id = ${studentId}::int AND j.status = 'active' AND j.active_checklist_id IS NOT NULL`);
      if (!j) return null;
      // Loaded here: long-term-uploads imports this module (isoTimestamp).
      const { readUploadTarget } = await import("./long-term-uploads");
      const t = await readUploadTarget(run, z.object({ checklistId: z.string() }).parse(j).checklistId, "bank-balance:upload");
      if (!t || !["current", "changes_requested", "submitted"].includes(t.status)) return null;
      return {
        stepId: t.stepId, status: t.status, formats: t.formats, maxFileBytes: t.maxFileBytes, waiting: t.waiting,
        papers: t.papers.map(({ id, code, title, required }) => ({ id, code, title, required })),
      };
    },
    async student(studentId) {
      const [row] = await run(
        sql`SELECT u.id, u.name::text AS name FROM users u WHERE u.id = ${studentId}::int AND u.role = 'student'`,
      );
      return row ?? null;
    },
    async steps(studentId, taskKey, stepKeys) {
      return run(sql`
        SELECT s.id::text AS id, s.step_key AS key, s.status::text AS status, s.content, s.config,
          EXISTS (SELECT 1 FROM submission a WHERE a.task_step_id = s.id AND a.status = 'submitted')
            AS open,
          c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course,
          c.plan_snapshot->>'topik' AS level
        FROM student_journeys j
          JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
          JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id
          JOIN tasks t ON t.id = ct.task_id
            AND ${taskKey === null ? sql`true` : sql`t.task_key = ${taskKey}`}
          JOIN task_steps s ON s.task_id = t.id AND s.step_key IN (${Prisma.join([...stepKeys])})
            ${taskKey === null ? sql`AND s.kind = 'upload'` : sql``}
        WHERE j.student_id = ${studentId}::int AND j.status = 'active'
        ORDER BY s.sort_order, s.step_key`);
    },
    async papers(stepId) {
      // 39.1 (L3, L4): the live published paper row by step key + paper code (never the draft).
      return run(sql`
        SELECT p.id::text AS id, p.paper_code AS code, p.requirement::text AS requirement, p.config,
          pt.step_key IS NOT NULL AS live, pt.config->'guide' AS "liveGuide"
        FROM task_papers p JOIN task_steps s ON s.id = p.task_step_id
          LEFT JOIN task_papers_template pt ON pt.step_key = s.step_key AND pt.paper_code = p.paper_code
        WHERE p.task_step_id = ${stepId}::uuid
        ORDER BY (p.config->>'order')::numeric NULLS LAST, p.paper_code`);
    },
    async attempts(stepId) {
      // Reviews follow carried_from_id back to the original attempt (07.1 carry-over).
      const rows = await run(sql`
        SELECT json_build_object(
          'id', a.id, 'attempt', a.attempt, 'status', a.status, 'submittedAt', a.submitted_at,
          'acknowledgments', a.acknowledgments,
          'submittedBy', (SELECT json_build_object('role', CASE WHEN su.role IN ('admin', 'super_admin')
              THEN 'staff' ELSE 'student' END, 'name', su.name) FROM users su WHERE su.id = a.submitted_by),
          'replaced', COALESCE((WITH RECURSIVE chain(id, depth) AS (
              SELECT a.id, 0
              UNION ALL
              SELECT o.carried_from_id, c.depth + 1 FROM chain c JOIN submission o ON o.id = c.id
              WHERE o.carried_from_id IS NOT NULL AND c.depth < 50)
            -- 28.3 (mobile chainCte): the closing review, the newest of the nearest chain member with reviews.
            SELECT ${REPLACEMENT_REVIEW} FROM chain c JOIN submission_reviews r ON r.submission_id = c.id
            ORDER BY c.depth, r.sequence DESC LIMIT 1), false),
          'carriedFrom', (SELECT json_build_object('attempt', o.attempt) FROM submission o
            WHERE o.id = a.carried_from_id),
          'expectedSequence', (SELECT count(*) FROM submission_reviews r WHERE r.submission_id = a.id),
          'papers', COALESCE((SELECT json_agg(tp.paper_code ORDER BY (tp.config->>'order')::numeric
              NULLS LAST, tp.paper_code)
            FROM submission_papers sp JOIN task_papers tp ON tp.id = sp.paper_id
            WHERE sp.submission_id = a.id), '[]'::json),
          'files', COALESCE((SELECT json_agg(json_build_object('id', e.id, 'name', e.name,
              'mimeType', e.mime_type, 'sizeBytes', e.size_bytes, 'storageKey', e.storage_key,
              'paperCode', tp.paper_code, 'side', fp.side)
              ORDER BY f.sort_order)
            FROM submission_file f
              JOIN evidence_files e ON e.id = f.evidence_file_id AND e.journey_id = f.journey_id
              LEFT JOIN submission_file_paper fp ON fp.submission_file_id = f.id
              LEFT JOIN task_papers tp ON tp.id = fp.paper_id
            WHERE f.submission_id = a.id), '[]'::json),
          'reviews', COALESCE((WITH RECURSIVE chain(id, depth) AS (
              SELECT a.id, 0
              UNION ALL
              SELECT s.carried_from_id, c.depth + 1 FROM chain c JOIN submission s ON s.id = c.id
              WHERE s.carried_from_id IS NOT NULL AND c.depth < 20)
            SELECT json_agg(json_build_object('id', r.id, 'sequence', r.sequence, 'status', r.status,
                'checks', r.checks, 'reasons', r.reasons, 'feedback', r.feedback,
                'staffNote', r.staff_note, 'reviewerId', u.id, 'reviewerName', u.name,
                'reviewedAt', r.reviewed_at, 'carried', c.depth > 0, 'paperCode', tp.paper_code,
                'replacement', ${REPLACEMENT_REVIEW})
              ORDER BY c.depth DESC, r.sequence)
            FROM chain c JOIN submission_reviews r ON r.submission_id = c.id
              JOIN users u ON u.id = r.reviewer_id
              LEFT JOIN task_papers tp ON tp.id = r.paper_id), '[]'::json)) AS attempt
        FROM submission a WHERE a.task_step_id = ${stepId}::uuid
        ORDER BY a.attempt DESC`);
      return z
        .array(z.object({ attempt: z.unknown() }))
        .parse(rows)
        .map((r) => r.attempt);
    },
  };
}

/** A timestamp from SQL (Date, or a json string) as an ISO string. */
export const isoTimestamp = z
  .union([z.string(), z.date()])
  .transform((d) => new Date(d).toISOString());
const text = z.object({
  en: z.string(),
  mm: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
});
/** Myanmar falls back to English. */
const bothLanguages = (t: { en: string; mm: string }) => ({
  en: t.en,
  mm: t.mm || t.en,
});

const stepRow = z.object({
  id: z.string(),
  key: z.string(),
  status: z.enum(workflowStatuses),
  /** The step has a `submitted` attempt (08.4: one per paper, any stage status). */
  open: z.boolean().default(false),
  content: z.object({
    title: text,
    guidance: z.array(text).default([]),
  }),
  config: z
    .object({
      /** Paper scope: the stage's check lines (English only today, or { en, mm }). */
      preparationChecks: z
        .array(
          z.object({
            id: z.string(),
            label: z.union([z.string().transform((en) => ({ en, mm: "" })), text]),
          }),
        )
        .default([]),
    })
    .nullish()
    .transform((c) => c ?? { preparationChecks: [] }),
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
});
type StepRow = z.infer<typeof stepRow>;

const attemptRow = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(attemptStatuses),
  submittedAt: isoTimestamp,
  acknowledgments: z.array(z.string()),
  /** 28.3: who sent it (a staff upload shows "Uploaded by {name}"). */
  submittedBy: z.object({ role: z.enum(["student", "staff"]), name: z.string() }),
  /** 28.3: closed by a staff upload over it (REPLACEMENT_REVIEW is its last review). */
  replaced: z.boolean(),
  carriedFrom: z.object({ attempt: z.number().int() }).nullable(),
  expectedSequence: z.coerce.number().int(),
  papers: z.array(z.string()).default([]),
  files: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      mimeType: z.string(),
      sizeBytes: z.coerce.number().int(),
      storageKey: z.string(),
      paperCode: z.string().nullish().transform((v) => v ?? null),
      side: slotIdSchema.nullish().transform((v) => v ?? null),
    }),
  ),
  reviews: z.array(
    z
      .object({
        id: z.string(),
        sequence: z.number().int(),
        status: z.enum(reviewStatuses),
        checks: z.record(z.string(), z.enum(["ok", "fix"])),
        reasons: z.array(z.string()),
        feedback: z.string().nullable(),
        staffNote: z.string().nullable(),
        reviewerId: z.number().int(),
        reviewerName: z.string(),
        reviewedAt: isoTimestamp,
        carried: z.boolean(),
        paperCode: z.string().nullish().transform((v) => v ?? null),
        /** 28.3: a replacement review; kept in the history, left out of the paper status. */
        replacement: z.boolean().default(false),
      })
      .transform(({ reviewerId, reviewerName, ...r }) => ({
        ...r,
        reviewer: { id: reviewerId, name: reviewerName },
      })),
  ),
});
type AttemptRow = z.infer<typeof attemptRow>;

const paperRow = z.object({
  id: z.string(),
  code: z.string(),
  requirement: z.string(),
  config: z
    .object({
      title: z
        .object({ en: z.string().nullish(), mm: z.string().nullish() })
        .nullish(),
      group: z.string().nullish(),
      order: z.number().nullish(),
      // 39.1 (L2b): unreadable slots fail the read, never show as "no sides".
      slots: z.array(slotIdSchema).nullish(),
      guide: z.unknown().optional(),
      preparationChecks: z.unknown().optional(),
    })
    .nullish(),
  /** 39.1 (L3, L4): the published task_papers_template row exists (its guide is then the only source of side names). */
  live: z.boolean().default(false),
  liveGuide: z.unknown().optional(),
});

type FileRow = AttemptRow["files"][number];
/** 35.4: a staff-added upload's review page ("item-<stepKey>", review-documents.ts). */
type StaffItemDocument = { stepKey: string };
type Deps = { reader: ReviewReader; r2: () => R2Reader; logError: LogError };

const signFile = async (
  { storageKey, ...file }: FileRow,
  r2: () => R2Reader,
  logError: LogError,
): Promise<ReviewFile> => ({
  ...file,
  ...(await viewLink(file.id, storageKey, file.mimeType, r2, logError)),
});

const signAttempts = (attempts: AttemptRow[], deps: Deps) =>
  Promise.all(
    attempts.map(async (a) => ({
      ...a,
      files: await Promise.all(
        a.files.map((f) => signFile(f, deps.r2, deps.logError)),
      ),
    })),
  );

/**
 * The stage shown: `stage` when given; else the first with an open attempt (08.4: read from the
 * attempts, not the step status); else the first not completed (a locked task shows Originals);
 * the last only when every stage is completed.
 */
function pickStage(steps: StepRow[], stage: string | undefined) {
  if (stage !== undefined) return steps.find((s) => s.key === stage) ?? null;
  return (
    steps.find((s) => s.open) ??
    steps.find((s) => s.status !== "completed") ??
    steps.at(-1) ??
    null
  );
}

/**
 * The review page's read model; null when the student is unknown, or `stage` (paper scope: a step
 * key of the task) isn't one of its steps.
 */
export async function readDocumentReview(
  studentId: number,
  documentId: ReviewDocumentId | StaffItemDocument,
  deps: Deps,
  stage?: string,
): Promise<AnyDocumentReview | null> {
  const rawStudent = await deps.reader.student(studentId);
  if (!rawStudent) return null;
  const student = z
    .object({ id: z.number().int(), name: z.string() })
    .parse(rawStudent);
  // 35.4: a staff-added upload: one attempt-scope step read by its key, no side box, decided here.
  const item = typeof documentId === "object";
  const { taskKey, stepKeys, scope }: { taskKey: string | null; stepKeys: readonly string[]; scope: "attempt" | "paper" } =
    item ? { taskKey: null, stepKeys: [documentId.stepKey], scope: "attempt" } : reviewDocuments[documentId];
  const decide = item || isDecidable(documentId);
  const side = item ? null : await deps.reader.side(studentId, documentId);
  const steps = z
    .array(stepRow)
    .parse(await deps.reader.steps(studentId, taskKey, stepKeys));
  if (item && steps.length === 0) return null;
  const fill = (t: z.infer<typeof text>) =>
    steps.length > 0 ? fillPlaceholders(steps[0])(t) : t;

  if (scope === "attempt") {
    const step = steps[0];
    if (!step)
      return anyDocumentReviewSchema.parse({ student, scope: "attempt", step: null, decide, side });
    const attempts = z
      .array(attemptRow)
      .parse(await deps.reader.attempts(step.id));
    // 36.1: staff upload (staff route only); a decide:false page never has one.
    const uploadFacts = decide
      ? await deps.reader.upload(studentId, item ? staffItemDocumentId(documentId.stepKey) : documentId)
      : null;
    return anyDocumentReviewSchema.parse({
      student,
      scope: "attempt",
      decide,
      side,
      upload: uploadFacts ? reviewUploadBlock(uploadFacts) : null,
      step: {
        id: step.id,
        status: step.status,
        title: fill(step.content.title),
        checks: step.content.guidance.map((label, i) => ({
          id: checkIdOf(i),
          label: fill(label),
        })),
        attempts: await signAttempts(attempts, deps),
      },
    });
  }

  if (stage !== undefined && !steps.some((s) => s.key === stage)) return null;
  const stages = steps.map((s) => ({
    stepId: s.id,
    key: s.key,
    title: bothLanguages(fill(s.content.title)),
    status: s.status,
  }));
  const step = pickStage(steps, stage);
  if (!step)
    return anyDocumentReviewSchema.parse({ student, scope: "paper", stages, step: null, side });
  const [attempts, papers] = await Promise.all([
    deps.reader.attempts(step.id).then((r) => z.array(attemptRow).parse(r)),
    deps.reader.papers(step.id).then((r) => z.array(paperRow).parse(r)),
  ]);
  // 28.3: a paper's status skips replacement reviews (the history still shows them).
  const listed = papersOf(
    papers,
    attempts.map((a) => ({ ...a, reviews: a.reviews.filter((r) => !r.replacement) })),
  );
  const dated = await datedPapers(
    { studentId, stepKey: step.key, stepId: step.id, completed: step.status === "completed" },
    listed,
    attempts,
    deps.reader,
  );
  const shown = await withPaperUploads(studentId, step, dated, attempts, deps.reader);
  return anyDocumentReviewSchema.parse({
    student,
    scope: "paper",
    stages,
    side,
    bankUpload: documentId === "bank-balance" ? await deps.reader.bankUpload(studentId) : null,
    step: {
      id: step.id,
      key: step.key,
      status: step.status,
      title: bothLanguages(fill(step.content.title)),
      stageIndex: steps.indexOf(step) + 1,
      stageCount: steps.length,
      checks: step.config.preparationChecks.map((c) => ({
        id: c.id,
        label: bothLanguages(fill(c.label)),
      })),
      papers: shown,
      attempts: await signAttempts(attempts, deps),
    },
  });
}

type ListedPaper = ReturnType<typeof papersOf>[number];

/**
 * 09.0 on top of the 08 paper list: the issue-date window on the bank certificate (bank-balance) and
 * the visa `bank` paper, and on visa papers each paper's derived status with reuse and freshness
 * (shared/visa/reuse.ts, the same rule as the mobile send path).
 */
async function datedPapers(
  at: { studentId: number; stepKey: string; stepId: string; completed: boolean },
  listed: ListedPaper[],
  attempts: AttemptRow[],
  reader: ReviewReader,
): Promise<ListedPaper[]> {
  const today = reader.today();
  if (at.stepKey === "bank-balance:upload")
    return listed.map((p) =>
      p.code === "bank-certificate" ? { ...p, issueDate: issueDateWindow(today, null) } : p,
    );
  if (at.stepKey !== "visa-papers") return listed;
  const history: VisaAttempt[] = attempts.map((a) => ({
    id: a.id,
    attempt: a.attempt,
    status: a.status,
    papers: a.papers,
    reviews: a.reviews.flatMap((r) =>
      r.paperCode ? [{ paperCode: r.paperCode, status: r.status }] : [],
    ),
    submittedAt: a.submittedAt,
  }));
  const facts = await reader.visaFacts(at.studentId, at.stepId, history);
  if (!facts) return listed;
  const derived = deriveVisa(listed, history, facts, at.completed);
  const anchorDate = anchorDateOf(facts.anchor);
  return listed.map((p) => {
    const d = derived.get(p.code);
    if (!d) return p;
    const source = d.reusedFrom ? reuseLabelOf(d.reusedFrom.source) : null;
    return {
      ...p,
      status: d.status,
      reusedFrom: source,
      tooOld:
        d.renewal?.freshFrom && anchorDate
          ? { issuedOn: d.renewal.issuedOn, freshFrom: d.renewal.freshFrom, anchorDate }
          : null,
      issueDate: p.code === "bank" ? issueDateWindow(today, facts.anchor) : null,
    };
  });
}

const paperUploadFacts = z.object({
  active: z.boolean(),
  taskKey: z.string(),
  stepKey: z.string(),
  kind: z.string(),
  completion: z.string(),
  config: z.unknown(),
});

/**
 * 36.3: each paper's staff upload block (Legalized stages, Visa papers): the student's paper status
 * (Legalized: the shared paperStatus, Checking also after a Fix on a still-open send; Visa: the
 * derived status above) under the open rule. Display only; uploadPaperForStudent re-derives it.
 */
async function withPaperUploads(
  studentId: number,
  step: StepRow,
  listed: ListedPaper[],
  attempts: AttemptRow[],
  reader: ReviewReader,
): Promise<ListedPaper[]> {
  const raw = await reader.paperUpload(studentId, step.id);
  const facts = raw ? paperUploadFacts.parse({ stepKey: step.key, ...raw }) : null;
  if (!facts || !staffPaperUploadStep(facts)) return listed;
  const visa = step.key === "visa-papers";
  const history = attempts.map((a) => ({ ...a, reviews: a.reviews.filter((r) => !r.replacement) }));
  return listed.map((p) => ({
    ...p,
    upload: paperUploadBlock({
      stepId: step.id,
      stepKey: step.key,
      stepStatus: step.status,
      open: step.open,
      active: facts.active,
      config: facts.config,
      paper: {
        id: p.id,
        code: p.code,
        slots: p.slots,
        status: visa ? p.status : studentPaperStatus(p.code, history),
        reused: p.reusedFrom !== null,
      },
      issueDate: visa && p.code === "bank" ? p.issueDate : null,
    }),
  }));
}

const headers = { "Cache-Control": "no-store" };
const notFound = () =>
  Response.json({ error: "not_found" }, { status: 404, headers });
// users.id is a Postgres int4.
const studentIdParam = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .pipe(z.number().max(2147483647));

/** ?stage: a step key, or absent (an empty value counts as absent). */
const stageParam = z
  .string()
  .max(64)
  .regex(/^[a-z0-9:-]+$/)
  .optional();

export const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/**
 * GET /api/students/[id]/review/[document][?stage=<step key>] → AnyDocumentReview; 401 without
 * staff, 404 for a bad id, document, stage or non-student.
 */
export async function documentReviewResponse(
  id: string,
  documentId: string,
  {
    stage,
    getStaff,
    reader = sqlReviewReader(runDb),
    r2 = defaultR2,
    logError = defaultLogError,
  }: {
    /** Paper scope: the stage's step key. */
    stage?: string | null;
    getStaff: GetStaff;
    reader?: ReviewReader;
    r2?: () => R2Reader;
    logError?: LogError;
  },
): Promise<Response> {
  if (!(await getStaff()))
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  const stageKey = stageParam.safeParse(stage || undefined);
  const itemKey = staffItemStepKey(documentId);
  const target = isReviewDocument(documentId) ? documentId : itemKey ? { stepKey: itemKey } : null;
  if (!studentId.success || !target || !stageKey.success)
    return notFound();
  try {
    const review = await readDocumentReview(
      studentId.data,
      target,
      { reader, r2, logError },
      stageKey.data,
    );
    return review ? Response.json(review, { headers }) : notFound();
  } catch (error) {
    logError(`review.read_failed student=${studentId.data}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
