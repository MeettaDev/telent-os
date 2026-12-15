import "server-only";
import { z } from "zod";
import {
  attemptStatuses,
  reviewStatuses,
  workflowStatuses,
} from "@/features/students/types/review";
import { stageSchema } from "@/features/task-templates/schemas";
import { yangonToday } from "@/shared/checklist/status";
import type { Checklist, OutcomeOf, Stage, WorkflowStatus } from "./checklist-status";
import { isoTimestamp } from "./evidence-review";
import { Prisma } from "./generated/prisma/client";
import {
  PAPER_ATTEMPTS,
  paperAttemptSchema,
  type PaperAttempt,
} from "./plan-confirmation-papers";
import { dbTransact, type RunSql } from "./sql";
import { assertStudentActive } from "./student-active";
import { fillPlaceholders } from "./student-checklist";
import { checklistTopikTarget, latestRecord, outcomesOf } from "./step-records";
import { loadVisaFacts, type VisaAttempt, type VisaFacts } from "./visa-papers";

// decideSubmission's transaction seam (07.2, 08.3): the rows it reads under the journey lock and
// the one write, as SQL. Rules live in evidence-review-actions.ts and evidence-review-papers.ts.

const journeySchema = z.object({
  journeyId: z.string(),
  activeChecklistId: z.string().nullable(),
  currentStage: stageSchema,
});
export type LockedJourney = z.infer<typeof journeySchema>;

const attemptSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  stepId: z.string(),
  stepKey: z.string(),
  status: z.enum(attemptStatuses),
  stepStatus: z.enum(workflowStatuses),
  /** The highest attempt on its step. */
  latest: z.boolean(),
  /** Its step belongs to the journey's active checklist. */
  active: z.boolean(),
  /** content.guidance length of its step: the check count. */
  checkCount: z.number().int(),
  reviewCount: z.number().int(),
  /** Its step's config.reviewScope. */
  reviewScope: z.enum(["attempt", "paper"]),
  /** Paper scope: config.preparationChecks ids of its step, the Fix reasons. */
  reasonIds: z.array(z.string()),
});
export type AttemptState = z.infer<typeof attemptSchema>;

const reviewSchema = z.object({
  id: z.string(),
  sequence: z.number().int(),
  reviewerId: z.number().int(),
  reviewerName: z.string(),
  status: z.enum(reviewStatuses),
  reviewedAt: isoTimestamp,
  /** 19.1: the staff's Notify the student tick on this review (paper reviews read it). */
  notifyStudent: z.boolean().optional(),
});
export type ReviewAt = z.infer<typeof reviewSchema>;

/** A paper-scope step: its papers and every attempt (PAPER_ATTEMPTS) in order. */
export type PaperStepState = {
  papers: { id: string; code: string; requirement: string; config?: unknown }[];
  attempts: PaperAttempt[];
};

export type DecideWrite = {
  journeyId: string;
  attempt: Pick<AttemptState, "id" | "taskId" | "stepId">;
  review: {
    sequence: number;
    /** Paper scope only. */
    paperId: string | null;
    status: (typeof reviewStatuses)[number];
    checks: Record<string, string>;
    reasons: string[];
    feedback: string | null;
    staffNote: string | null;
    reviewerId: number;
    /** 19.1: submission_reviews.notify_student (default false). */
    notifyStudent?: boolean;
  };
  /** null: unchanged (a paper decision that doesn't close or reopen the attempt). */
  attemptStatus: "approved" | "changes_requested" | null;
  /** The decided step's new status, null when unchanged; completed sets completed_at, others clear it. */
  stepStatus: WorkflowStatus | null;
  /** Other rows whose status changed (roll-up and unlocks). */
  tasks: { id: string; status: WorkflowStatus }[];
  steps: { id: string; status: WorkflowStatus }[];
  /** Set only on approve. */
  currentStage: Stage | null;
  /** 09.0: an Approve that needs an issue date writes it to that paper's files in this attempt. */
  issuedOn: { paperId: string; date: string } | null;
};

export type DecideTx = {
  /** Locks the student's active journey row (FOR UPDATE); null when there is none. */
  lockJourney(studentId: number): Promise<LockedJourney | null>;
  /** The attempt on this journey, or null. */
  attempt(
    journeyId: string,
    submissionId: string,
  ): Promise<AttemptState | null>;
  /** Review `sequence` of an attempt, or null. */
  reviewAt(submissionId: string, sequence: number): Promise<ReviewAt | null>;
  /** Paper scope: the step's papers and attempts. */
  paperStep(stepId: string): Promise<PaperStepState>;
  /** Paper scope: this paper's reviews on this attempt only, by sequence. */
  paperReviews(submissionId: string, paperId: string): Promise<ReviewAt[]>;
  /** Every task and step of the checklist. */
  checklist(checklistId: string): Promise<Checklist>;
  /** settle's outcomeOf for this journey (latestRecord; the TOPIK score derived against the target). */
  outcomes(journeyId: string, checklistId: string): Promise<OutcomeOf>;
  /** A step_record of `kind` on `stepKey` exists (latestRecord scope). */
  hasRecord(journeyId: string, stepKey: string, kind: string): Promise<boolean>;
  /** Attempts on the checklist's copy of `stepKey`. */
  attemptCount(checklistId: string, stepKey: string): Promise<number>;
  /** visa-papers: the reuse derivation's facts, given the step's attempts. */
  visaFacts(
    at: { journeyId: string; checklistId: string; stepId: string },
    attempts: readonly VisaAttempt[],
  ): Promise<VisaFacts>;
  /** Today in Asia/Yangon (YYYY-MM-DD). */
  today(): string;
  /** The issue dates already set on the files of `paperId` in attempt `attemptId` (distinct). */
  filesIssuedOn(attemptId: string, paperId: string): Promise<string[]>;
  /** Inserts the review and applies the status changes; returns the review id. */
  write(w: DecideWrite): Promise<string>;
  /**
   * 13.3 chat event facts of a written review: the journey's student, the attempt number and the
   * title (the paper's in paper scope, else the step's; placeholders filled), or null.
   */
  chatFacts(attemptId: string, paperId: string | null): Promise<ChatFacts | null>;
  /**
   * 19.1: the student's notification row for this attempt, inside the transaction. The student,
   * taskId, stepId, submissionId and the step target come from the attempt's rows; a repeat of the
   * dedupe key writes nothing. 27.1: the id of the row this call inserted, or null.
   */
  notify(row: ReviewNotification): Promise<string | null>;
  /** 27.1: the id of the attempt's student row stored under `dedupeKey` (a replay pushes it again), or null. */
  notificationId(attemptId: string, dedupeKey: string): Promise<string | null>;
};

export type ReviewNotification = {
  attemptId: string;
  eventCode: "review_approved" | "review_fix" | "papers_closed";
  actorId: number;
  notified: boolean;
  dedupeKey: string;
  /** Added to { taskId, stepId, submissionId }; ids and codes only (the SQL allowlist). */
  payload: {
    title: { en: string; mm: string };
    attempt: number;
    reviewId?: string;
    reasonIds?: string[];
    approved?: number;
    fix?: number;
  };
};

export type ChatFacts = { studentId: number; version: number; title: { en: string; mm: string } };

const storedTitle = z.object({ en: z.string(), mm: z.string().nullish().transform((v) => v ?? "") });
const chatFactsRow = z.object({
  studentId: z.number().int(),
  version: z.number().int(),
  stepTitle: z.unknown(),
  paperTitle: z.unknown(),
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
  program_min_topik: z.number().nullable(),
  route_min_topik: z.number().nullable(),
});

export type DecideStore = {
  transact<T>(fn: (tx: DecideTx) => Promise<T>): Promise<T>;
};

const sql = Prisma.sql;
const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
const completedAt = sql`CASE WHEN x.status = 'completed' THEN COALESCE(r.completed_at, now()) END`;

const checklistRow = z.object({
  id: z.string(),
  key: z.string(),
  required: z.boolean(),
  completion: z.string(),
  prerequisites: z.array(
    z.object({ key: z.string(), outcome: z.string().optional() }).loose(),
  ),
  status: z.enum(workflowStatuses),
});

/** The SQL for one transaction. To prove it by hand, run it on Neon and throw at the end. */
/** The one `id` of a RETURNING / lookup row, or null. */
const insertedId = (rows: unknown[]) => {
  const parsed = z.object({ id: z.string() }).safeParse(rows[0]);
  return parsed.success ? parsed.data.id : null;
};

export function sqlDecideTx(run: RunSql): DecideTx {
  return {
    async lockJourney(studentId) {
      // A lock we can't get in 5 s fails the transaction instead of hanging.
      await run(
        sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`,
      );
      // Only a student's journey (defense in depth: the id comes from the client).
      const locked = await run(sql`
        SELECT j.id FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE j.student_id = ${studentId}::int AND j.status = 'active' FOR UPDATE OF j`);
      if (locked.length === 0) return null;
      // 16.1: after the journey lock, the student's users row (FOR SHARE).
      await assertStudentActive(run, studentId);
      // Its own statement after the lock, so it sees what a transaction we waited on committed.
      const [row] = await run(sql`
        SELECT id AS "journeyId", active_checklist_id::text AS "activeChecklistId",
          current_stage::text AS "currentStage"
        FROM student_journeys WHERE student_id = ${studentId}::int AND status = 'active'`);
      return journeySchema.parse(row);
    },
    async attempt(journeyId, submissionId) {
      const [row] = await run(sql`
        SELECT a.id::text, a.task_id::text AS "taskId", a.task_step_id::text AS "stepId",
          s.step_key AS "stepKey", a.status::text, s.status::text AS "stepStatus",
          a.attempt = (SELECT max(b.attempt) FROM submission b WHERE b.task_step_id = a.task_step_id)
            AS latest,
          EXISTS (SELECT 1 FROM student_checklist_tasks ct
            WHERE ct.task_id = a.task_id AND ct.checklist_id = j.active_checklist_id) AS active,
          CASE WHEN jsonb_typeof(s.content -> 'guidance') = 'array'
            THEN jsonb_array_length(s.content -> 'guidance') ELSE 0 END AS "checkCount",
          (SELECT count(*)::int FROM submission_reviews r WHERE r.submission_id = a.id) AS "reviewCount",
          COALESCE(s.config->>'reviewScope', 'attempt') AS "reviewScope",
          COALESCE((SELECT json_agg(c->>'id') FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(s.config->'preparationChecks') = 'array'
              THEN s.config->'preparationChecks' ELSE '[]'::jsonb END) c
            WHERE c->>'id' IS NOT NULL), '[]'::json) AS "reasonIds"
        FROM submission a
          JOIN task_steps s ON s.id = a.task_step_id
          JOIN tasks t ON t.id = a.task_id
          JOIN student_journeys j ON j.id = t.journey_id
        WHERE a.id = ${submissionId}::uuid AND j.id = ${journeyId}`);
      return row ? attemptSchema.parse(row) : null;
    },
    async reviewAt(submissionId, sequence) {
      const [row] = await run(sql`
        SELECT r.id::text, r.sequence, r.reviewer_id AS "reviewerId", u.name::text AS "reviewerName",
          r.status::text, r.reviewed_at AS "reviewedAt", r.notify_student AS "notifyStudent"
        FROM submission_reviews r JOIN users u ON u.id = r.reviewer_id
        WHERE r.submission_id = ${submissionId}::uuid AND r.sequence = ${sequence}::int`);
      return row ? reviewSchema.parse(row) : null;
    },
    async paperStep(stepId) {
      const papers = await run(sql`
        SELECT p.id::text, p.paper_code AS code, p.requirement::text AS requirement, p.config
        FROM task_papers p WHERE p.task_step_id = ${stepId}::uuid`);
      const [row] = await run(sql`
        SELECT ${PAPER_ATTEMPTS} AS attempts FROM task_steps s WHERE s.id = ${stepId}::uuid`);
      return {
        papers: z
          .array(
            z.object({ id: z.string(), code: z.string(), requirement: z.string(), config: z.unknown() }),
          )
          .parse(papers),
        attempts: z
          .object({
            attempts: z.array(
              paperAttemptSchema.extend({ submittedAt: isoTimestamp }),
            ),
          })
          .parse(row).attempts,
      };
    },
    async paperReviews(submissionId, paperId) {
      const rows = await run(sql`
        SELECT r.id::text, r.sequence, r.reviewer_id AS "reviewerId", u.name::text AS "reviewerName",
          r.status::text, r.reviewed_at AS "reviewedAt", r.notify_student AS "notifyStudent"
        FROM submission_reviews r JOIN users u ON u.id = r.reviewer_id
        WHERE r.submission_id = ${submissionId}::uuid AND r.paper_id = ${paperId}::uuid
        ORDER BY r.sequence`);
      return z.array(reviewSchema).parse(rows);
    },
    async checklist(checklistId) {
      const tasks = await run(sql`
        SELECT t.id::text, t.task_key AS key, t.stage::text AS stage, t.required,
          t.completion::text AS completion, t.prerequisites, t.status::text AS status
        FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
        WHERE ct.checklist_id = ${checklistId}::uuid`);
      const steps = await run(sql`
        SELECT s.id::text, s.task_id::text AS "taskId", s.parent_step_id::text AS "parentId",
          s.step_key AS key, s.required, s.completion::text AS completion, s.prerequisites,
          s.status::text AS status
        FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
        WHERE ct.checklist_id = ${checklistId}::uuid`);
      return {
        tasks: z
          .array(checklistRow.extend({ stage: stageSchema }))
          .parse(tasks),
        steps: z
          .array(
            checklistRow.extend({
              taskId: z.string(),
              parentId: z.string().nullable(),
            }),
          )
          .parse(steps),
      };
    },
    async outcomes(journeyId, checklistId) {
      return outcomesOf(
        {
          latestRecord: (j, key, kind) => latestRecord(run, j, key, kind),
          topikTarget: (c) => checklistTopikTarget(run, c),
        },
        journeyId,
        checklistId,
      );
    },
    async hasRecord(journeyId, stepKey, kind) {
      return (await latestRecord(run, journeyId, stepKey, kind)) !== null;
    },
    async attemptCount(checklistId, stepKey) {
      const [row] = await run(sql`
        SELECT count(a.id)::int AS n
        FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
          JOIN submission a ON a.task_step_id = s.id
        WHERE ct.checklist_id = ${checklistId}::uuid AND s.step_key = ${stepKey}`);
      return z.object({ n: z.number().int() }).parse(row).n;
    },
    visaFacts: (at, attempts) => loadVisaFacts(run, at, attempts),
    today: () => yangonToday(),
    async filesIssuedOn(attemptId, paperId) {
      const rows = await run(sql`
        SELECT DISTINCT e.issued_on::text AS d FROM submission_file sf
          JOIN submission_file_paper fp ON fp.submission_file_id = sf.id
          JOIN evidence_files e ON e.id = sf.evidence_file_id
        WHERE sf.submission_id = ${attemptId}::uuid AND fp.paper_id = ${paperId}::uuid
          AND e.issued_on IS NOT NULL`);
      return z.array(z.object({ d: z.string() })).parse(rows).map((r) => r.d);
    },
    async chatFacts(attemptId, paperId) {
      const [row] = await run(sql`
        SELECT j.student_id AS "studentId", a.attempt AS version, s.content->'title' AS "stepTitle",
          p.config->'title' AS "paperTitle", c.plan_snapshot->>'university' AS school,
          c.plan_snapshot->>'program' AS course, c.plan_snapshot->>'topik' AS level,
          up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik
        FROM submission a
          JOIN task_steps s ON s.id = a.task_step_id
          JOIN tasks t ON t.id = a.task_id
          JOIN student_journeys j ON j.id = t.journey_id
          LEFT JOIN student_checklists c ON c.id = j.active_checklist_id
          LEFT JOIN university_programs up ON up.id = c.university_program_id
          LEFT JOIN routes ro ON ro.id = c.route_id
          LEFT JOIN task_papers p ON p.id = ${paperId}::uuid AND p.task_step_id = s.id
        WHERE a.id = ${attemptId}::uuid`);
      if (!row) return null;
      const r = chatFactsRow.parse(row);
      const paper = storedTitle.safeParse(r.paperTitle);
      const step = storedTitle.safeParse(r.stepTitle);
      const title = paper.success && paper.data.en ? paper.data : step.success ? step.data : null;
      if (!title) return null;
      return { studentId: r.studentId, version: r.version, title: fillPlaceholders(r)(title) };
    },
    async notify(n) {
      // Never staffNote, feedback or a staff name: the payload is ids, codes, counts and the title.
      // The title is clipped as the SQL allowlist takes it (chat_bilingual_ok, 200 per language).
      const { title } = n.payload;
      const payload = { ...n.payload, title: { en: title.en.slice(0, 200), mm: title.mm.slice(0, 200) } };
      const rows = await run(sql`
        INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
        SELECT j.student_id, ${n.actorId}::int, 'student', ${n.eventCode},
          jsonb_build_object('taskId', t.id::text, 'stepId', s.id::text, 'submissionId', a.id::text) || ${json(payload)},
          jsonb_build_object('kind', 'task', 'id', t.id::text, 'stageKey', t.stage::text, 'stepKey', s.step_key),
          ${n.dedupeKey.toLowerCase()}, ${n.notified}::boolean
        FROM submission a
          JOIN task_steps s ON s.id = a.task_step_id
          JOIN tasks t ON t.id = a.task_id
          JOIN student_journeys j ON j.id = t.journey_id
        WHERE a.id = ${n.attemptId}::uuid
        ON CONFLICT DO NOTHING
        RETURNING id::text AS id`);
      return insertedId(rows);
    },
    async notificationId(attemptId, dedupeKey) {
      return insertedId(await run(sql`
        SELECT n.id::text AS id FROM notifications n
        WHERE n.student_id = (SELECT j.student_id FROM submission a JOIN tasks t ON t.id = a.task_id
            JOIN student_journeys j ON j.id = t.journey_id WHERE a.id = ${attemptId}::uuid)
          AND n.audience = 'student' AND n.dedupe_key = ${dedupeKey.toLowerCase()}`));
    },
    async write(w) {
      const r = w.review;
      const [inserted] = await run(sql`
        INSERT INTO submission_reviews (submission_id, task_step_id, task_id, sequence, status,
          checks, reasons, feedback, staff_note, reviewer_id, paper_id, reviewed_at, notify_student)
        VALUES (${w.attempt.id}::uuid, ${w.attempt.stepId}::uuid, ${w.attempt.taskId}::uuid,
          ${r.sequence}::int, ${r.status}::review_status, ${json(r.checks)}, ${json(r.reasons)},
          ${r.feedback}, ${r.staffNote}, ${r.reviewerId}::int, ${r.paperId}::uuid, clock_timestamp(),
          ${r.notifyStudent ?? false}::boolean)
        RETURNING id::text`);
      // reviewed_at is clock_timestamp(), not now(): taken after the journey lock, so a review that
      // waited on a student's send is later than that send's submitted_at (08.3 rule 5).
      // Files already dated keep their date (evidence_files_fixed: set once).
      if (w.issuedOn)
        await run(sql`
          UPDATE evidence_files e SET issued_on = ${w.issuedOn.date}::date
          FROM submission_file sf JOIN submission_file_paper fp ON fp.submission_file_id = sf.id
          WHERE sf.submission_id = ${w.attempt.id}::uuid AND fp.paper_id = ${w.issuedOn.paperId}::uuid
            AND e.id = sf.evidence_file_id AND e.issued_on IS NULL`);
      if (w.attemptStatus)
        await run(sql`
          UPDATE submission SET status = ${w.attemptStatus}::submission_status, updated_at = now()
          WHERE id = ${w.attempt.id}::uuid`);
      if (w.stepStatus)
        await run(sql`
          UPDATE task_steps SET status = ${w.stepStatus}::workflow_status,
            completed_at = ${w.stepStatus === "completed" ? sql`now()` : sql`NULL`}
          WHERE id = ${w.attempt.stepId}::uuid`);
      if (w.steps.length > 0)
        await run(sql`
          UPDATE task_steps r SET status = x.status::workflow_status, completed_at = ${completedAt}
          FROM jsonb_to_recordset(${json(w.steps)}) AS x(id uuid, status text) WHERE r.id = x.id`);
      if (w.tasks.length > 0)
        await run(sql`
          UPDATE tasks r SET status = x.status::workflow_status, completed_at = ${completedAt}
          FROM jsonb_to_recordset(${json(w.tasks)}) AS x(id uuid, status text) WHERE r.id = x.id`);
      if (w.currentStage)
        await run(sql`
          UPDATE student_journeys SET current_stage = ${w.currentStage}::journey_stage
          WHERE id = ${w.journeyId}`);
      return z.object({ id: z.string() }).parse(inserted).id;
    },
  };
}

export const dbDecideStore: DecideStore = {
  transact: (fn) => dbTransact((run) => fn(sqlDecideTx(run))),
};
