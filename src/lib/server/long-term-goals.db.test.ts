// The Long-term goals reader on real Postgres, each test inside one transaction that always rolls back
// (nothing stays). Uses UAT student 13 (TOPIK and bank tasks) and permanent test student 1111 (journey,
// no checklist) for another journey's row. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const JOURNEY = "1c5441ea-ee97-429b-abc4-7b0c0a545916";
const STUDENT = 13;
const OTHER_STUDENT = 1111;

type Mods = {
  db: typeof import("./db").db;
  goals: typeof import("./long-term-goals");
  checklist: typeof import("./student-checklist");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    goals: await import("./long-term-goals"),
    checklist: await import("./student-checklist"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;
type Ctx = { run: RunSql; staffId: number; staffName: string; checklistSession: () => Promise<unknown> };

async function rolledBack(body: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const [admin] = await run(m.Prisma.sql`
          SELECT id, name::text AS name FROM users
          WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`);
        const staff = z.object({ id: z.number(), name: z.string() }).parse(admin);
        const [j] = await run(m.Prisma.sql`SELECT active_checklist_id::text AS id FROM student_journeys WHERE id = ${JOURNEY}`);
        const checklistId = z.object({ id: z.string() }).parse(j).id;
        // The checklist process view's session (student-checklist.ts) on the same transaction.
        const checklistSession = async () => (await m.checklist.sqlChecklistStore(tx).tree(checklistId, JOURNEY)).session;
        await body({ run, staffId: staff.id, staffName: staff.name, checklistSession });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

const sql = (strings: TemplateStringsArray, ...values: unknown[]) => m.Prisma.sql(strings, ...values);

/** A step_records row on student 13's copy of `stepKey` in the active checklist. */
async function insertRecord(run: RunSql, stepKey: string, kind: string, details: object, recordedBy: number) {
  await run(sql`
    INSERT INTO step_records (task_step_id, task_id, journey_id, kind, details, recorded_by, request_id)
    SELECT s.id, s.task_id, ${JOURNEY}, ${kind}, ${JSON.stringify(details)}::jsonb, ${recordedBy}::int, ${randomUUID()}::uuid
    FROM student_journeys j JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
      JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = ${stepKey}
    WHERE j.id = ${JOURNEY}
    RETURNING id`);
}

test("only this journey's rows; slip files are this journey's register-step files; other students", opts, async () => {
  await rolledBack(async ({ run, staffId }) => {
    // Another student's journey gets a bank report (rolled back): it must never show for student 13.
    await run(sql`
      INSERT INTO bank_balance_reports (journey_id, amount_mmk, owner, reported_by, request_id)
      SELECT j.id, 1, 'mine', ${OTHER_STUDENT}::int, ${randomUUID()}::uuid
      FROM student_journeys j WHERE j.student_id = ${OTHER_STUDENT}::int AND j.status = 'active'`);
    const reader = m.goals.sqlLongTermReader(run);
    const facts = await reader.facts(STUDENT);
    assert.ok(facts?.topik && facts.bank, "student 13 has both tasks");

    const ids = (table: "step_records" | "bank_balance_reports", list: string[]) =>
      run(sql`SELECT count(*)::int AS n FROM ${m.Prisma.raw(table)} WHERE id = ANY(${list}::uuid[]) AND journey_id = ${JOURNEY}`);
    const recordIds = [...facts.topik.registrations.map((r) => r.id), ...facts.topik.scores.map((s) => s.id)];
    assert.deepEqual(await ids("step_records", recordIds), [{ n: recordIds.length }]);
    const reportIds = facts.bank.reports.map((r) => r.id);
    assert.deepEqual(await ids("bank_balance_reports", reportIds), [{ n: reportIds.length }]);
    assert.equal(facts.bank.reports.some((r) => r.amountMmk === 1), false);

    const keys = facts.topik.registrations.flatMap((r) => r.slip?.files.map((f) => f.storageKey) ?? []);
    const [slipFiles] = await run(sql`
      SELECT count(*)::int AS n FROM evidence_files e JOIN task_steps s ON s.id = e.task_step_id
      WHERE e.storage_key = ANY(${keys}::text[]) AND e.journey_id = ${JOURNEY} AND s.step_key = 'topik:register'`);
    assert.deepEqual(slipFiles, { n: keys.length });

    const other = await reader.facts(OTHER_STUDENT);
    assert.deepEqual({ topik: other?.topik, bank: other?.bank }, { topik: null, bank: null }, "no checklist: card hidden");
    assert.ok(Array.isArray(other?.pastExams), "09.5: pastExams read with no checklist");
    assert.equal(await reader.facts(staffId), null, "staff user is not a student");
    assert.equal(await reader.facts(2147483647), null);
  });
});

test("retake rule: a retake ends the cycle; a staff registration after it is current, with no slip", opts, async () => {
  await rolledBack(async ({ run, staffId, staffName, checklistSession }) => {
    const reader = m.goals.sqlLongTermReader(run);
    const before = await reader.facts(STUDENT);
    assert.ok(before?.topik);

    await insertRecord(run, "topik:test", "topik_retake", {}, STUDENT);
    const afterRetake = await reader.facts(STUDENT);
    assert.ok(afterRetake?.topik);
    assert.equal(afterRetake.topik.currentRegistrationId, null);
    assert.equal(afterRetake.topik.heldInCycle, false);
    assert.equal(afterRetake.topik.cycleScoreLevel, null);
    assert.ok(afterRetake.topik.registrations.every((r) => r.retakeFollowed));
    assert.equal(await checklistSession(), null, "checklist view: no session after a retake");

    const [s] = await run(sql`SELECT id::text, test_date::text AS "testDate" FROM topik_sessions ORDER BY test_date DESC LIMIT 1`);
    const { id: sessionId, testDate } = z.object({ id: z.string(), testDate: z.string() }).parse(s);
    await insertRecord(run, "topik:register", "topik_registration", { sessionId }, staffId);
    await insertRecord(run, "topik:score", "topik_score", { level: 1 }, staffId);
    const after = await reader.facts(STUDENT);
    assert.ok(after?.topik);
    const [newest] = after.topik.registrations;
    assert.equal(after.topik.currentRegistrationId, newest.id);
    assert.equal(newest.slip, null);
    assert.equal(newest.retakeFollowed, false);
    assert.equal(newest.session?.id, sessionId);
    assert.deepEqual(newest.enteredBy, { role: "staff", name: staffName });
    assert.equal(after.topik.cycleScoreLevel, 1);
    assert.deepEqual(after.topik.scores[0]?.enteredBy, { role: "staff", name: staffName });
    assert.equal(after.topik.registrations.length, before.topik.registrations.length + 1);
    const session = z.object({ test_date: z.string() }).parse(await checklistSession());
    assert.equal(session.test_date, testDate, "checklist view: the new registration's session");
  });
});

// 28.2 done-by (ported from meetta-v3 server/steps/records.db.test.ts): the real `doneBy` join over fixture
// tables (CTEs shadow every table it reads; read-only, rolled back). Writers: UAT student 1868, UAT admin 200.
const DB_STUDENT = 1868;
const DB_STAFF = 200;
type FxStep = { key: string; status?: string; completedAt?: string | null };
type FxWrite = { step: string; kind: string; by: number; at: string };
type FxReport = { by: number; at: string; removed?: boolean };
const T = (day: number, ms = 0) => `2027-01-${String(day).padStart(2, "0")}T08:00:00.${String(ms).padStart(3, "0")}Z`;
const done = (key: string, day: number): FxStep => ({ key, status: "completed", completedAt: T(day) });
const fxId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The completed steps whose done-by is staff. */
async function doneByStaff(steps: FxStep[], writes: FxWrite[], reports: FxReport[] = []): Promise<string[]> {
  const sql = m.Prisma.sql;
  const stepId = (key: string) => fxId(700 + steps.findIndex((s) => s.key === key));
  const ts = (at: string | null | undefined) => sql`${at ?? null}::timestamptz`;
  const rows = <T,>(list: T[], row: (x: T, i: number) => import("./generated/prisma/client").Prisma.Sql, empty: string) =>
    list.length ? sql`VALUES ${m.Prisma.join(list.map(row))}` : m.Prisma.raw(`SELECT ${empty} WHERE false`);
  const fixture = sql`
    tasks (id, journey_id) AS (VALUES (${fxId(2)}::uuid, 'j1'), (${fxId(3)}::uuid, 'j2')),
    task_steps (id, task_id, step_key, status, completed_at) AS (VALUES ${m.Prisma.join(
      steps.map((s) => sql`(${stepId(s.key)}::uuid, ${fxId(2)}::uuid, ${s.key}, ${s.status ?? "current"}, ${ts(s.completedAt)})`),
    )}),
    step_records (id, task_step_id, journey_id, kind, recorded_by, recorded_at) AS (${rows(
      writes,
      (w, i) => sql`(${fxId(800 + i)}::uuid, ${stepId(w.step)}::uuid, 'j1', ${w.kind}, ${w.by}::int, ${ts(w.at)})`,
      "NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::int, NULL::timestamptz",
    )}),
    bank_balance_reports (id, journey_id, reported_by, reported_at, removed_at) AS (${rows(
      reports,
      (r, i) => sql`(${fxId(900 + i)}::uuid, 'j1', ${r.by}::int, ${ts(r.at)}, ${r.removed ? T(28) : null}::timestamptz)`,
      "NULL::uuid, NULL::text, NULL::int, NULL::timestamptz, NULL::timestamptz",
    )}),
    users (id, role, name) AS (VALUES (${DB_STUDENT}::int, 'student', 'Student'), (${DB_STAFF}::int, 'admin', 'Staff'))`;
  let keys: string[] = [];
  await assert.rejects(
    m.db.$transaction(async (t) => {
      const got = await t.$queryRaw<unknown[]>(sql`
        WITH ${fixture}
        SELECT s.step_key AS key FROM tasks t JOIN task_steps s ON s.task_id = t.id ${m.goals.doneBy}
        WHERE d.role IN ('admin', 'super_admin')`);
      keys = z.array(z.object({ key: z.string() })).parse(got).map((r) => r.key).sort();
      throw new Rollback();
    }),
    Rollback,
  );
  return keys;
}

test("done-by: only the completing write counts (staff before completion or after it do not)", opts, async () => {
  const got = await doneByStaff(
    [done("topik:score", 5)],
    [
      { step: "topik:score", kind: "topik_score", by: DB_STAFF, at: T(4) },
      { step: "topik:score", kind: "topik_score", by: DB_STUDENT, at: T(5, 3) },
      { step: "topik:score", kind: "topik_score", by: DB_STAFF, at: T(6) },
    ],
  );
  assert.deepEqual(got, []);
  assert.deepEqual(
    await doneByStaff([done("bank-balance:plan", 1)], [{ step: "bank-balance:plan", kind: "step_confirmed", by: DB_STAFF, at: T(1, 4) }]),
    ["bank-balance:plan"],
  );
});

test("done-by: a retake clears the old cycle; only the current cycle decides", opts, async () => {
  const cycle1Staff = [
    { step: "topik:test", kind: "topik_test", by: DB_STAFF, at: T(1, 2) },
    { step: "topik:test", kind: "topik_retake", by: DB_STUDENT, at: T(2) },
  ];
  assert.deepEqual(await doneByStaff([done("topik:test", 3)], [...cycle1Staff, { step: "topik:test", kind: "topik_test", by: DB_STUDENT, at: T(3, 2) }]), []);
  const cycle1Student = [
    { step: "topik:test", kind: "topik_test", by: DB_STUDENT, at: T(1, 2) },
    { step: "topik:test", kind: "topik_retake", by: DB_STAFF, at: T(2) },
  ];
  assert.deepEqual(
    await doneByStaff([done("topik:test", 3)], [...cycle1Student, { step: "topik:test", kind: "topik_test", by: DB_STAFF, at: T(3, 2) }]),
    ["topik:test"],
  );
  assert.deepEqual(await doneByStaff([{ key: "topik:test", status: "current", completedAt: null }], cycle1Staff), [], "relocked: not done");
});

test("done-by: Study through a staff registration is staff; a later staff registration after a student Study is not", opts, async () => {
  const reg = (by: number, at: string) => ({ step: "topik:register", kind: "topik_registration", by, at });
  assert.deepEqual(await doneByStaff([done("topik:study", 2), done("topik:register", 2)], [reg(DB_STAFF, T(2, 3))]), ["topik:register", "topik:study"]);
  assert.deepEqual(
    await doneByStaff(
      [done("topik:study", 1), done("topik:register", 2)],
      [{ step: "topik:study", kind: "topik_study", by: DB_STUDENT, at: T(1, 2) }, reg(DB_STAFF, T(2, 3))],
    ),
    ["topik:register"],
  );
});

test("done-by: Save is decided by the completing report, removed reports included", opts, async () => {
  const save = [done("bank-balance:save", 4)];
  assert.deepEqual(await doneByStaff(save, [], [{ by: DB_STUDENT, at: T(3) }, { by: DB_STAFF, at: T(4, 2), removed: true }]), ["bank-balance:save"]);
  assert.deepEqual(await doneByStaff(save, [], [{ by: DB_STUDENT, at: T(4, 2) }, { by: DB_STAFF, at: T(5), removed: true }]), []);
});

test("done-by: only completed steps are answered", opts, async () => {
  const got = await doneByStaff(
    [{ key: "topik:score", status: "current", completedAt: null }, done("bank-balance:hold", 1)],
    [
      { step: "topik:score", kind: "topik_score", by: DB_STAFF, at: T(1, 2) },
      { step: "bank-balance:hold", kind: "step_confirmed", by: DB_STUDENT, at: T(1, 2) },
    ],
  );
  assert.deepEqual(got, []);
});
