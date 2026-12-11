// 08.3 paper-scope decisions on the real database (Neon), each inside a transaction that is always
// rolled back (no rows remain). Uses UAT student 1240's Legalized papers task: a stage step with no
// attempts is made `submitted` and given a seeded attempt inside the transaction, so the tests don't
// depend on the live Originals attempt. Run: npm run review:db-test (skipped by npm test).
// REVIEW_DB_STUDENT=<id> runs it on another test student (08.4: the per-paper test student).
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

const STUDENT = Number(process.env.REVIEW_DB_STUDENT ?? 1240);

type Mods = {
  sql: typeof import("./sql");
  db: typeof import("./db").db;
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
    db: (await import("./db")).db,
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

/** One transaction with room for the many round trips a whole stage takes; a throw rolls back. */
const transact = <T>(fn: (run: RunSql) => Promise<T>) =>
  m.db.$transaction((tx) => fn((query) => tx.$queryRaw<unknown[]>(query)), {
    maxWait: 10_000,
    timeout: 90_000,
  });

type Paper = { id: string; code: string; requirement: string; slots: string[] };
type Fixture = {
  journeyId: string;
  taskId: string;
  stepId: string;
  stepKey: string;
  papers: Paper[];
  paper(code: string): Paper;
  required: string[];
  /** Seeds attempt max+1 (`submitted`, submitted_at = clock_timestamp()) holding these papers. */
  send(codes: string[]): Promise<string>;
  /** The stage before this one in the task (status untouched), or null. */
  previous(): Promise<Fixture | null>;
};

async function rolledBack(
  fn: (run: RunSql, store: DecideStore, fx: Fixture) => Promise<void>,
) {
  await assert.rejects(
    transact(async (run) => {
      const store: DecideStore = {
        transact: (f) => f(m.actions.sqlDecideTx(run)),
      };
      await fn(run, store, await fixture(run));
      throw new Rollback();
    }),
    Rollback,
  );
}

/** The last Legalized stage of the test student with no attempts, made `submitted` in this transaction. */
async function fixture(run: RunSql): Promise<Fixture> {
  const sql = m.Prisma.sql;
  const [step] = rowsOf(
    await run(sql`
    SELECT j.id AS "journeyId", t.id::text AS "taskId", s.id::text AS "stepId", s.step_key AS "stepKey"
    FROM student_journeys j
      JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id
      JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'legalized-papers'
      JOIN task_steps s ON s.task_id = t.id AND s.config->>'reviewScope' = 'paper'
    WHERE j.student_id = ${STUDENT} AND j.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM submission a WHERE a.task_step_id = s.id)
    ORDER BY s.sort_order DESC LIMIT 1`),
  );
  assert.ok(step, `student ${STUDENT} needs a Legalized stage with no attempts`);
  await run(
    sql`UPDATE task_steps SET status = 'submitted', completed_at = NULL WHERE id = ${String(step.stepId)}::uuid`,
  );
  return stage(run, step);
}

/** A stage step's papers and seeding helpers. */
async function stage(run: RunSql, step: Record<string, unknown>): Promise<Fixture> {
  const sql = m.Prisma.sql;
  const journeyId = String(step.journeyId);
  const taskId = String(step.taskId);
  const stepId = String(step.stepId);
  const papers = z
    .array(
      z.object({
        id: z.string(),
        code: z.string(),
        requirement: z.string(),
        slots: z.array(z.string()),
      }),
    )
    .parse(
      await run(sql`
      SELECT id::text, paper_code AS code, requirement::text AS requirement,
        COALESCE(config->'slots', '[]'::jsonb) AS slots
      FROM task_papers WHERE task_step_id = ${stepId}::uuid`),
    );
  const paper = (code: string) => {
    const p = papers.find((x) => x.code === code);
    assert.ok(p, `paper ${code}`);
    return p;
  };
  return {
    journeyId,
    taskId,
    stepId,
    stepKey: String(step.stepKey),
    papers,
    paper,
    required: papers.filter((p) => p.requirement === "required").map((p) => p.code),
    async previous() {
      const [prev] = rowsOf(
        await run(sql`
        SELECT ${journeyId} AS "journeyId", p.task_id::text AS "taskId", p.id::text AS "stepId",
          p.step_key AS "stepKey"
        FROM task_steps s JOIN task_steps p ON p.task_id = s.task_id AND p.sort_order < s.sort_order
        WHERE s.id = ${stepId}::uuid ORDER BY p.sort_order DESC LIMIT 1`),
      );
      return prev ? stage(run, prev) : null;
    },
    async send(codes) {
      const [a] = rowsOf(
        await run(sql`
        INSERT INTO submission (task_id, task_step_id, attempt, status, acknowledgments, request_id,
          submitted_by, submitted_at)
        SELECT ${taskId}::uuid, ${stepId}::uuid, coalesce(max(attempt), 0) + 1, 'submitted', '[]'::jsonb,
          gen_random_uuid(), ${STUDENT}, clock_timestamp()
        FROM submission WHERE task_step_id = ${stepId}::uuid
        RETURNING id::text`),
      );
      const id = String(a.id);
      let order = 0;
      for (const code of codes) {
        const p = paper(code);
        await run(sql`
          INSERT INTO submission_papers (submission_id, task_step_id, task_id, paper_id)
          VALUES (${id}::uuid, ${stepId}::uuid, ${taskId}::uuid, ${p.id}::uuid)`);
        for (const side of p.slots.length > 0 ? p.slots : [null]) {
          const [f] = rowsOf(
            await run(sql`
            WITH e AS (
              INSERT INTO evidence_files (journey_id, task_id, task_step_id, storage_key, name,
                mime_type, size_bytes, uploaded_by)
              VALUES (${journeyId}, ${taskId}::uuid, ${stepId}::uuid,
                ${`db-test/${id}/${code}-${side ?? "file"}.jpg`}, 'db-test.jpg', 'image/jpeg', 1, ${STUDENT})
              RETURNING id)
            INSERT INTO submission_file (submission_id, task_id, journey_id, evidence_file_id, sort_order)
            SELECT ${id}::uuid, ${taskId}::uuid, ${journeyId}, e.id, ${order++} FROM e
            RETURNING id::text`),
          );
          await run(sql`
            INSERT INTO submission_file_paper (submission_file_id, submission_id, task_id, paper_id, side)
            VALUES (${String(f.id)}::uuid, ${id}::uuid, ${taskId}::uuid, ${p.id}::uuid, ${side})`);
        }
      }
      return id;
    },
  };
}

async function statuses(run: RunSql, fx: Fixture) {
  const [row] = rowsOf(
    await run(m.Prisma.sql`
    SELECT s.status::text AS step, s.completed_at IS NOT NULL AS "stepDone",
      (SELECT json_object_agg(a.attempt, a.status) FROM submission a WHERE a.task_step_id = s.id) AS attempts,
      (SELECT n.status::text FROM task_steps n WHERE n.task_id = s.task_id AND n.sort_order = s.sort_order + 1) AS "nextStep"
    FROM task_steps s WHERE s.id = ${fx.stepId}::uuid`),
  );
  return row;
}

/** The mobile student read's rule (meetta-v3 server/evidence/papers.ts visibleAttempts). */
async function studentVisible(run: RunSql, fx: Fixture) {
  const rows = rowsOf(
    await run(m.Prisma.sql`
    SELECT tp.paper_code AS code, r.status::text AS status, a.attempt
    FROM submission a
      JOIN submission_reviews r ON r.submission_id = a.id
      JOIN task_papers tp ON tp.id = r.paper_id
    WHERE a.task_step_id = ${fx.stepId}::uuid AND a.status <> 'submitted'
      AND r.reviewed_at < COALESCE((SELECT o.submitted_at FROM submission o
        WHERE o.task_step_id = a.task_step_id AND o.status = 'submitted'), 'infinity')
    ORDER BY a.attempt, r.sequence`),
  );
  return rows.map((r) => `${r.attempt}:${r.code}:${r.status}`);
}

const decision = (
  fx: Fixture,
  submissionId: string,
  code: string,
  over: Record<string, unknown> = {},
) => ({
  studentId: STUDENT,
  submissionId,
  paperId: fx.paper(code).id,
  expectedPaperCount: 0,
  intent: "decide",
  decision: "approved",
  reasons: [],
  ...over,
});
const fixOf = (fx: Fixture, id: string, code: string, over: Record<string, unknown> = {}) =>
  decision(fx, id, code, {
    decision: "changes_requested",
    reasons: ["other"],
    feedback: "db-test message",
    staffNote: "db-test note",
    ...over,
  });

test("db: per-paper decisions close the attempt only at the last one; Fix → step changes_requested; resend → completed, next stage opens", opts, async () => {
  await rolledBack(async (run, store, fx) => {
    const a1 = await fx.send(fx.required);
    const [last, ...rest] = fx.required;
    for (const code of rest) {
      const r = await m.actions.decide(decision(fx, a1, code), reviewer, store);
      assert.equal(r.ok, true, code);
    }
    // Nothing changes before every paper is decided, and the student sees nothing.
    let s = await statuses(run, fx);
    assert.equal(s.step, "submitted");
    assert.deepEqual(s.attempts, { 1: "submitted" });
    assert.deepEqual(await studentVisible(run, fx), []);

    const closing = await m.actions.decide(fixOf(fx, a1, last), reviewer, store);
    assert.equal(closing.ok && closing.sequence, fx.required.length);
    s = await statuses(run, fx);
    assert.equal(s.step, "changes_requested");
    assert.deepEqual(s.attempts, { 1: "changes_requested" });
    assert.equal((await studentVisible(run, fx)).length, fx.required.length);
    // Idempotent retry of the closing decision; another reviewer's stale try is ALREADY_DECIDED.
    assert.deepEqual(await m.actions.decide(fixOf(fx, a1, last), reviewer, store), closing);
    const other = await m.actions.decide(decision(fx, a1, last), otherReviewer, store);
    assert.equal(other.ok === false && other.code, "ALREADY_DECIDED");

    await run(m.Prisma.sql`UPDATE task_steps SET status = 'submitted' WHERE id = ${fx.stepId}::uuid`);
    const a2 = await fx.send([last]);
    // The old attempt no longer takes a decision on that paper.
    assert.deepEqual(
      await m.actions.decide(fixOf(fx, a1, last, { expectedPaperCount: 1 }), reviewer, store),
      { ok: false, code: "STALE_ATTEMPT" },
    );
    assert.equal((await m.actions.decide(decision(fx, a2, last), reviewer, store)).ok, true);
    s = await statuses(run, fx);
    assert.equal(s.step, "completed");
    assert.equal(s.stepDone, true);
    assert.deepEqual(s.attempts, { 1: "changes_requested", 2: "approved" });
    if (s.nextStep !== null) assert.equal(s.nextStep, "current");
    // STAGE_COMPLETED: no reopen once the stage completed.
    assert.deepEqual(
      await m.actions.decide(
        fixOf(fx, a2, last, { expectedPaperCount: 1, intent: "reopen" }),
        reviewer,
        store,
      ),
      { ok: false, code: "STAGE_COMPLETED" },
    );
  });
});

test("db: PAPER_NOT_IN_ATTEMPT, PAPER_SCOPE_MISMATCH, and a reason the stage doesn't have", opts, async () => {
  await rolledBack(async (_run, store, fx) => {
    const [one, two] = fx.required;
    const a1 = await fx.send([one]);
    assert.deepEqual(await m.actions.decide(decision(fx, a1, two), reviewer, store), {
      ok: false,
      code: "PAPER_NOT_IN_ATTEMPT",
    });
    assert.deepEqual(
      await m.actions.decide(
        { studentId: STUDENT, submissionId: a1, expectedSequence: 0, decision: "approved", checks: {}, reasons: [] },
        reviewer,
        store,
      ),
      { ok: false, code: "PAPER_SCOPE_MISMATCH" },
    );
    assert.deepEqual(
      await m.actions.decide(fixOf(fx, a1, one, { reasons: ["check-9-9"] }), reviewer, store),
      { ok: false, code: "INVALID" },
    );
  });
});

test("db: a flagged optional paper doesn't block completion", opts, async (t) => {
  await rolledBack(async (run, store, fx) => {
    const optional = fx.papers.find((p) => p.requirement === "optional");
    if (!optional) return t.skip("no optional paper on this stage");
    const a1 = await fx.send([...fx.required, optional.code]);
    for (const code of fx.required)
      assert.equal((await m.actions.decide(decision(fx, a1, code), reviewer, store)).ok, true);
    assert.equal((await m.actions.decide(fixOf(fx, a1, optional.code), reviewer, store)).ok, true);
    const s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "changes_requested" });
    assert.equal(s.step, "completed");
  });
});

test("db rule 5 (08.4): a reopen after a newer send of other papers stamps clock_timestamp(); the attempt and stage move to changes_requested at once", opts, async () => {
  await rolledBack(async (run, store, fx) => {
    const [one, two, ...others] = fx.required;
    // Attempt 1 holds two papers: both approved → attempt approved; the rest are To do.
    const a1 = await fx.send([one, two]);
    await m.actions.decide(decision(fx, a1, one), reviewer, store);
    await m.actions.decide(decision(fx, a1, two), reviewer, store);
    let s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "approved" });
    // 08.4 stage rule: required papers still To do keep the stage current.
    assert.equal(s.step, others.length > 0 ? "current" : "completed");
    if (others.length === 0) return;

    // The student sends attempt 2 (stamped later than this transaction began, as a send that
    // committed while the reopen waited on the journey lock would be).
    await run(m.Prisma.sql`UPDATE task_steps SET status = 'submitted' WHERE id = ${fx.stepId}::uuid`);
    const a2 = await fx.send(others);
    const reopen = await m.actions.decide(
      fixOf(fx, a1, one, { expectedPaperCount: 1, intent: "reopen" }),
      reviewer,
      store,
    );
    assert.equal(reopen.ok, true);
    const [stamp] = rowsOf(
      await run(m.Prisma.sql`
      SELECT r.reviewed_at > a.submitted_at AS later
      FROM submission_reviews r, submission a
      WHERE r.id = ${reopen.ok ? reopen.reviewId : ""}::uuid AND a.id = ${a2}::uuid`),
    );
    assert.equal(stamp.later, true);
    s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "changes_requested", 2: "submitted" });
    assert.equal(s.step, "changes_requested");

    // Approving all of attempt 2 closes it; the reopened paper keeps the stage open.
    for (const code of others)
      assert.equal((await m.actions.decide(decision(fx, a2, code), reviewer, store)).ok, true);
    s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "changes_requested", 2: "approved" });
    assert.equal(s.step, "changes_requested");
  });
});

test("db 08.4: one paper per attempt, several open on one stage: decide each, PAPER_CHECKING, reopen while another is open, last approval completes", opts, async () => {
  await rolledBack(async (run, store, fx) => {
    const [one, two, three, ...rest] = fx.required;
    assert.ok(three, "needs three required papers");
    await run(m.Prisma.sql`UPDATE task_steps SET status = 'current' WHERE id = ${fx.stepId}::uuid`);
    const a1 = await fx.send([one]);
    const a2 = await fx.send([two]);
    // Approving one closes only its attempt; the other stays open; To do papers keep the stage current.
    assert.equal((await m.actions.decide(decision(fx, a1, one), reviewer, store)).ok, true);
    let s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "approved", 2: "submitted" });
    assert.equal(s.step, "current");
    // A paper in an open attempt can't be reopened.
    assert.deepEqual(
      await m.actions.decide(fixOf(fx, a2, two, { intent: "reopen" }), reviewer, store),
      { ok: false, code: "PAPER_CHECKING" },
    );
    // A Fix while nothing else is open: stage changes_requested at once.
    assert.equal((await m.actions.decide(fixOf(fx, a2, two), reviewer, store)).ok, true);
    s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "approved", 2: "changes_requested" });
    assert.equal(s.step, "changes_requested");
    // The Fix closed the one-paper attempt: it can't be switched to Approve.
    assert.deepEqual(
      await m.actions.decide(decision(fx, a2, two, { expectedPaperCount: 1 }), reviewer, store),
      { ok: false, code: "STALE_ATTEMPT" },
    );
    // Reopen an approved paper while another paper's attempt is open.
    const a3 = await fx.send([three]);
    assert.equal(
      (await m.actions.decide(fixOf(fx, a1, one, { expectedPaperCount: 1, intent: "reopen" }), reviewer, store)).ok,
      true,
    );
    s = await statuses(run, fx);
    assert.deepEqual(s.attempts, { 1: "changes_requested", 2: "changes_requested", 3: "submitted" });
    assert.equal(s.step, "changes_requested");
    // Resend the two, send the rest one by one, approve each: the last approval completes.
    const open = [
      [a3, three],
      [await fx.send([one]), one],
      [await fx.send([two]), two],
    ];
    for (const code of rest) open.push([await fx.send([code]), code]);
    for (const [id, code] of open) {
      s = await statuses(run, fx);
      assert.notEqual(s.step, "completed", `before ${code}`);
      assert.equal((await m.actions.decide(decision(fx, id, code), reviewer, store)).ok, true, code);
    }
    s = await statuses(run, fx);
    assert.equal(s.step, "completed");
    assert.equal(s.stepDone, true);
  });
});

test("db rule 5: a decision waits on the journey row lock held by another transaction", opts, async () => {
  let released = false;
  let lockHeld!: () => void;
  const held = new Promise<void>((resolve) => (lockHeld = resolve));
  let release!: () => void;
  const releaseNow = new Promise<void>((resolve) => (release = resolve));
  // Transaction A: holds the journey lock (as a student's send does) until released, then rolls back.
  const a = assert.rejects(
    m.sql.dbTransact(async (run) => {
      await run(m.Prisma.sql`
        SELECT id FROM student_journeys WHERE student_id = ${STUDENT} AND status = 'active' FOR UPDATE`);
      lockHeld();
      await releaseNow;
      released = true;
      throw new Rollback();
    }),
    Rollback,
  );
  await held;
  // Transaction B: a decision; it must block on the lock before reading anything.
  let finishedWhileHeld = false;
  const b = assert.rejects(
    m.sql.dbTransact(async (run) => {
      const store: DecideStore = { transact: (f) => f(m.actions.sqlDecideTx(run)) };
      const result = await m.actions.decide(
        {
          studentId: STUDENT,
          submissionId: "00000000-0000-4000-8000-000000000000",
          paperId: "00000000-0000-4000-8000-000000000001",
          expectedPaperCount: 0,
          intent: "decide",
          decision: "approved",
          reasons: [],
        },
        reviewer,
        store,
      );
      finishedWhileHeld = !released;
      assert.deepEqual(result, { ok: false, code: "NOT_FOUND" });
      throw new Rollback();
    }),
    Rollback,
  );
  await new Promise((resolve) => setTimeout(resolve, 1500));
  release();
  await Promise.all([a, b]);
  assert.equal(finishedWhileHeld, false);
});

test("db: STALE_ATTEMPT when the plan was replaced (attempt off the active checklist)", opts, async () => {
  await rolledBack(async (run, store, fx) => {
    const a1 = await fx.send([fx.required[0]]);
    await run(m.Prisma.sql`
      INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, visa_id,
        university_program_id, template_revision, plan_snapshot, assigned_by, assignment_reason)
      SELECT gen_random_uuid(), journey_id, booking_id, plan_version + 1000, route_id, visa_id,
        university_program_id, template_revision, plan_snapshot, assigned_by, 'plan_replacement'
      FROM student_checklists c WHERE c.id = (SELECT active_checklist_id FROM student_journeys WHERE id = ${fx.journeyId})`);
    await run(m.Prisma.sql`
      UPDATE student_journeys j SET previous_checklist_id = active_checklist_id,
        active_checklist_id = (SELECT c.id FROM student_checklists c WHERE c.journey_id = j.id
          ORDER BY c.plan_version DESC LIMIT 1)
      WHERE id = ${fx.journeyId}`);
    assert.deepEqual(await m.actions.decide(decision(fx, a1, fx.required[0]), reviewer, store), {
      ok: false,
      code: "STALE_ATTEMPT",
    });
  });
});

test("db: NOT_FOUND for a staff id or another student's id with a valid submission; PAPER_NOT_IN_ATTEMPT for another stage's paper", opts, async () => {
  await rolledBack(async (run, store, fx) => {
    const code = fx.required[0];
    const a1 = await fx.send([code]);
    // lockJourney requires users.role = 'student'.
    assert.deepEqual(
      await m.actions.decide({ ...decision(fx, a1, code), studentId: reviewer }, reviewer, store),
      { ok: false, code: "NOT_FOUND" },
    );
    // On another test student, UAT student 13 is the other student; on 13, the first other one.
    const [other] =
      STUDENT !== 13
        ? [{ id: 13 }]
        : rowsOf(
            await run(m.Prisma.sql`
      SELECT j.student_id AS id FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
      WHERE j.status = 'active' AND j.student_id <> ${STUDENT} ORDER BY j.student_id LIMIT 1`),
          );
    assert.ok(other, "needs a second student with an active journey");
    assert.deepEqual(
      await m.actions.decide({ ...decision(fx, a1, code), studentId: Number(other.id) }, reviewer, store),
      { ok: false, code: "NOT_FOUND" },
    );
    const [elsewhere] = rowsOf(
      await run(m.Prisma.sql`
      SELECT p.id::text FROM task_papers p JOIN task_steps s ON s.id = p.task_step_id
      WHERE s.task_id = ${fx.taskId}::uuid AND s.id <> ${fx.stepId}::uuid AND p.paper_code = ${code}
      LIMIT 1`),
    );
    assert.ok(elsewhere, "needs another stage holding the same paper code");
    assert.deepEqual(
      await m.actions.decide({ ...decision(fx, a1, code), paperId: String(elsewhere.id) }, reviewer, store),
      { ok: false, code: "PAPER_NOT_IN_ATTEMPT" },
    );
  });
});

test("db 08.4: completing a stage unlocks the next by the stage rule over its carried papers (Fix → changes_requested; all Approved → completed)", opts, async (t) => {
  for (const flagged of [true, false]) {
    await rolledBack(async (run, store, fx) => {
      const prev = await fx.previous();
      if (!prev) return t.skip("the fixture stage is the first one");
      const [first, ...others] = fx.required;
      // This stage sits locked with its papers already decided (as a carried stage would).
      await run(m.Prisma.sql`UPDATE task_steps SET status = 'locked' WHERE id = ${fx.stepId}::uuid`);
      const a1 = await fx.send(fx.required);
      for (const code of others)
        assert.equal((await m.actions.decide(decision(fx, a1, code), reviewer, store)).ok, true, code);
      const last = flagged ? fixOf(fx, a1, first) : decision(fx, a1, first);
      assert.equal((await m.actions.decide(last, reviewer, store)).ok, true);
      let s = await statuses(run, fx);
      assert.equal(s.step, "locked", "a decision never moves a locked stage");
      // The previous stage completes with one open attempt: this stage unlocks by the stage rule.
      await run(m.Prisma.sql`UPDATE task_steps SET status = 'submitted', completed_at = NULL WHERE id = ${prev.stepId}::uuid`);
      const b1 = await prev.send(prev.required);
      for (const code of prev.required)
        assert.equal((await m.actions.decide(decision(prev, b1, code), reviewer, store)).ok, true, code);
      assert.equal((await statuses(run, prev)).step, "completed");
      s = await statuses(run, fx);
      assert.equal(s.step, flagged ? "changes_requested" : "completed");
      assert.equal(s.stepDone, !flagged);
      if (!flagged && s.nextStep !== null) assert.equal(s.nextStep, "current");
    });
  }
});
