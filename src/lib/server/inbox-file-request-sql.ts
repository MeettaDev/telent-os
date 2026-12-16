import "server-only";
import { z } from "zod";
import { attemptStatuses, reviewStatuses, type PaperStatus } from "@/features/students/types/review";
import { parseStages } from "@/shared/checklist/status";
import { yangonDate } from "./consultation-slots";
import { isoTimestamp } from "./evidence-review";
import { Prisma } from "./generated/prisma/client";
import { REPLACEMENT_REVIEW } from "./plan-confirmation-papers";
import type { FileRequestStore, FileRows, StepAttempt } from "./inbox-file-request-rules";
import type { RunSql, Transact } from "./sql";
import { assertStudentActive } from "./student-active";
import { deriveVisa, loadVisaFacts, type VisaAttempt } from "./visa-papers";

// Ask for a file (13.4): the SQL behind FileRequestStore (the rule's rows, the journey lock, the
// due-date writes).

const sql = Prisma.sql;
const lockJourney = (studentId: number) => sql`
  SELECT j.id FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
  WHERE j.student_id = ${studentId}::int AND j.status = 'active' FOR UPDATE OF j`;

const headerRow = z.object({
  studentActive: z.boolean(),
  journeyId: z.string().nullable(),
  currentStage: z.string().nullable(),
  checklistId: z.string().nullable(),
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
  program_min_topik: z.number().nullable(),
  route_min_topik: z.number().nullable(),
  /** 35.5: the checklist's stages snapshot (NULL = the six built-ins). */
  stages: z.unknown(),
});
const iso = z.date().nullable().transform((d) => d?.toISOString() ?? null);
const taskRow = z.object({ id: z.string(), taskKey: z.string(), stage: z.string(), status: z.string(), title: z.unknown(), prerequisites: z.unknown() });
const stepRow = z.object({
  id: z.string(),
  taskId: z.string(),
  stepKey: z.string(),
  kind: z.string(),
  status: z.string(),
  dueAt: iso,
  title: z.unknown(),
  opensAt: z.string().nullable(),
  prerequisites: z.unknown(),
});
const paperRow = z.object({ id: z.string(), stepId: z.string(), taskId: z.string(), code: z.string(), requirement: z.string(), config: z.unknown() });
const attemptRow = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(attemptStatuses),
  submittedAt: isoTimestamp,
  papers: z.array(z.string()).default([]),
  reviews: z.array(z.object({ status: z.enum(reviewStatuses), paperCode: z.string().nullish().transform((v) => v ?? null) })),
});

/**
 * Every attempt of these steps, newest first per step, as the rule reads it: the fields of
 * evidence-review's sqlReviewReader.attempts, reviews following carried_from_id back to the
 * original attempt (07.1 carry-over) the same way. One statement for the whole checklist, so the
 * journey lock in `locked` is not held across one query per step.
 */
export async function stepAttempts(run: RunSql, stepIds: string[]): Promise<Map<string, z.infer<typeof attemptRow>[]>> {
  if (stepIds.length === 0) return new Map();
  const rows = await run(sql`
    SELECT a.task_step_id::text AS "stepId", json_build_object(
      'id', a.id, 'attempt', a.attempt, 'status', a.status, 'submittedAt', a.submitted_at,
      'papers', COALESCE((SELECT json_agg(tp.paper_code ORDER BY (tp.config->>'order')::numeric
          NULLS LAST, tp.paper_code)
        FROM submission_papers sp JOIN task_papers tp ON tp.id = sp.paper_id
        WHERE sp.submission_id = a.id), '[]'::json),
      'reviews', COALESCE((WITH RECURSIVE chain(id, depth) AS (
          SELECT a.id, 0
          UNION ALL
          SELECT s.carried_from_id, c.depth + 1 FROM chain c JOIN submission s ON s.id = c.id
          WHERE s.carried_from_id IS NOT NULL AND c.depth < 20)
        SELECT json_agg(json_build_object('status', r.status, 'paperCode', tp.paper_code)
          ORDER BY c.depth DESC, r.sequence)
        FROM chain c JOIN submission_reviews r ON r.submission_id = c.id
          JOIN users u ON u.id = r.reviewer_id
          LEFT JOIN task_papers tp ON tp.id = r.paper_id
        WHERE NOT ${REPLACEMENT_REVIEW}), '[]'::json)) AS attempt
    FROM submission a WHERE a.task_step_id IN (${Prisma.join(stepIds.map((id) => sql`${id}::uuid`))})
    ORDER BY a.task_step_id, a.attempt DESC`);
  const parsed = z.array(z.object({ stepId: z.string(), attempt: attemptRow })).parse(rows);
  return new Map([...Map.groupBy(parsed, (r) => r.stepId)].map(([stepId, list]) => [stepId, list.map((r) => r.attempt)]));
}

/** The rule's rows for a student; null when the id is not a student. Statements run one by one (a transaction client too). */
async function readRows(run: RunSql, studentId: number, today: string): Promise<FileRows | null> {
  const [raw] = await run(sql`
    SELECT (u."deactivatedAt" IS NULL) AS "studentActive",
      j.id AS "journeyId", COALESCE(j.current_stage_key, j.current_stage::text) AS "currentStage",
      c.id::text AS "checklistId", c.stages,
      c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course,
      c.plan_snapshot->>'topik' AS level,
      up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik
    FROM users u
      LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
      LEFT JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
      LEFT JOIN university_programs up ON up.id = c.university_program_id
      LEFT JOIN routes ro ON ro.id = c.route_id
    WHERE u.id = ${studentId}::int AND u.role = 'student'`);
  if (!raw) return null;
  const h = headerRow.parse(raw);
  const { stages, ...plan } = h;
  const base = { today, studentActive: h.studentActive, currentStage: h.currentStage, plan };
  if (!h.journeyId || !h.checklistId) return { ...base, checklist: null };
  const member = sql`ct.checklist_id = ${h.checklistId}::uuid AND ct.journey_id = ${h.journeyId}`;
  // 35.5: effective stage keys, sorted by the checklist's order (stable over sort order and key).
  const order = parseStages(stages).map((s) => s.key);
  // A stage outside the order sorts last, like the other readers.
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  const tasks = z
    .array(taskRow)
    .parse(
      await run(sql`
        SELECT t.id::text AS id, t.task_key AS "taskKey", COALESCE(t.stage_key, t.stage::text) AS stage,
          t.status::text AS status, t.content->'title' AS title, t.prerequisites
        FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.journey_id = ct.journey_id
        WHERE ${member} ORDER BY t.sort_order, t.task_key`),
    )
    .toSorted((a, b) => rank(a.stage) - rank(b.stage));
  const steps = z.array(stepRow).parse(
    await run(sql`
      SELECT s.id::text AS id, s.task_id::text AS "taskId", s.step_key AS "stepKey", s.kind::text AS kind,
        s.status::text AS status,
        s.due_at AS "dueAt", s.content->'title' AS title, s.config->>'opensAt' AS "opensAt", s.prerequisites
      FROM task_steps s JOIN student_checklist_tasks ct ON ct.task_id = s.task_id
      WHERE ${member} ORDER BY s.task_id, s.sort_order, s.step_key`),
  );
  const papers = z.array(paperRow).parse(
    await run(sql`
      SELECT p.id::text AS id, p.task_step_id::text AS "stepId", p.task_id::text AS "taskId", p.paper_code AS code,
        p.requirement::text AS requirement, p.config
      FROM task_papers p JOIN student_checklist_tasks ct ON ct.task_id = p.task_id
      WHERE ${member}
      ORDER BY p.task_step_id, (p.config->>'order')::numeric NULLS LAST, p.paper_code`),
  );
  const [session] = z.array(z.object({ testDate: z.string(), scoreReleaseOn: z.string() })).parse(
    await run(sql`
      SELECT ts.test_date::text AS "testDate", ts.score_release_on::text AS "scoreReleaseOn"
      FROM step_records r JOIN topik_sessions ts ON ts.id::text = r.details->>'sessionId'
      WHERE r.journey_id = ${h.journeyId} AND r.kind = 'topik_registration'
      ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1`),
  );

  // Attempts only where a paper can be open (locked steps are reported as locked), in one query.
  const lockedTasks = new Set(tasks.filter((t) => t.status === "locked").map((t) => t.id));
  const open = steps.filter(
    (step) =>
      (step.kind === "upload" || papers.some((p) => p.stepId === step.id)) &&
      step.status !== "locked" &&
      !lockedTasks.has(step.taskId),
  );
  const byStep = await stepAttempts(run, open.map((s) => s.id));
  const attempts: Record<string, StepAttempt[]> = {};
  const derived: Record<string, Record<string, PaperStatus>> = {};
  for (const step of open) {
    const rows = byStep.get(step.id) ?? [];
    attempts[step.id] = rows;
    if (step.stepKey !== "visa-papers") continue;
    // Same derivation as the review read (evidence-review.ts datedPapers).
    const history: VisaAttempt[] = rows.map((a) => ({
      ...a,
      reviews: a.reviews.flatMap((r) => (r.paperCode ? [{ paperCode: r.paperCode, status: r.status }] : [])),
    }));
    const facts = await loadVisaFacts(run, { journeyId: h.journeyId, checklistId: h.checklistId, stepId: step.id }, history);
    const visa = deriveVisa(papers.filter((p) => p.stepId === step.id), history, facts, step.status === "completed");
    derived[step.id] = Object.fromEntries([...visa].map(([code, d]) => [code, d.status]));
  }
  return { ...base, checklist: { tasks, steps, papers, session: session ?? null, attempts, derived } };
}

export const sqlFileRequestStore = (run: RunSql, transact: Transact, now: () => number = Date.now): FileRequestStore => ({
  read: (studentId) => readRows(run, studentId, yangonDate(now())),
  locked: (studentId, fn) =>
    transact(async (tx) => {
      const locked = await tx(lockJourney(studentId));
      const rows = locked.length > 0 ? await readRows(tx, studentId, yangonDate(now())) : null;
      return fn(rows, async (stepId, dueAt) => {
        await tx(sql`UPDATE task_steps SET due_at = ${dueAt}::timestamptz WHERE id = ${stepId}::uuid`);
      });
    }),
  restoreDue: (studentId, stepId, expected, previous, options) =>
    transact(async (tx) => {
      await tx(lockJourney(studentId));
      if (options?.refuseDeactivated) await assertStudentActive(tx, studentId);
      const rows = await tx(sql`
        UPDATE task_steps s SET due_at = ${previous}::timestamptz
        FROM student_checklist_tasks ct JOIN student_journeys j
          ON j.id = ct.journey_id AND j.active_checklist_id = ct.checklist_id
        WHERE s.id = ${stepId}::uuid AND ct.task_id = s.task_id AND j.student_id = ${studentId}::int
          AND j.status = 'active' AND s.due_at = ${expected}::timestamptz
        RETURNING s.id`);
      return rows.length > 0;
    }),
});
