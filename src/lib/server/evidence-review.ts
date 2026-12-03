import "server-only";
import { z } from "zod";
import {
  anyDocumentReviewSchema,
  attemptStatuses,
  checkIdOf,
  reviewStatuses,
  sides,
  workflowStatuses,
  type AnyDocumentReview,
  type ReviewFile,
} from "@/features/students/types/review";
import {
  isReviewDocument,
  reviewDocuments,
  type ReviewDocumentId,
} from "@/features/students/review-documents";
import { papersOf } from "./evidence-review-papers";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { defaultR2, viewLink, type R2Reader } from "./r2";
import type { Staff } from "./staff";
import { runDb, type RunSql } from "./sql";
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
   */
  steps(
    studentId: number,
    taskKey: string,
    stepKeys: readonly string[],
  ): Promise<unknown[]>;
  /** The step's attempts, newest first, each with papers, files (storage keys) and reviews. */
  attempts(stepId: string): Promise<unknown[]>;
  /** Paper scope: the step's task_papers { id, code, requirement, config }. */
  papers(stepId: string): Promise<unknown[]>;
};

const sql = Prisma.sql;

export function sqlReviewReader(run: RunSql): ReviewReader {
  return {
    async student(studentId) {
      const [row] = await run(
        sql`SELECT u.id, u.name::text AS name FROM users u WHERE u.id = ${studentId}::int AND u.role = 'student'`,
      );
      return row ?? null;
    },
    async steps(studentId, taskKey, stepKeys) {
      return run(sql`
        SELECT s.id::text AS id, s.step_key AS key, s.status::text AS status, s.content, s.config,
          c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course,
          c.plan_snapshot->>'topik' AS level
        FROM student_journeys j
          JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
          JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id
          JOIN tasks t ON t.id = ct.task_id AND t.task_key = ${taskKey}
          JOIN task_steps s ON s.task_id = t.id AND s.step_key IN (${Prisma.join([...stepKeys])})
        WHERE j.student_id = ${studentId}::int AND j.status = 'active'
        ORDER BY s.sort_order, s.step_key`);
    },
    async papers(stepId) {
      return run(sql`
        SELECT p.id::text AS id, p.paper_code AS code, p.requirement::text AS requirement, p.config
        FROM task_papers p WHERE p.task_step_id = ${stepId}::uuid
        ORDER BY (p.config->>'order')::numeric NULLS LAST, p.paper_code`);
    },
    async attempts(stepId) {
      // Reviews follow carried_from_id back to the original attempt (07.1 carry-over).
      const rows = await run(sql`
        SELECT json_build_object(
          'id', a.id, 'attempt', a.attempt, 'status', a.status, 'submittedAt', a.submitted_at,
          'acknowledgments', a.acknowledgments,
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
                'reviewedAt', r.reviewed_at, 'carried', c.depth > 0, 'paperCode', tp.paper_code)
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
      side: z.enum(sides).nullish().transform((v) => v ?? null),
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
      slots: z.array(z.enum(sides)).nullish(),
    })
    .nullish(),
});

type FileRow = AttemptRow["files"][number];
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
 * The stage shown: `stage` when given; else the first submitted; else the first not completed
 * (a locked task shows Originals); the last only when every stage is completed.
 */
function pickStage(steps: StepRow[], stage: string | undefined) {
  if (stage !== undefined) return steps.find((s) => s.key === stage) ?? null;
  return (
    steps.find((s) => s.status === "submitted") ??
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
  documentId: ReviewDocumentId,
  deps: Deps,
  stage?: string,
): Promise<AnyDocumentReview | null> {
  const rawStudent = await deps.reader.student(studentId);
  if (!rawStudent) return null;
  const student = z
    .object({ id: z.number().int(), name: z.string() })
    .parse(rawStudent);
  const { taskKey, stepKeys } = reviewDocuments[documentId];
  const steps = z
    .array(stepRow)
    .parse(await deps.reader.steps(studentId, taskKey, stepKeys));
  const fill = (t: z.infer<typeof text>) =>
    steps.length > 0 ? fillPlaceholders(steps[0])(t) : t;

  if (stepKeys.length === 1) {
    const step = steps[0];
    if (!step) return { student, scope: "attempt", step: null };
    const attempts = z
      .array(attemptRow)
      .parse(await deps.reader.attempts(step.id));
    return anyDocumentReviewSchema.parse({
      student,
      scope: "attempt",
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
  if (!step) return { student, scope: "paper", stages, step: null };
  const [attempts, papers] = await Promise.all([
    deps.reader.attempts(step.id).then((r) => z.array(attemptRow).parse(r)),
    deps.reader.papers(step.id).then((r) => z.array(paperRow).parse(r)),
  ]);
  return anyDocumentReviewSchema.parse({
    student,
    scope: "paper",
    stages,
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
      papers: papersOf(papers, attempts),
      attempts: await signAttempts(attempts, deps),
    },
  });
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
  if (!studentId.success || !isReviewDocument(documentId) || !stageKey.success)
    return notFound();
  try {
    const review = await readDocumentReview(
      studentId.data,
      documentId,
      { reader, r2, logError },
      stageKey.data,
    );
    return review ? Response.json(review, { headers }) : notFound();
  } catch (error) {
    logError(`review.read_failed student=${studentId.data}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
