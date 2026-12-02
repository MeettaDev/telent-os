// Real-database checks of sqlDecideTx on Neon, each inside a transaction that is always rolled back
// (no rows remain). Uses the UAT student 13's Passport attempt 7330b90e… while it waits for staff;
// once it is decided for real, a fresh attempt is seeded inside the rolled-back transaction.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";
import type { DecideStore } from "./evidence-review-actions";
import type { RunSql } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const STUDENT = 13;
const ok = {
  "guidance-1": "ok",
  "guidance-2": "ok",
  "guidance-3": "ok",
  "guidance-4": "ok",
};

type Mods = {
  sql: typeof import("./sql");
  actions: typeof import("./evidence-review-actions");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let reviewer: number;
let otherReviewer: number;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    actions: await import("./evidence-review-actions"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const staff = rowsOf(
    await m.sql.runDb(
      m.Prisma
        .sql`SELECT id FROM users WHERE role IN ('admin', 'super_admin') ORDER BY id LIMIT 2`,
    ),
  );
  assert.equal(staff.length, 2, "needs two staff users");
  reviewer = Number(staff[0].id);
  otherReviewer = Number(staff[1].id);
});

const rowsOf = (rows: unknown[]) =>
  z.array(z.record(z.string(), z.unknown())).parse(rows);

class Rollback extends Error {}

/** Runs `fn` in a transaction that always rolls back. */
async function rolledBack(
  fn: (run: RunSql, store: DecideStore, fx: Fixture) => Promise<void>,
) {
  await assert.rejects(
    m.sql.dbTransact(async (run) => {
      const store: DecideStore = {
        transact: (f) => f(m.actions.sqlDecideTx(run)),
      };
      await fn(run, store, await fixture(run));
      throw new Rollback();
    }),
    Rollback,
  );
}

type Fixture = { submissionId: string; stepId: string; taskId: string };

/** Student 13's Passport step with a waiting latest attempt: 7330b90e… while it waits, else a seeded one. */
async function fixture(run: RunSql): Promise<Fixture> {
  const sql = m.Prisma.sql;
  const [step] = rowsOf(
    await run(sql`
    SELECT s.id::text AS "stepId", t.id::text AS "taskId",
      (SELECT a.id::text FROM submission a WHERE a.task_step_id = s.id AND a.status = 'submitted'
        AND a.attempt = (SELECT max(b.attempt) FROM submission b WHERE b.task_step_id = s.id)) AS waiting
    FROM student_journeys j
      JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id
      JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'passport-copy'
      JOIN task_steps s ON s.task_id = t.id AND s.step_key = 'passport-copy:upload'
    WHERE j.student_id = ${STUDENT} AND j.status = 'active'`),
  );
  assert.ok(step, "student 13 needs an active checklist with a Passport step");
  const stepId = String(step.stepId);
  const taskId = String(step.taskId);
  if (step.waiting)
    return { submissionId: String(step.waiting), stepId, taskId };
  const [seeded] = rowsOf(
    await run(sql`
    INSERT INTO submission (task_id, task_step_id, attempt, status, acknowledgments, request_id, submitted_by)
    SELECT ${taskId}::uuid, ${stepId}::uuid, coalesce(max(attempt), 0) + 1, 'submitted',
      '["guidance-1","guidance-2","guidance-3","guidance-4"]'::jsonb, gen_random_uuid(), ${STUDENT}
    FROM submission WHERE task_step_id = ${stepId}::uuid
    RETURNING id::text`),
  );
  await run(
    sql`UPDATE task_steps SET status = 'submitted', completed_at = NULL WHERE id = ${stepId}::uuid`,
  );
  await run(
    sql`UPDATE tasks SET status = 'submitted', completed_at = NULL WHERE id = ${taskId}::uuid`,
  );
  return { submissionId: String(seeded.id), stepId, taskId };
}

/** The rows a decision touches. */
async function state(run: RunSql, fx: Fixture) {
  const sql = m.Prisma.sql;
  const [row] = rowsOf(
    await run(sql`
    SELECT a.status::text AS attempt, s.status::text AS step, s.completed_at IS NOT NULL AS "stepDone",
      t.status::text AS task, t.completed_at IS NOT NULL AS "taskDone",
      j.current_stage::text AS stage,
      (SELECT json_object_agg(ut.task_key, ut.status) FROM student_checklist_tasks ct
        JOIN tasks ut ON ut.id = ct.task_id
        WHERE ct.checklist_id = j.active_checklist_id AND ut.task_key = 'university-application') AS ua,
      (SELECT json_object_agg(us.step_key, us.status) FROM student_checklist_tasks ct
        JOIN tasks ut ON ut.id = ct.task_id AND ut.task_key = 'university-application'
        JOIN task_steps us ON us.task_id = ut.id
        WHERE ct.checklist_id = j.active_checklist_id) AS "uaSteps"
    FROM submission a JOIN task_steps s ON s.id = a.task_step_id JOIN tasks t ON t.id = a.task_id
      JOIN student_journeys j ON j.id = t.journey_id
    WHERE a.id = ${fx.submissionId}::uuid`),
  );
  return row;
}

async function reviewRows(run: RunSql, fx: Fixture) {
  return rowsOf(
    await run(m.Prisma.sql`
    SELECT sequence, status::text, reasons, feedback, staff_note AS "staffNote", reviewer_id AS "reviewerId"
    FROM submission_reviews WHERE submission_id = ${fx.submissionId}::uuid ORDER BY sequence`),
  );
}

/** Completes every other documents-stage task, so approving Passport unlocks university-application. */
async function completeOtherDocuments(run: RunSql, fx: Fixture) {
  await run(m.Prisma.sql`
    UPDATE tasks t SET status = 'completed', completed_at = now()
    FROM student_checklist_tasks ct, student_journeys j
    WHERE ct.task_id = t.id AND j.id = ct.journey_id AND ct.checklist_id = j.active_checklist_id
      AND j.student_id = ${STUDENT} AND j.status = 'active'
      AND t.stage = 'documents' AND t.id <> ${fx.taskId}::uuid`);
}

const approve = (fx: Fixture, over: Record<string, unknown> = {}) => ({
  studentId: STUDENT,
  submissionId: fx.submissionId,
  expectedSequence: 0,
  decision: "approved",
  checks: ok,
  reasons: [],
  ...over,
});
const fix = (fx: Fixture, over: Record<string, unknown> = {}) =>
  approve(fx, {
    decision: "changes_requested",
    checks: { ...ok, "guidance-3": "fix" },
    feedback: "db-test message",
    staffNote: "db-test note",
    ...over,
  });

test(
  "db: approve completes step and task; university-application stays locked; stage kept",
  opts,
  async () => {
    await rolledBack(async (run, store, fx) => {
      const result = await m.actions.decide(approve(fx), reviewer, store);
      assert.equal(result.ok, true);
      const s = await state(run, fx);
      assert.equal(s.attempt, "approved");
      assert.equal(s.step, "completed");
      assert.equal(s.stepDone, true);
      assert.equal(s.task, "completed");
      assert.equal(s.taskDone, true);
      assert.deepEqual(s.ua, { "university-application": "locked" });
      assert.equal(s.stage, "documents");
      assert.deepEqual(await reviewRows(run, fx), [
        {
          sequence: 1,
          status: "approved",
          reasons: [],
          feedback: null,
          staffNote: null,
          reviewerId: reviewer,
        },
      ]);
    });
  },
);

test(
  "db: approve unlocks a task whose prerequisites are now met, its open steps, and moves the stage on",
  opts,
  async () => {
    await rolledBack(async (run, store, fx) => {
      await completeOtherDocuments(run, fx);
      assert.equal(
        (await m.actions.decide(approve(fx), reviewer, store)).ok,
        true,
      );
      const s = await state(run, fx);
      assert.deepEqual(s.ua, { "university-application": "current" });
      const steps = s.uaSteps as Record<string, string>;
      assert.equal(steps["application-introduction"], "current");
      // Waits on application-introduction: still locked.
      assert.equal(steps["application-submit"], "locked");
      assert.equal(s.stage, "application");
    });
  },
);

test(
  "db: request fix, idempotent retry, ALREADY_DECIDED for another reviewer, STALE_ATTEMPT to approve it now",
  opts,
  async () => {
    await rolledBack(async (run, store, fx) => {
      const first = await m.actions.decide(fix(fx), reviewer, store);
      assert.equal(first.ok, true);
      const s = await state(run, fx);
      assert.equal(s.attempt, "changes_requested");
      assert.equal(s.step, "changes_requested");
      assert.equal(s.stepDone, false);
      assert.equal(s.task, "current");
      assert.equal(s.stage, "documents");
      assert.deepEqual(await reviewRows(run, fx), [
        {
          sequence: 1,
          status: "changes_requested",
          reasons: ["guidance-3"],
          feedback: "db-test message",
          staffNote: "db-test note",
          reviewerId: reviewer,
        },
      ]);
      assert.deepEqual(await m.actions.decide(fix(fx), reviewer, store), first);
      const other = await m.actions.decide(approve(fx), otherReviewer, store);
      assert.equal(other.ok === false && other.code, "ALREADY_DECIDED");
      assert.deepEqual(
        await m.actions.decide(
          approve(fx, { expectedSequence: 1 }),
          reviewer,
          store,
        ),
        { ok: false, code: "STALE_ATTEMPT" },
      );
      assert.equal((await reviewRows(run, fx)).length, 1);
    });
  },
);

test(
  "db: Request a new copy clears completed_at, keeps unlocked tasks open and the stage; a second reopen is STALE_ATTEMPT",
  opts,
  async () => {
    await rolledBack(async (run, store, fx) => {
      await completeOtherDocuments(run, fx);
      assert.equal(
        (await m.actions.decide(approve(fx), reviewer, store)).ok,
        true,
      );
      const reopen = await m.actions.decide(
        fix(fx, { expectedSequence: 1 }),
        reviewer,
        store,
      );
      assert.equal(reopen.ok && reopen.sequence, 2);
      const s = await state(run, fx);
      assert.equal(s.attempt, "changes_requested");
      assert.equal(s.step, "changes_requested");
      assert.equal(s.stepDone, false);
      assert.equal(s.task, "current");
      assert.equal(s.taskDone, false);
      assert.deepEqual(s.ua, { "university-application": "current" });
      assert.equal(s.stage, "application");
      assert.deepEqual(
        await m.actions.decide(
          fix(fx, { expectedSequence: 2 }),
          reviewer,
          store,
        ),
        { ok: false, code: "STALE_ATTEMPT" },
      );
    });
  },
);

test(
  "db: an attempt that is no longer the latest, or off the active checklist, is STALE_ATTEMPT",
  opts,
  async () => {
    await rolledBack(async (run, store, fx) => {
      const sql = m.Prisma.sql;
      await run(sql`
      INSERT INTO submission (task_id, task_step_id, attempt, status, acknowledgments, request_id, submitted_by)
      SELECT task_id, task_step_id, attempt + 1, 'submitted', acknowledgments, gen_random_uuid(), submitted_by
      FROM submission WHERE id = ${fx.submissionId}::uuid`);
      assert.deepEqual(await m.actions.decide(approve(fx), reviewer, store), {
        ok: false,
        code: "STALE_ATTEMPT",
      });
    });
    await rolledBack(async (run, store, fx) => {
      // Another checklist made active (as a plan replacement would): point the journey at a copy row.
      const sql = m.Prisma.sql;
      await run(sql`
      INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, visa_id,
        university_program_id, template_revision, plan_snapshot, assigned_by, assignment_reason)
      SELECT gen_random_uuid(), journey_id, booking_id, plan_version + 1000, route_id, visa_id,
        university_program_id, template_revision, plan_snapshot, assigned_by, 'plan_replacement'
      FROM student_checklists c
      WHERE c.id = (SELECT active_checklist_id FROM student_journeys WHERE student_id = ${STUDENT} AND status = 'active')`);
      await run(sql`
      UPDATE student_journeys j SET previous_checklist_id = active_checklist_id,
        active_checklist_id = (SELECT c.id FROM student_checklists c WHERE c.journey_id = j.id
          ORDER BY c.plan_version DESC LIMIT 1)
      WHERE student_id = ${STUDENT} AND status = 'active'`);
      assert.deepEqual(await m.actions.decide(approve(fx), reviewer, store), {
        ok: false,
        code: "STALE_ATTEMPT",
      });
      assert.equal((await reviewRows(run, fx)).length, 0);
    });
  },
);
