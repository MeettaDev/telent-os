import "server-only";
import { z } from "zod";
import {
  attemptStatuses,
  checkIdOf,
  decisionIssue,
  reasonsOf,
  reviewInputSchema,
  reviewStatuses,
  workflowStatuses,
  type DecideCode,
  type DecideResult,
} from "@/features/students/types/review";
import { stageSchema } from "@/features/task-templates/schemas";
import {
  currentStageOf,
  laterStage,
  settle,
  type Checklist,
  type Stage,
  type WorkflowStatus,
} from "./checklist-status";
import { isoTimestamp, reviewStepKeys, type GetStaff } from "./evidence-review";
import { Prisma } from "./generated/prisma/client";
import { dbTransact, type RunSql } from "./sql";

// 07.2 decideSubmission: one transaction under the journey lock. Approve, Request fix, and
// Request a new copy (changes_requested on an approved attempt of a completed step).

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
});
export type AttemptState = z.infer<typeof attemptSchema>;

const reviewSchema = z.object({
  id: z.string(),
  reviewerId: z.number().int(),
  reviewerName: z.string(),
  status: z.enum(reviewStatuses),
  reviewedAt: isoTimestamp,
});
export type ReviewAt = z.infer<typeof reviewSchema>;

export type DecideWrite = {
  journeyId: string;
  attempt: Pick<AttemptState, "id" | "taskId" | "stepId">;
  review: {
    sequence: number;
    status: (typeof reviewStatuses)[number];
    checks: Record<string, string>;
    reasons: string[];
    feedback: string | null;
    staffNote: string | null;
    reviewerId: number;
  };
  attemptStatus: "approved" | "changes_requested";
  /** The decided step's new status; completed_at: approve sets it, reopen clears it. */
  stepStatus: WorkflowStatus;
  /** Other rows whose status changed (roll-up and unlocks). */
  tasks: { id: string; status: WorkflowStatus }[];
  steps: { id: string; status: WorkflowStatus }[];
  /** Set only on approve. */
  currentStage: Stage | null;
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
  /** Every task and step of the checklist. */
  checklist(checklistId: string): Promise<Checklist>;
  /** Inserts the review and applies the status changes; returns the review id. */
  write(w: DecideWrite): Promise<string>;
};

export type DecideStore = {
  transact<T>(fn: (tx: DecideTx) => Promise<T>): Promise<T>;
};

const fail = (code: DecideCode): DecideResult => ({ ok: false, code });

/** The decision rules (07.2 Decide 1–5) inside one transaction. `reviewerId` is the session user. */
export async function decide(
  raw: unknown,
  reviewerId: number,
  store: DecideStore,
): Promise<DecideResult> {
  const parsed = reviewInputSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  return store.transact(async (tx): Promise<DecideResult> => {
    const journey = await tx.lockJourney(input.studentId);
    if (!journey) return fail("NOT_FOUND");
    const attempt = await tx.attempt(journey.journeyId, input.submissionId);
    if (!attempt || !reviewStepKeys.includes(attempt.stepKey))
      return fail("NOT_FOUND");

    const next = input.expectedSequence + 1;
    if (attempt.reviewCount !== input.expectedSequence) {
      const made =
        attempt.reviewCount > input.expectedSequence
          ? await tx.reviewAt(attempt.id, next)
          : null;
      // A retry of the decision this reviewer already made (e.g. after a timeout) succeeds.
      if (
        made &&
        made.reviewerId === reviewerId &&
        made.status === input.decision
      )
        return { ok: true, reviewId: made.id, sequence: next };
      if (!attempt.active || !attempt.latest || !made)
        return fail("STALE_ATTEMPT");
      return {
        ok: false,
        code: "ALREADY_DECIDED",
        decidedBy: {
          name: made.reviewerName,
          status: made.status,
          reviewedAt: made.reviewedAt,
        },
      };
    }
    if (!attempt.active || !attempt.latest || !journey.activeChecklistId)
      return fail("STALE_ATTEMPT");

    const reopen =
      attempt.status === "approved" && attempt.stepStatus === "completed";
    const allowed =
      attempt.status === "submitted" ||
      (input.decision === "changes_requested" && reopen);
    if (!allowed) return fail("STALE_ATTEMPT");

    const checkIds = Array.from({ length: attempt.checkCount }, (_, i) =>
      checkIdOf(i),
    );
    const issue = decisionIssue(input, checkIds);
    if (issue) return fail(issue);

    const approve = input.decision === "approved";
    const stepStatus: WorkflowStatus = approve
      ? "completed"
      : "changes_requested";
    const before = await tx.checklist(journey.activeChecklistId);
    const decided = {
      ...before,
      steps: before.steps.map((s) =>
        s.id === attempt.stepId ? { ...s, status: stepStatus } : s,
      ),
    };
    const after = settle(decided, attempt.stepId, { unlock: approve });
    const diff = <R extends { id: string; status: WorkflowStatus }>(
      was: R[],
      now: R[],
    ) =>
      now
        .filter((r, i) => r.status !== was[i].status && r.id !== attempt.stepId)
        .map(({ id, status }) => ({ id, status }));

    const reviewId = await tx.write({
      journeyId: journey.journeyId,
      attempt,
      review: {
        sequence: next,
        status: input.decision,
        checks: input.checks,
        reasons: reasonsOf(input, checkIds),
        feedback: approve ? null : (input.feedback ?? null),
        staffNote: input.staffNote ?? null,
        reviewerId,
      },
      attemptStatus: input.decision,
      stepStatus,
      tasks: diff(before.tasks, after.tasks),
      steps: diff(before.steps, after.steps),
      currentStage: approve
        ? laterStage(journey.currentStage, currentStageOf(after.tasks))
        : null,
    });
    return { ok: true, reviewId, sequence: next };
  });
}

const sql = Prisma.sql;
const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
const completedAt = sql`CASE WHEN x.status = 'completed' THEN COALESCE(r.completed_at, now()) END`;

const checklistRow = z.object({
  id: z.string(),
  key: z.string(),
  required: z.boolean(),
  completion: z.string(),
  prerequisites: z.array(z.object({ key: z.string() }).loose()),
  status: z.enum(workflowStatuses),
});

/** The SQL for one transaction. To prove it by hand, run it on Neon and throw at the end. */
export function sqlDecideTx(run: RunSql): DecideTx {
  return {
    async lockJourney(studentId) {
      // A lock we can't get in 5 s fails the transaction instead of hanging.
      await run(
        sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`,
      );
      const locked = await run(sql`
        SELECT id FROM student_journeys
        WHERE student_id = ${studentId}::int AND status = 'active' FOR UPDATE`);
      if (locked.length === 0) return null;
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
          (SELECT count(*)::int FROM submission_reviews r WHERE r.submission_id = a.id) AS "reviewCount"
        FROM submission a
          JOIN task_steps s ON s.id = a.task_step_id
          JOIN tasks t ON t.id = a.task_id
          JOIN student_journeys j ON j.id = t.journey_id
        WHERE a.id = ${submissionId}::uuid AND j.id = ${journeyId}`);
      return row ? attemptSchema.parse(row) : null;
    },
    async reviewAt(submissionId, sequence) {
      const [row] = await run(sql`
        SELECT r.id::text, r.reviewer_id AS "reviewerId", u.name::text AS "reviewerName",
          r.status::text, r.reviewed_at AS "reviewedAt"
        FROM submission_reviews r JOIN users u ON u.id = r.reviewer_id
        WHERE r.submission_id = ${submissionId}::uuid AND r.sequence = ${sequence}::int`);
      return row ? reviewSchema.parse(row) : null;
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
    async write(w) {
      const r = w.review;
      const [inserted] = await run(sql`
        INSERT INTO submission_reviews (submission_id, task_step_id, task_id, sequence, status,
          checks, reasons, feedback, staff_note, reviewer_id)
        VALUES (${w.attempt.id}::uuid, ${w.attempt.stepId}::uuid, ${w.attempt.taskId}::uuid,
          ${r.sequence}::int, ${r.status}::review_status, ${json(r.checks)}, ${json(r.reasons)},
          ${r.feedback}, ${r.staffNote}, ${r.reviewerId}::int)
        RETURNING id::text`);
      await run(sql`
        UPDATE submission SET status = ${w.attemptStatus}::submission_status, updated_at = now()
        WHERE id = ${w.attempt.id}::uuid`);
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

/** decideSubmission for the "use server" file: staff session first; reviewer = session user. */
export async function decideSubmission(
  input: unknown,
  {
    getStaff,
    store = dbDecideStore,
  }: { getStaff: GetStaff; store?: DecideStore },
): Promise<DecideResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  return decide(input, staff.userId, store);
}
