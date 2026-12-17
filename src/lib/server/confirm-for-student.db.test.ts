// 36.4 Staff confirms and choices on real Postgres: the three actions through sqlConfirmTx, recordInTx and
// the step_records_writer trigger, each test inside one transaction that always rolls back (nothing may
// stay). UAT Student 4 (1868) only; its steps are set open inside the transaction. The held-lock test
// runs two connections and rolls both back. Row counts for 1868 are compared before and after the file.
// Run: REVIEW_DB_TEST=1 (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1", concurrency: false };
const STUDENT = 1868;
/** The UAT admin (the staff that confirms). */
const UAT_ADMIN = 200;

type Mods = {
  db: typeof import("./db").db;
  sql: typeof import("./sql");
  c: typeof import("./confirm-for-student");
  records: typeof import("./step-records");
  status: typeof import("@/shared/checklist/status");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
type RunSql = import("./sql").RunSql;
class Rollback extends Error {}

/** Per-student counts (this student only): records, notifications, attempts, step statuses. */
async function snapshot(run: RunSql) {
  const sql = m.Prisma.sql;
  const [row] = await run(sql`
    SELECT
      (SELECT count(*)::int FROM step_records r JOIN student_journeys j ON j.id = r.journey_id WHERE j.student_id = ${STUDENT}::int) AS records,
      (SELECT count(*)::int FROM notifications n WHERE n.student_id = ${STUDENT}::int) AS notifications,
      (SELECT count(*)::int FROM submission a JOIN tasks t ON t.id = a.task_id JOIN student_journeys j ON j.id = t.journey_id WHERE j.student_id = ${STUDENT}::int) AS attempts,
      (SELECT md5(string_agg(s.id::text || s.status::text, ',' ORDER BY s.id)) FROM task_steps s JOIN tasks t ON t.id = s.task_id
        JOIN student_journeys j ON j.id = t.journey_id WHERE j.student_id = ${STUDENT}::int) AS steps,
      (SELECT current_stage::text || COALESCE(current_stage_key, '') FROM student_journeys WHERE student_id = ${STUDENT}::int AND status = 'active') AS stage`);
  return row;
}
let start: unknown;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    sql: await import("./sql"),
    c: await import("./confirm-for-student"),
    records: await import("./step-records"),
    status: await import("@/shared/checklist/status"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  start = await snapshot(m.sql.runDb);
});

after(async () => {
  if (!enabled) return;
  assert.deepEqual(await snapshot(m.sql.runDb), start, "nothing stays for the test student");
});

async function rolledBack(body: (ctx: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (t) => {
        await body(await setup((query) => t.$queryRaw<unknown[]>(query)));
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

async function setup(run: RunSql) {
  const sql = m.Prisma.sql;
  const [admin] = await run(sql`
    SELECT id FROM users WHERE id = ${UAT_ADMIN}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL`);
  const staff = z.object({ id: z.number() }).parse(admin).id;
  const [otherRow] = await run(sql`
    SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL AND id <> ${UAT_ADMIN}::int
    ORDER BY id LIMIT 1`);
  const other = z.object({ id: z.number() }).parse(otherRow).id;
  const [j] = await run(sql`
    SELECT j.id, j.active_checklist_id::text AS "checklistId" FROM student_journeys j
    WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
  const journey = z.object({ id: z.string(), checklistId: z.string() }).parse(j);
  const stepOf = async (key: string) => {
    const [row] = await run(sql`
      SELECT s.id::text, s.task_id::text AS "taskId", s.status::text AS status, t.status::text AS "taskStatus"
      FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id JOIN task_steps s ON s.task_id = t.id
      WHERE ct.checklist_id = ${journey.checklistId}::uuid AND s.step_key = ${key}`);
    return z.object({ id: z.string(), taskId: z.string(), status: z.string(), taskStatus: z.string() }).parse(row);
  };
  const setStep = async (key: string, status: string) => {
    const s = await stepOf(key);
    await run(sql`UPDATE task_steps SET status = ${status}::workflow_status,
      completed_at = ${status === "completed" ? sql`now()` : sql`NULL`} WHERE id = ${s.id}::uuid RETURNING id`);
    await run(sql`UPDATE tasks SET status = 'current', completed_at = NULL WHERE id = ${s.taskId}::uuid AND status = 'locked' RETURNING id`);
  };
  const recordsOn = async (key: string) =>
    z.array(z.object({ id: z.string(), kind: z.string(), outcome: z.string().nullable(), details: z.record(z.string(), z.unknown()), recordedBy: z.number(), staffNote: z.string().nullable() }))
      .parse(await run(sql`
        SELECT r.id::text, r.kind, r.outcome, r.details, r.recorded_by AS "recordedBy", r.staff_note AS "staffNote"
        FROM step_records r WHERE r.task_step_id = ${(await stepOf(key)).id}::uuid ORDER BY r.recorded_at, r.id`));
  /** The student's staff_confirmed rows written in this transaction (this student only). */
  const confirmedRows = async () =>
    z.array(z.object({ id: z.string(), actorId: z.number(), payload: z.record(z.string(), z.unknown()), target: z.record(z.string(), z.unknown()), dedupeKey: z.string(), notified: z.boolean() }))
      .parse(await run(sql`
        SELECT n.id::text, n.actor_id AS "actorId", n.payload, n.target, n.dedupe_key AS "dedupeKey", n.notified FROM notifications n
        WHERE n.student_id = ${STUDENT}::int AND n.audience = 'student' AND n.event_code = 'staff_confirmed' AND n.created_at >= now()`));
  /** Every staff_confirmed row written in this transaction, any student (no other student gets one). */
  const anyConfirmed = async () =>
    z.object({ n: z.number() }).parse((await run(sql`
      SELECT count(*)::int AS n FROM notifications WHERE event_code = 'staff_confirmed' AND created_at >= now()`))[0]).n;
  /**
   * The student's list as the app reads it: a mirror of meetta-v3 server/notifications/repository.ts
   * listSql (same SELECT; $1 = this student, $2 = null, $3 = 50), as in send-for-student.db.test.ts.
   */
  const appList = async () =>
    z.array(z.object({ id: z.string(), event_code: z.string(), payload: z.record(z.string(), z.unknown()), target: z.unknown() }).loose())
      .parse(await run(sql`
        SELECT n.id::text AS id, n.event_code,
          CASE WHEN n.event_code = 'announcement'
            THEN jsonb_build_object('announcementId', n.payload->'announcementId', 'title', jsonb_build_object('en', a.title))
            ELSE n.payload END AS payload,
          n.target, n.created_at, n.read_at
        FROM notifications n
        LEFT JOIN announcements a ON n.event_code = 'announcement' AND a.id = (n.payload->>'announcementId')::bigint
        WHERE n.audience = 'student' AND n.student_id = ${STUDENT}::int
          AND (${null}::bigint IS NULL OR (n.created_at, n.id) < (
            SELECT b.created_at, b.id FROM notifications b
            WHERE b.audience = 'student' AND b.student_id = ${STUDENT}::int AND b.id = ${null}::bigint))
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ${50}::int`));
  const stage = async () => {
    const [row] = await run(sql`SELECT current_stage::text AS stage, current_stage_key AS key FROM student_journeys WHERE id = ${journey.id}`);
    return z.object({ stage: z.string(), key: z.string().nullable() }).parse(row);
  };
  /** Runs `statement` expecting the database to refuse it; the transaction carries on (savepoint). */
  const refused = async (statement: import("./generated/prisma/client").Prisma.Sql, pattern?: RegExp) => {
    await run(sql`SAVEPOINT refused`);
    await assert.rejects(run(statement), pattern ?? /./);
    await run(sql`ROLLBACK TO SAVEPOINT refused`);
  };
  const pushes: unknown[] = [];
  const logs: string[] = [];
  const store = { transact: <T>(fn: (tx: import("./confirm-for-student").ConfirmTx) => Promise<T>) => fn(m.c.sqlConfirmTx(run)) };
  const deps = (staffId = staff) => ({
    getStaff: async () => ({ userId: staffId }), store, push: (p: unknown) => void pushes.push(p), log: (l: string) => void logs.push(l),
  });
  const input = async (key: string, expectedLatestId: string | null = null, requestId = randomUUID()) => ({
    studentId: STUDENT, stepId: (await stepOf(key)).id, requestId, expectedLatestId,
  });
  /** A staff-added Documents task with a student/manual and a meetta/manual confirmation step. */
  const staffAdded = async () => {
    const title = JSON.stringify({ title: { en: "UAT 36 db test", mm: "" } });
    const [task] = z.array(z.object({ id: z.string() })).parse(await run(sql`
      INSERT INTO tasks (journey_id, task_key, template_revision, stage, sort_order, actor, completion, required, content, config, status)
      VALUES (${journey.id}, 'uat36-dbtest', 1, 'documents', 99, 'student', 'children', false, ${title}::jsonb, '{}'::jsonb, 'current')
      RETURNING id::text`));
    const step = async (key: string, actor: string, order: number) => {
      const [row] = z.array(z.object({ id: z.string() })).parse(await run(sql`
        INSERT INTO task_steps (task_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
        VALUES (${task.id}::uuid, ${key}, ${order}, 'confirmation'::workflow_kind, ${actor}::workflow_actor, 'manual'::completion_mode,
          true, ${title}::jsonb, '{}'::jsonb, 'current')
        RETURNING id::text`));
      return row.id;
    };
    const confirm = await step("uat36-dbtest-confirm", "student", 0);
    const staffStep = await step("uat36-dbtest-staff", "meetta", 1);
    await run(sql`
      INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
      VALUES (${journey.checklistId}::uuid, ${journey.id}, 'uat36-dbtest', ${task.id}::uuid)`);
    return { task: task.id, confirm, staffStep };
  };
  return { run, sql, staff, other, journey, stepOf, setStep, recordsOn, confirmedRows, anyConfirmed, appList, stage, refused, pushes, logs, deps, input, staffAdded };
}

test("Before flight: staff step_confirmed, completed, Confirm arrival opens; one staff_confirmed row in the app's list; replay; REQUEST_REUSED", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("book-flight", "completed");
    await c.setStep("before-flight", "current");
    await c.setStep("confirm-arrival", "locked");
    const input = await c.input("before-flight");
    const r = await m.c.confirmForStudent(input, c.deps());
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r, { ok: true, recordId: r.recordId, replayed: false, unchanged: false });
    assert.deepEqual((await c.recordsOn("before-flight")).map((x) => [x.id, x.kind, x.outcome, x.details, x.recordedBy, x.staffNote]), [
      [r.recordId, "step_confirmed", null, {}, c.staff, null],
    ]);
    assert.equal((await c.stepOf("before-flight")).status, "completed");
    assert.equal((await c.stepOf("confirm-arrival")).status, "current");

    const rows = await c.confirmedRows();
    assert.equal(rows.length, 1);
    assert.equal(await c.anyConfirmed(), 1, "no other student got a row");
    const step = await c.stepOf("before-flight");
    assert.deepEqual(rows[0].payload, { taskId: step.taskId, stepId: step.id, title: rows[0].payload.title });
    assert.deepEqual(z.record(z.string(), z.string()).parse(rows[0].payload.title).en, "Before you fly");
    assert.deepEqual(rows[0].target, { kind: "task", id: step.taskId, stageKey: rows[0].target.stageKey, stepKey: "before-flight" });
    assert.equal(rows[0].dedupeKey, `staff-confirmed-${r.recordId}`);
    assert.equal(rows[0].actorId, c.staff);
    assert.equal(rows[0].notified, true);
    assert.deepEqual(c.pushes, [{ studentId: STUDENT, notificationId: rows[0].id, actorId: c.staff }]);
    assert.match(c.logs[0], new RegExp(`^confirm_for_student actor=${c.staff} student=${STUDENT} journey=\\S+ step=${step.id} record=${r.recordId}$`));
    const listed = (await c.appList()).filter((n) => n.event_code === "staff_confirmed");
    assert.equal(listed.length, 1);
    assert.deepEqual(Object.keys(listed[0].payload).sort(), ["stepId", "taskId", "title"]);

    // Replay: the first result; no second row or notification; the stored row is pushed again.
    assert.deepEqual(await m.c.confirmForStudent(input, c.deps()), { ok: true, recordId: r.recordId, replayed: true, unchanged: false });
    assert.equal((await c.recordsOn("before-flight")).length, 1);
    assert.equal((await c.confirmedRows()).length, 1);
    assert.deepEqual(c.pushes[1], c.pushes[0]);
    // The same requestId from another staff member.
    assert.deepEqual(await m.c.confirmForStudent(input, c.deps(c.other)), { ok: false, code: "REQUEST_REUSED" });
  });
});

test("Confirm arrival: the arrival task completes and both stage columns move (as 36.2's ARC)", opts, async () => {
  await rolledBack(async (c) => {
    // Every task before Study done, Arrival's other steps done: the confirm completes Arrival.
    await c.run(c.sql`UPDATE tasks t SET status = 'completed', completed_at = now() FROM student_checklist_tasks ct
      WHERE ct.task_id = t.id AND ct.checklist_id = ${c.journey.checklistId}::uuid AND COALESCE(t.stage_key, t.stage::text) <> 'study'
      RETURNING t.id`);
    await c.run(c.sql`UPDATE task_steps s SET status = 'completed', completed_at = now() FROM student_checklist_tasks ct, tasks t
      WHERE ct.task_id = s.task_id AND t.id = s.task_id AND ct.checklist_id = ${c.journey.checklistId}::uuid
        AND COALESCE(t.stage_key, t.stage::text) <> 'study' RETURNING s.id`);
    const arrival = await c.stepOf("confirm-arrival");
    await c.run(c.sql`UPDATE tasks SET status = 'current', completed_at = NULL WHERE id = ${arrival.taskId}::uuid RETURNING id`);
    await c.setStep("confirm-arrival", "current");
    const before = await c.stage();
    const r = await m.c.confirmForStudent(await c.input("confirm-arrival"), c.deps());
    assert.ok(r.ok, JSON.stringify(r));
    const after = await c.stepOf("confirm-arrival");
    assert.deepEqual([after.status, after.taskStatus], ["completed", "completed"]);
    const now = await c.stage();
    assert.notDeepEqual(now, before, "the stage moved");
    assert.deepEqual(now, { stage: "study", key: null }, "both stage columns written (a built-in stage keeps current_stage_key null)");
    assert.equal((await c.confirmedRows()).length, 1);
  });
});

test("a completed step: STEP_NOT_OPEN, no row, no notification; someone confirmed first: STALE (checked before the status)", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("before-flight", "completed");
    assert.deepEqual(await m.c.confirmForStudent(await c.input("before-flight"), c.deps()), { ok: false, code: "STEP_NOT_OPEN" });
    assert.equal((await c.recordsOn("before-flight")).length, 0);
    assert.equal((await c.confirmedRows()).length, 0);
    // The student confirmed while the dialog was open (their own row, through the trigger).
    await c.setStep("confirm-arrival", "current");
    const arrival = await c.stepOf("confirm-arrival");
    await c.run(c.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
      VALUES (${arrival.id}::uuid, ${arrival.taskId}::uuid, ${c.journey.id}, 'step_confirmed', NULL, '{}'::jsonb, ${STUDENT}::int, gen_random_uuid())
      RETURNING id`);
    await c.setStep("confirm-arrival", "completed");
    assert.deepEqual(await m.c.confirmForStudent(await c.input("confirm-arrival", null), c.deps()), { ok: false, code: "STALE" });
    assert.equal((await c.recordsOn("confirm-arrival")).length, 1);
    assert.equal((await c.confirmedRows()).length, 0);
    assert.equal(c.pushes.length, 0);
  });
});

test("Visa papers: REQUIRED_PAPERS_MISSING with a required paper short; finished once none is short (from changes_requested)", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("visa-number", "completed");
    await c.setStep("tb-test", "completed");
    await c.setStep("visa-papers", "current");
    const papers = await c.stepOf("visa-papers");
    // One required paper with no attempt: short.
    await c.run(c.sql`UPDATE task_papers SET requirement = 'optional' WHERE task_step_id = ${papers.id}::uuid RETURNING id`);
    await c.run(c.sql`UPDATE task_papers SET requirement = 'required', config = config - 'owner'
      WHERE id = (SELECT id FROM task_papers WHERE task_step_id = ${papers.id}::uuid ORDER BY paper_code LIMIT 1) RETURNING id`);
    assert.deepEqual(await m.c.confirmForStudent(await c.input("visa-papers"), c.deps()), { ok: false, code: "REQUIRED_PAPERS_MISSING" });
    assert.equal((await c.recordsOn("visa-papers")).length, 0);
    // No required paper left: every required paper is Approved (vacuously), as the student's finish-papers.
    await c.run(c.sql`UPDATE task_papers SET requirement = 'optional' WHERE task_step_id = ${papers.id}::uuid RETURNING id`);
    await c.setStep("visa-papers", "changes_requested");
    await c.setStep("embassy-submit", "locked");
    const r = await m.c.confirmForStudent(await c.input("visa-papers"), c.deps());
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await c.stepOf("visa-papers")).status, "completed");
    assert.equal((await c.stepOf("embassy-submit")).status, "current");
    assert.deepEqual((await c.recordsOn("visa-papers")).map((x) => [x.kind, x.recordedBy]), [["step_confirmed", c.staff]]);
    assert.equal((await c.confirmedRows()).length, 1);
  });
});

test("TB hospital: outside the list INVALID; chosen (no status change, hospital push target); same again: no write; the student changed it: STALE", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("visa-number", "completed");
    await c.setStep("tb-test", "current");
    const tb = await c.stepOf("tb-test");
    await c.run(c.sql`UPDATE task_steps SET config = jsonb_set(COALESCE(config, '{}'::jsonb), '{acceptedHospitals}', '["nine-star","bawga"]'::jsonb)
      WHERE id = ${tb.id}::uuid RETURNING id`);
    const prior = (await c.recordsOn("tb-test")).at(-1)?.id ?? null;
    assert.deepEqual(await m.c.chooseHospitalForStudent({ ...(await c.input("tb-test", prior)), hospitalId: "mandalar" }, c.deps()), { ok: false, code: "INVALID" });
    const r = await m.c.chooseHospitalForStudent({ ...(await c.input("tb-test", prior)), hospitalId: "bawga" }, c.deps());
    assert.ok(r.ok, JSON.stringify(r));
    const written = (await c.recordsOn("tb-test")).at(-1);
    assert.deepEqual([written?.id, written?.kind, written?.details, written?.recordedBy], [r.recordId, "tb_hospital", { hospitalId: "bawga" }, c.staff]);
    assert.equal((await c.stepOf("tb-test")).status, "current");
    const rows = await c.confirmedRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].target.stepKey, "tb-test");
    const count = (await c.recordsOn("tb-test")).length;
    // The same hospital again: the existing record, nothing written or sent.
    assert.deepEqual(
      await m.c.chooseHospitalForStudent({ ...(await c.input("tb-test", r.recordId)), hospitalId: "bawga" }, c.deps()),
      { ok: true, recordId: r.recordId, replayed: false, unchanged: true },
    );
    assert.equal((await c.recordsOn("tb-test")).length, count);
    assert.equal((await c.confirmedRows()).length, 1);
    // The student chose another hospital meanwhile (their own row): the staff dialog is stale.
    await c.run(c.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
      VALUES (${tb.id}::uuid, ${tb.taskId}::uuid, ${c.journey.id}, 'tb_hospital', NULL, '{"hospitalId":"nine-star"}'::jsonb, ${STUDENT}::int, gen_random_uuid())
      RETURNING id`);
    assert.deepEqual(
      await m.c.chooseHospitalForStudent({ ...(await c.input("tb-test", r.recordId)), hospitalId: "bawga" }, c.deps()),
      { ok: false, code: "STALE" },
    );
    assert.equal((await c.confirmedRows()).length, 1);
  });
});

test("Mark done for student on a staff-added student/manual confirmation step; markItemDone and a meetta step refuse; Undo done still works", opts, async () => {
  await rolledBack(async (c) => {
    const fx = await c.staffAdded();
    const base = (stepId: string, expectedLatestId: string | null = null) => ({ studentId: STUDENT, stepId, requestId: randomUUID(), expectedLatestId });
    const recordDeps = { getStaff: async () => ({ userId: c.staff }), store: { transact: <T>(fn: (tx: import("./step-records").StepRecordTx) => Promise<T>) => fn(m.records.sqlStepRecordTx(c.run)) } };
    // The generic 35.4 Mark done (with a date, no notification) stays closed on a confirmation step.
    assert.deepEqual(await m.records.markItemDone({ ...base(fx.confirm), doneOn: "2026-12-01" }, recordDeps), { ok: false, code: "INVALID" });
    assert.deepEqual(await m.c.markItemDoneForStudent(base(fx.staffStep), c.deps()), { ok: false, code: "INVALID" });
    const r = await m.c.markItemDoneForStudent(base(fx.confirm), c.deps());
    assert.ok(r.ok, JSON.stringify(r));
    const [row] = await c.run(c.sql`SELECT kind, outcome, details, recorded_by AS "recordedBy" FROM step_records WHERE id = ${r.recordId}::uuid`);
    assert.deepEqual(row, { kind: "item_done", outcome: "done", details: { doneOn: m.status.yangonToday() }, recordedBy: c.staff });
    const [st] = await c.run(c.sql`SELECT status::text AS s FROM task_steps WHERE id = ${fx.confirm}::uuid`);
    assert.deepEqual(st, { s: "completed" });
    const rows = await c.confirmedRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].target.stepKey, "uat36-dbtest-confirm");
    // Done now: STEP_NOT_OPEN with the right expectedLatestId; Undo done (35.4) reopens it.
    assert.deepEqual(await m.c.markItemDoneForStudent(base(fx.confirm, r.recordId), c.deps()), { ok: false, code: "STEP_NOT_OPEN" });
    const undo = await m.records.undoItemDone(base(fx.confirm, r.recordId), recordDeps);
    assert.ok(undo.ok, JSON.stringify(undo));
    // A student still cannot write item_done (trigger).
    await c.refused(c.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
      VALUES (${fx.confirm}::uuid, ${fx.task}::uuid, ${c.journey.id}, 'item_done', 'done', ${JSON.stringify({ doneOn: m.status.yangonToday() })}::jsonb,
        ${STUDENT}::int, gen_random_uuid())`);
  });
});

test("the trigger refuses staff step_confirmed on another step and tb_hospital off tb-test; recordStepOutcome refuses both kinds", opts, async () => {
  await rolledBack(async (c) => {
    const insert = (key: string, kind: string, details: string) =>
      c.stepOf(key).then((s) => c.sql`
        INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
        VALUES (${s.id}::uuid, ${s.taskId}::uuid, ${c.journey.id}, ${kind}, NULL, ${details}::jsonb, ${c.staff}::int, gen_random_uuid())`);
    await c.refused(await insert("topik:study", "step_confirmed", "{}"));
    await c.refused(await insert("book-flight", "step_confirmed", "{}"));
    await c.refused(await insert("visa-papers", "tb_hospital", '{"hospitalId":"bawga"}'));
    // The staff rows the 36.4 SQL allows go through (rolled back with the test).
    await c.run(await insert("before-flight", "step_confirmed", "{}"));
    await c.run(await insert("tb-test", "tb_hospital", '{"hospitalId":"bawga"}'));
    await c.setStep("before-flight", "current");
    const recordDeps = { getStaff: async () => ({ userId: c.staff }), store: { transact: <T>(fn: (tx: import("./step-records").StepRecordTx) => Promise<T>) => fn(m.records.sqlStepRecordTx(c.run)) } };
    const generic = async (key: string, kind: string, details: Record<string, unknown>) =>
      m.records.recordStepOutcome({ stepId: (await c.stepOf(key)).id, kind, details, requestId: randomUUID(), expectedLatestId: null, studentId: STUDENT }, recordDeps);
    assert.deepEqual(await generic("before-flight", "step_confirmed", {}), { ok: false, code: "INVALID" });
    assert.deepEqual(await generic("tb-test", "tb_hospital", { hospitalId: "bawga" }), { ok: false, code: "INVALID" });
  });
});

test("a deactivated student: STUDENT_DEACTIVATED, nothing written", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("before-flight", "current");
    await c.run(c.sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${STUDENT} WHERE id = ${STUDENT} RETURNING id`);
    assert.deepEqual(await m.c.confirmForStudent(await c.input("before-flight"), c.deps()), { ok: false, code: "STUDENT_DEACTIVATED" });
  });
});

test("a student write holding the journey lock: the staff confirm waits, times out STALE, and writes no second row", opts, async () => {
  const sql = m.Prisma.sql;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let locked!: (ids: { stepId: string }) => void;
  const lockedP = new Promise<{ stepId: string }>((r) => (locked = r));
  // Connection A: the student's confirm, uncommitted, holding the journey row lock.
  const held = m.db.$transaction(
    async (t) => {
      const run: RunSql = (q) => t.$queryRaw<unknown[]>(q);
      const [row] = await run(sql`
        SELECT j.id, s.id::text AS "stepId", s.task_id::text AS "taskId" FROM student_journeys j
          JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
          JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = 'before-flight'
        WHERE j.student_id = ${STUDENT}::int AND j.status = 'active' FOR UPDATE OF j`);
      const at = z.object({ id: z.string(), stepId: z.string(), taskId: z.string() }).parse(row);
      await run(sql`
        INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
        VALUES (${at.stepId}::uuid, ${at.taskId}::uuid, ${at.id}, 'step_confirmed', NULL, '{}'::jsonb, ${STUDENT}::int, gen_random_uuid())
        RETURNING id`);
      locked({ stepId: at.stepId });
      await gate;
      throw new Rollback();
    },
    { maxWait: 30_000, timeout: 60_000 },
  );
  try {
    const { stepId } = await lockedP;
    // Connection B: the staff action in its own transaction, always rolled back.
    const store: import("./confirm-for-student").ConfirmStore = {
      async transact<T>(fn: (tx: import("./confirm-for-student").ConfirmTx) => Promise<T>): Promise<T> {
        const out: T[] = [];
        try {
          await m.sql.dbTransact(async (run) => {
            out.push(await fn(m.c.sqlConfirmTx(run)));
            throw new Rollback();
          });
        } catch (error) {
          if (!(error instanceof Rollback)) throw error;
        }
        if (out.length !== 1) throw new Error("no result");
        return out[0];
      },
    };
    const pushes: unknown[] = [];
    const r = await m.c.confirmForStudent(
      { studentId: STUDENT, stepId, requestId: randomUUID(), expectedLatestId: null },
      { getStaff: async () => ({ userId: UAT_ADMIN }), store, push: (p) => void pushes.push(p), log: () => {} },
    );
    assert.deepEqual(r, { ok: false, code: "STALE" });
    assert.equal(pushes.length, 0);
  } finally {
    release();
    await assert.rejects(held, Rollback);
  }
});
