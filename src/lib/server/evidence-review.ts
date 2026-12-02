import "server-only";
import { z } from "zod";
import {
  attemptStatuses,
  checkIdOf,
  documentReviewSchema,
  reviewStatuses,
  workflowStatuses,
  type DocumentReview,
  type ReviewFile,
} from "@/features/students/types/review";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { defaultR2, viewLink, type R2Reader } from "./r2";
import type { Staff } from "./staff";
import { runDb, type RunSql } from "./sql";

// 07.2 document review read (staff session): the active checklist's document step, its attempts
// newest first with signed view links, and every decision (staff note included: staff only).

/** Reviewable documents: Passport now; 08–11 add theirs. */
export const reviewDocuments = {
  passport: { taskKey: "passport-copy", stepKey: "passport-copy:upload" },
} as const;
export type ReviewDocumentId = keyof typeof reviewDocuments;
export const isReviewDocument = (id: string): id is ReviewDocumentId =>
  Object.hasOwn(reviewDocuments, id);
export const reviewStepKeys: readonly string[] = Object.values(
  reviewDocuments,
).map((d) => d.stepKey);

export type GetStaff = () => Promise<Pick<Staff, "userId"> | null>;
export type LogError = (line: string, error: unknown) => void;

export type ReviewReader = {
  /** { id, name } of a student (role student), or null. */
  student(studentId: number): Promise<unknown>;
  /** { id, status, content } of the document step on the active checklist, or null. */
  step(studentId: number, taskKey: string, stepKey: string): Promise<unknown>;
  /** The step's attempts, newest first, each with files (storage keys) and reviews. */
  attempts(stepId: string): Promise<unknown[]>;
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
    async step(studentId, taskKey, stepKey) {
      const [row] = await run(sql`
        SELECT s.id::text AS id, s.status::text AS status, s.content
        FROM student_journeys j
          JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id
          JOIN tasks t ON t.id = ct.task_id AND t.task_key = ${taskKey}
          JOIN task_steps s ON s.task_id = t.id AND s.step_key = ${stepKey}
        WHERE j.student_id = ${studentId}::int AND j.status = 'active'`);
      return row ?? null;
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
          'files', COALESCE((SELECT json_agg(json_build_object('id', e.id, 'name', e.name,
              'mimeType', e.mime_type, 'sizeBytes', e.size_bytes, 'storageKey', e.storage_key)
              ORDER BY f.sort_order)
            FROM submission_file f
              JOIN evidence_files e ON e.id = f.evidence_file_id AND e.journey_id = f.journey_id
            WHERE f.submission_id = a.id), '[]'::json),
          'reviews', COALESCE((WITH RECURSIVE chain(id, depth) AS (
              SELECT a.id, 0
              UNION ALL
              SELECT s.carried_from_id, c.depth + 1 FROM chain c JOIN submission s ON s.id = c.id
              WHERE s.carried_from_id IS NOT NULL AND c.depth < 20)
            SELECT json_agg(json_build_object('id', r.id, 'sequence', r.sequence, 'status', r.status,
                'checks', r.checks, 'reasons', r.reasons, 'feedback', r.feedback,
                'staffNote', r.staff_note, 'reviewerId', u.id, 'reviewerName', u.name,
                'reviewedAt', r.reviewed_at, 'carried', c.depth > 0)
              ORDER BY c.depth DESC, r.sequence)
            FROM chain c JOIN submission_reviews r ON r.submission_id = c.id
              JOIN users u ON u.id = r.reviewer_id), '[]'::json)) AS attempt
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
const text = z.object({ en: z.string(), mm: z.string().default("") });

const stepRow = z.object({
  id: z.string(),
  status: z.enum(workflowStatuses),
  content: z.object({
    title: text,
    guidance: z.array(text).default([]),
  }),
});

const attemptRow = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(attemptStatuses),
  submittedAt: isoTimestamp,
  acknowledgments: z.array(z.string()),
  carriedFrom: z.object({ attempt: z.number().int() }).nullable(),
  expectedSequence: z.coerce.number().int(),
  files: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      mimeType: z.string(),
      sizeBytes: z.coerce.number().int(),
      storageKey: z.string(),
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
      })
      .transform(({ reviewerId, reviewerName, ...r }) => ({
        ...r,
        reviewer: { id: reviewerId, name: reviewerName },
      })),
  ),
});

type FileRow = z.infer<typeof attemptRow>["files"][number];

const signFile = async (
  { storageKey, ...file }: FileRow,
  r2: () => R2Reader,
  logError: LogError,
): Promise<ReviewFile> => ({
  ...file,
  ...(await viewLink(file.id, storageKey, file.mimeType, r2, logError)),
});

/** The review page's read model; null when the student is unknown. */
export async function readDocumentReview(
  studentId: number,
  documentId: ReviewDocumentId,
  deps: { reader: ReviewReader; r2: () => R2Reader; logError: LogError },
): Promise<DocumentReview | null> {
  const rawStudent = await deps.reader.student(studentId);
  if (!rawStudent) return null;
  const student = z
    .object({ id: z.number().int(), name: z.string() })
    .parse(rawStudent);
  const { taskKey, stepKey } = reviewDocuments[documentId];
  const rawStep = await deps.reader.step(studentId, taskKey, stepKey);
  if (!rawStep) return { student, step: null };
  const step = stepRow.parse(rawStep);
  const attempts = z
    .array(attemptRow)
    .parse(await deps.reader.attempts(step.id));
  return documentReviewSchema.parse({
    student,
    step: {
      id: step.id,
      status: step.status,
      title: step.content.title,
      checks: step.content.guidance.map((label, i) => ({
        id: checkIdOf(i),
        label,
      })),
      attempts: await Promise.all(
        attempts.map(async (a) => ({
          ...a,
          files: await Promise.all(
            a.files.map((f) => signFile(f, deps.r2, deps.logError)),
          ),
        })),
      ),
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

export const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/** GET /api/students/[id]/review/[document] → DocumentReview; 401 without staff, 404 bad id, document or non-student. */
export async function documentReviewResponse(
  id: string,
  documentId: string,
  {
    getStaff,
    reader = sqlReviewReader(runDb),
    r2 = defaultR2,
    logError = defaultLogError,
  }: {
    getStaff: GetStaff;
    reader?: ReviewReader;
    r2?: () => R2Reader;
    logError?: LogError;
  },
): Promise<Response> {
  if (!(await getStaff()))
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success || !isReviewDocument(documentId)) return notFound();
  try {
    const review = await readDocumentReview(studentId.data, documentId, {
      reader,
      r2,
      logError,
    });
    return review ? Response.json(review, { headers }) : notFound();
  } catch (error) {
    logError(`review.read_failed student=${studentId.data}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}
