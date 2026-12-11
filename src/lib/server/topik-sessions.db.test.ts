// The TOPIK calendar SQL store on real Postgres, each test inside one transaction that always rolls
// back (nothing stays). Refused statements run in a SAVEPOINT so the test can go on. Uses the UAT
// student 13 journey for the registration rows (rolled back) and any active admin as the writer.
// Run: npm run review:db-test (skipped by npm test).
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

type Mods = {
  db: typeof import("./db").db;
  sessions: typeof import("./topik-sessions");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    sessions: await import("./topik-sessions"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;
type Store = import("./topik-sessions").TopikSessionStore;
type Ctx = { run: RunSql; store: Store; staffId: number; transact: import("./sql").Transact };

/** Runs `body` in one transaction that is always rolled back. */
async function rolledBack(body: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        let n = 0;
        // A nested "transaction" is a savepoint: a refused statement rolls back only its part.
        const transact: import("./sql").Transact = async (fn) => {
          const name = m.Prisma.raw(`topik_sp_${++n}`);
          await tx.$executeRaw`SAVEPOINT ${name}`;
          try {
            const out = await fn(run);
            await tx.$executeRaw`RELEASE SAVEPOINT ${name}`;
            return out;
          } catch (error) {
            await tx.$executeRaw`ROLLBACK TO SAVEPOINT ${name}`;
            throw error;
          }
        };
        // Single statements that may be refused go through a savepoint too.
        const guardedRun: RunSql = (query) => transact((r) => r(query));
        const [admin] = await run(m.Prisma.sql`
          SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL
          ORDER BY id LIMIT 1`);
        const staffId = z.object({ id: z.number() }).parse(admin).id;
        await body({ run, store: m.sessions.sqlTopikSessionStore(guardedRun, transact), staffId, transact });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 240_000 },
    ),
    Rollback,
  );
}

const fields = (testDate: string, label: string | null = "UAT 09.1 db test") => ({
  label,
  registrationClosesOn: null,
  testDate,
  scoreReleaseOn: testDate.replace(/-\d\d$/, "-28"),
});

async function create(ctx: Ctx, testDate: string): Promise<string> {
  const saved = await ctx.store.create(fields(testDate), ctx.staffId);
  assert.ok(typeof saved !== "string", "created");
  return saved.id;
}

/** A student record on student 13's journey copy of `stepKey` (rolled back with the test). */
async function record(ctx: Ctx, stepKey: string, kind: string, details: Record<string, unknown>) {
  const [step] = await ctx.run(m.Prisma.sql`
    SELECT s.id::text AS "stepId", s.task_id::text AS "taskId" FROM task_steps s
    JOIN tasks t ON t.id = s.task_id WHERE t.journey_id = ${JOURNEY} AND s.step_key = ${stepKey} LIMIT 1`);
  const { stepId, taskId } = z.object({ stepId: z.string(), taskId: z.string() }).parse(step);
  await ctx.run(m.Prisma.sql`
    INSERT INTO step_records (task_step_id, task_id, journey_id, kind, details, recorded_by, request_id)
    VALUES (${stepId}::uuid, ${taskId}::uuid, ${JOURNEY}, ${kind}, ${JSON.stringify(details)}::jsonb,
      ${STUDENT}::int, ${randomUUID()}::uuid)`);
}
const register = (ctx: Ctx, sessionId: string) =>
  record(ctx, "topik:register", "topik_registration", { sessionId, submissionId: randomUUID() });

async function row(ctx: Ctx, id: string) {
  const found = (await ctx.store.list(true)).find((r) => r.id === id);
  assert.ok(found, "listed");
  return found;
}

async function audit(ctx: Ctx, id: string) {
  const [r] = await ctx.run(m.Prisma.sql`
    SELECT created_by AS "createdBy", updated_by AS "updatedBy", retired_by AS "retiredBy", version
    FROM topik_sessions WHERE id = ${id}::uuid`);
  return z
    .object({ createdBy: z.number(), updatedBy: z.number().nullable(), retiredBy: z.number().nullable(), version: z.number() })
    .parse(r);
}

test("create, update, retire, restore record the staff user and bump the version", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-03-10");
    assert.deepEqual(await audit(ctx, id), { createdBy: ctx.staffId, updatedBy: null, retiredBy: null, version: 1 });
    const listed = await row(ctx, id);
    assert.deepEqual(
      { ...listed, id: "x" },
      {
        id: "x",
        label: "UAT 09.1 db test",
        registrationClosesOn: null,
        testDate: "2099-03-10",
        scoreReleaseOn: "2099-03-28",
        version: 1,
        status: "upcoming",
        pickedBy: 0,
        datesLocked: false,
      },
    );
    assert.equal(
      await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-03-11", null), userId: ctx.staffId }),
      "ok",
    );
    assert.deepEqual(await audit(ctx, id), { createdBy: ctx.staffId, updatedBy: ctx.staffId, retiredBy: null, version: 2 });
    assert.equal((await row(ctx, id)).label, null);
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
    assert.equal((await audit(ctx, id)).retiredBy, ctx.staffId);
    assert.equal((await row(ctx, id)).status, "retired");
    assert.equal((await ctx.store.list(false)).some((r) => r.id === id), false);
    assert.equal(await ctx.store.restore(id, ctx.staffId), "ok");
    assert.deepEqual(await audit(ctx, id), { createdBy: ctx.staffId, updatedBy: ctx.staffId, retiredBy: null, version: 4 });
  }));

test("STALE_VERSION when expectedVersion is old; nothing changes", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-04-10");
    assert.equal(await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-04-10", "a"), userId: ctx.staffId }), "ok");
    assert.equal(
      await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-04-10", "b"), userId: ctx.staffId }),
      "STALE_VERSION",
    );
    assert.equal((await row(ctx, id)).label, "a");
    assert.equal(
      await ctx.store.update({ id: randomUUID(), expectedVersion: 1, fields: fields("2099-04-10"), userId: ctx.staffId }),
      "NOT_FOUND",
    );
  }));

test("DATES_LOCKED once a topik_registration names the session, even with the right version", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-05-10");
    await register(ctx, id);
    const listed = await row(ctx, id);
    assert.equal(listed.datesLocked, true);
    assert.equal(listed.pickedBy, 1);
    assert.equal(
      await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-05-11"), userId: ctx.staffId }),
      "DATES_LOCKED",
    );
    assert.equal((await row(ctx, id)).testDate, "2099-05-10");
    // Retire is still allowed; the pick is kept.
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
  }));

test("picked by counts only the current registration: a later retake or a newer registration drops it", opts, () =>
  rolledBack(async (ctx) => {
    const first = await create(ctx, "2099-06-10");
    const second = await create(ctx, "2099-07-10");
    await register(ctx, first);
    assert.equal((await row(ctx, first)).pickedBy, 1);
    await record(ctx, "topik:test", "topik_retake", {});
    assert.deepEqual(
      { picked: (await row(ctx, first)).pickedBy, locked: (await row(ctx, first)).datesLocked },
      { picked: 0, locked: true },
    );
    await register(ctx, second);
    assert.equal((await row(ctx, first)).pickedBy, 0);
    assert.equal((await row(ctx, second)).pickedBy, 1);
  }));

test("DUPLICATE_TEST_DATE on add, on edit and on restore; retire twice is a no-op success", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-08-10");
    assert.equal(await ctx.store.create(fields("2099-08-10"), ctx.staffId), "DUPLICATE_TEST_DATE");
    const other = await create(ctx, "2099-08-11");
    assert.equal(
      await ctx.store.update({ id: other, expectedVersion: 1, fields: fields("2099-08-10"), userId: ctx.staffId }),
      "DUPLICATE_TEST_DATE",
    );
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
    assert.equal((await audit(ctx, id)).version, 2);
    const replacement = await create(ctx, "2099-08-10");
    assert.equal(await ctx.store.restore(id, ctx.staffId), "DUPLICATE_TEST_DATE");
    assert.equal((await row(ctx, id)).status, "retired");
    assert.equal((await row(ctx, replacement)).status, "upcoming");
    assert.equal(await ctx.store.retire(randomUUID(), ctx.staffId), "NOT_FOUND");
    assert.equal(await ctx.store.restore(randomUUID(), ctx.staffId), "NOT_FOUND");
  }));

test("list order: upcoming ascending, then past descending", opts, () =>
  rolledBack(async (ctx) => {
    // Past rows bypass the schema (the CHECKs allow them): inserted directly.
    for (const d of ["2001-01-10", "2002-01-10"])
      await ctx.run(m.Prisma.sql`
        INSERT INTO topik_sessions (label, test_date, score_release_on, created_by)
        VALUES ('UAT 09.1 past', ${d}::date, ${d}::date + 30, ${ctx.staffId}::int)`);
    await create(ctx, "2099-10-10");
    await create(ctx, "2099-09-10");
    const dates = (await ctx.store.list(false)).map((r) => r.testDate);
    const pick = dates.filter((d) => ["2001-01-10", "2002-01-10", "2099-09-10", "2099-10-10"].includes(d));
    assert.deepEqual(pick, ["2099-09-10", "2099-10-10", "2002-01-10", "2001-01-10"]);
    const statuses = (await ctx.store.list(false)).filter((r) => r.testDate.startsWith("200")).map((r) => r.status);
    assert.deepEqual(statuses, ["past", "past"]);
  }));

// --- 09.4 staff TOPIK writes on student 13's journey (rolled back) ---------------------------------

/**
 * Puts student 13's TOPIK back to "Register open, new cycle" inside the caller's rolled-back transaction
 * (after the live loop her TOPIK is passed and approved): task current, Study completed, Register
 * current, Test/Score/Upload locked, and a student topik_retake so earlier records are history.
 */
async function resetTopik(run: RunSql) {
  const active = m.Prisma.sql`FROM student_checklist_tasks ct JOIN student_journeys j ON j.active_checklist_id = ct.checklist_id
    WHERE j.id = ${JOURNEY}`;
  await run(m.Prisma.sql`UPDATE tasks t SET status = 'current', completed_at = NULL ${active}
    AND ct.task_id = t.id AND t.task_key = 'topik' RETURNING t.id`);
  await run(m.Prisma.sql`UPDATE task_steps s SET
      status = (CASE s.step_key WHEN 'topik:study' THEN 'completed' WHEN 'topik:register' THEN 'current' ELSE 'locked' END)::workflow_status,
      completed_at = CASE WHEN s.step_key = 'topik:study' THEN COALESCE(s.completed_at, now()) END
    ${active} AND ct.task_id = s.task_id AND s.step_key LIKE 'topik:%' RETURNING s.id`);
  await run(m.Prisma.sql`
    INSERT INTO step_records (task_step_id, task_id, journey_id, kind, details, recorded_by, request_id)
    SELECT s.id, s.task_id, ${JOURNEY}, 'topik_retake', '{}'::jsonb, ${STUDENT}::int, ${randomUUID()}::uuid
    FROM task_steps s JOIN student_checklist_tasks ct ON ct.task_id = s.task_id
      JOIN student_journeys j ON j.active_checklist_id = ct.checklist_id
    WHERE j.id = ${JOURNEY} AND s.step_key = 'topik:upload'
    RETURNING id`);
}

const today = () => new Date(Date.now() + 390 * 60_000).toISOString().slice(0, 10);

/** The 09.4 actions inside the test transaction; each save in a savepoint (a refusal rolls back its part). */
function staffActions(ctx: Ctx) {
  return m.sessions.createTopikStudentActions({
    requireStaff: async () => ({ userId: ctx.staffId }),
    store: { transact: (fn) => ctx.transact((run) => fn(m.sessions.sqlTopikStaffTx(run))) },
    log: () => {},
    today,
  });
}

async function topikStatuses(ctx: Ctx) {
  const rows = await ctx.run(m.Prisma.sql`
    SELECT s.step_key AS key, s.status::text AS status FROM student_journeys j
      JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
      JOIN task_steps s ON s.task_id = ct.task_id
    WHERE j.id = ${JOURNEY} AND s.step_key LIKE 'topik:%'`);
  const map = Object.fromEntries(z.array(z.object({ key: z.string(), status: z.string() })).parse(rows).map((r) => [r.key, r.status]));
  return ["topik:study", "topik:register", "topik:test", "topik:score", "topik:upload"].map((k) => map[k]);
}

async function pastSession(ctx: Ctx) {
  const [row] = await ctx.run(m.Prisma.sql`
    INSERT INTO topik_sessions (label, test_date, score_release_on, created_by, retired_at, retired_by)
    VALUES ('UAT 09.4 db past', '2003-01-10', '2003-02-10', ${ctx.staffId}::int, now(), ${ctx.staffId}::int)
    RETURNING id::text`);
  return z.object({ id: z.string() }).parse(row).id;
}

async function staffRecords(ctx: Ctx, requestId: string) {
  const rows = await ctx.run(m.Prisma.sql`
    SELECT r.kind, r.details, r.recorded_by AS "recordedBy", r.staff_note AS "staffNote" FROM step_records r
    WHERE r.journey_id = ${JOURNEY} AND r.request_id = ${requestId}::uuid ORDER BY r.recorded_at`);
  return z.array(z.object({ kind: z.string(), details: z.unknown(), recordedBy: z.number(), staffNote: z.string().nullable() })).parse(rows);
}

/** Students rows and Picked by agree, session by session. */
async function assertAgree(ctx: Ctx) {
  const reader = m.sessions.sqlTopikStudentReader(ctx.run);
  const all = await reader.students("all", 1, today());
  const listed = await ctx.store.list(true);
  for (const session of listed) {
    const rows = all.rows.filter((r) => r.session.id === session.id).length;
    assert.equal(session.pickedBy, rows, `picked by = students rows for ${session.label}`);
  }
  assert.equal(all.total, listed.reduce((n, s) => n + s.pickedBy, 0));
}

test("09.4 staff add (no level) on student 13: Register completed, Test current; a staff row in Students; Picked by agrees; dates lock", opts, () =>
  rolledBack(async (ctx) => {
    await resetTopik(ctx.run);
    await assertAgree(ctx);
    const id = await create(ctx, "2099-11-10");
    const before = await topikStatuses(ctx);
    assert.equal(before[1], "current", "student 13 has Register open (cycle 2)");
    const requestId = randomUUID();
    const r = await staffActions(ctx).recordTopikStudent({ studentId: STUDENT, sessionId: id, requestId, expectedLatestId: null });
    assert.deepEqual(r, { ok: true, replayed: false });
    assert.deepEqual((await topikStatuses(ctx)).slice(1, 4), ["completed", "current", "locked"]);
    const written = await staffRecords(ctx, requestId);
    assert.deepEqual(written.map((w) => [w.kind, w.details, w.recordedBy, w.staffNote]), [["topik_registration", { sessionId: id }, ctx.staffId, null]]);

    const list = await m.sessions.sqlTopikStudentReader(ctx.run).students(id, 1, today());
    assert.equal(list.sessionId, id);
    const row = list.rows.find((x) => x.studentId === STUDENT);
    assert.ok(row);
    assert.equal(row.enteredBy.role, "staff");
    assert.deepEqual({ level: row.level, result: row.result, scoreId: row.scoreId, open: row.resultOpen }, { level: null, result: null, scoreId: null, open: false });
    assert.equal((await row_(ctx, id)).pickedBy, 1);
    await assertAgree(ctx);
    // Replay: same requestId → stored result, nothing more written.
    assert.deepEqual(
      await staffActions(ctx).recordTopikStudent({ studentId: STUDENT, sessionId: id, requestId, expectedLatestId: null }),
      { ok: true, replayed: true },
    );
    assert.equal((await staffRecords(ctx, requestId)).length, 1);
    // Search shows her as already registered; a second add is refused.
    const found = (await m.sessions.sqlTopikStudentReader(ctx.run).search("UAT")).rows.find((x) => x.studentId === STUDENT);
    assert.equal(found?.blocked?.reason, "ALREADY_REGISTERED");
    const again = await staffActions(ctx).recordTopikStudent({ studentId: STUDENT, sessionId: id, requestId: randomUUID(), expectedLatestId: null });
    assert.equal(again.ok === false && again.error, "ALREADY_REGISTERED");
    // The session's dates lock (ever chosen).
    assert.equal(await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-11-11"), userId: ctx.staffId }), "DATES_LOCKED");
  }));

test("09.4 staff add with a level on a past retired session, then Enter result: below → passed → corrected below (Q29)", opts, () =>
  rolledBack(async (ctx) => {
    await resetTopik(ctx.run);
    const id = await pastSession(ctx);
    const actions = staffActions(ctx);
    assert.deepEqual(
      await actions.recordTopikStudent({ studentId: STUDENT, sessionId: id, level: 1, totalScore: 90, requestId: randomUUID(), expectedLatestId: null }),
      { ok: true, replayed: false },
    );
    // Plan "Level 2": Level 1 is below target.
    assert.deepEqual((await topikStatuses(ctx)).slice(1), ["completed", "completed", "current", "locked"]);
    const reader = m.sessions.sqlTopikStudentReader(ctx.run);
    const rowOf = async () => (await reader.students(id, 1, today())).rows.find((x) => x.studentId === STUDENT);
    const first = await rowOf();
    assert.deepEqual({ level: first?.level, total: first?.totalScore, result: first?.result, open: first?.resultOpen }, { level: 1, total: 90, result: "below_target", open: true });

    assert.deepEqual(await actions.recordTopikResult({ studentId: STUDENT, level: 2, requestId: randomUUID(), expectedLatestId: first?.scoreId ?? null }), { ok: true, replayed: false });
    assert.deepEqual((await topikStatuses(ctx)).slice(3), ["completed", "current"]);
    const passed = await rowOf();
    assert.equal(passed?.result, "passed");
    // STALE with the old score id.
    const stale = await actions.recordTopikResult({ studentId: STUDENT, level: 1, requestId: randomUUID(), expectedLatestId: first?.scoreId ?? null });
    assert.deepEqual(stale, { ok: false, error: "STALE" });
    // Q29: below target before the certificate is sent → Score current, Upload locked.
    assert.deepEqual(await actions.recordTopikResult({ studentId: STUDENT, level: 1, requestId: randomUUID(), expectedLatestId: passed?.scoreId ?? null }), { ok: true, replayed: false });
    assert.deepEqual((await topikStatuses(ctx)).slice(3), ["current", "locked"]);
    await assertAgree(ctx);
  }));

test("09.4 student 13 retake drops her row from Students and Picked by", opts, () =>
  rolledBack(async (ctx) => {
    await resetTopik(ctx.run);
    const id = await create(ctx, "2099-12-10");
    await staffActions(ctx).recordTopikStudent({ studentId: STUDENT, sessionId: id, requestId: randomUUID(), expectedLatestId: null });
    assert.equal((await row_(ctx, id)).pickedBy, 1);
    await record(ctx, "topik:test", "topik_retake", {});
    assert.equal((await row_(ctx, id)).pickedBy, 0);
    const list = await m.sessions.sqlTopikStudentReader(ctx.run).students(id, 1, today());
    assert.equal(list.rows.some((x) => x.studentId === STUDENT), false);
    await assertAgree(ctx);
  }));

const row_ = row;

// --- concurrency: two real transactions, both rolled back ------------------------------------------

/** Runs `body` in its own transaction that always rolls back; returns what body returned. */
async function ownRolledBack<T>(body: (run: RunSql) => Promise<T>): Promise<T> {
  let out: { value: T } | null = null;
  try {
    await m.db.$transaction(
      async (tx) => {
        out = { value: await body((query) => tx.$queryRaw<unknown[]>(query)) };
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 60_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  if (!out) throw new Error("no result");
  return (out as { value: T }).value;
}

/** A live, active, never-chosen session with a test date from today (read only; nothing is written to it). */
async function liveOpenSession(): Promise<string | null> {
  const rows = await m.db.$queryRaw<{ id: string }[]>`
    SELECT s.id::text FROM topik_sessions s WHERE s.retired_at IS NULL AND s.test_date >= ${today()}::date
      AND NOT EXISTS (SELECT 1 FROM step_records r WHERE r.kind = 'topik_registration' AND r.details->>'sessionId' = s.id::text)
    ORDER BY s.test_date LIMIT 1`;
  return rows[0]?.id ?? null;
}

const rolledBackActions = (staffId: number) =>
  m.sessions.createTopikStudentActions({
    requireStaff: async () => ({ userId: staffId }),
    store: { transact: (fn) => ownRolledBack(async (run) => (await resetTopik(run), fn(m.sessions.sqlTopikStaffTx(run)))) },
    log: () => {},
    today,
  });

async function anyStaffId() {
  const [admin] = await m.db.$queryRaw<{ id: number }[]>`
    SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`;
  return admin.id;
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

test("09.4 concurrency: a held journey lock blocks the staff add until it is released", opts, async () => {
  const sessionId = await liveOpenSession();
  if (!sessionId) return; // no open session to point at today
  const staffId = await anyStaffId();
  const locked = gate();
  const release = gate();
  const holder = ownRolledBack(async (run) => {
    await run(m.Prisma.sql`SELECT id FROM student_journeys WHERE id = ${JOURNEY} FOR UPDATE`);
    locked.open();
    await release.opened;
  });
  await locked.opened;
  let done = false;
  const add = rolledBackActions(staffId)
    .recordTopikStudent({ studentId: STUDENT, sessionId, requestId: randomUUID(), expectedLatestId: null })
    .finally(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(done, false, "the staff add waits on the journey lock");
  release.open();
  await holder;
  assert.deepEqual(await add, { ok: true, replayed: false });
});

test("09.4 concurrency: a session date edit waits on a staff add's FOR SHARE", opts, async () => {
  const sessionId = await liveOpenSession();
  if (!sessionId) return;
  const staffId = await anyStaffId();
  const added = gate();
  const release = gate();
  // The staff add in a held transaction: journey FOR UPDATE, session FOR SHARE, the registration written.
  const holder = ownRolledBack(async (run) => {
    await resetTopik(run);
    const r = await m.sessions
      .createTopikStudentActions({
        requireStaff: async () => ({ userId: staffId }),
        store: { transact: (fn) => fn(m.sessions.sqlTopikStaffTx(run)) },
        log: () => {},
        today,
      })
      .recordTopikStudent({ studentId: STUDENT, sessionId, requestId: randomUUID(), expectedLatestId: null });
    assert.deepEqual(r, { ok: true, replayed: false });
    // In the same transaction the edit is refused: the session is now chosen.
    const store = m.sessions.sqlTopikSessionStore(run, (fn) => fn(run));
    const [v] = z.array(z.object({ version: z.number() })).parse(await run(m.Prisma.sql`SELECT version FROM topik_sessions WHERE id = ${sessionId}::uuid`));
    assert.equal(await store.update({ id: sessionId, expectedVersion: v.version, fields: fields("2099-01-01"), userId: staffId }), "DATES_LOCKED");
    added.open();
    await release.opened;
  });
  await added.opened;
  let done = false;
  // A wrong expectedVersion as a second guard: even after the wait it can only answer, never write.
  const edit = ownRolledBack((run) =>
    m.sessions.sqlTopikSessionStore(run, (fn) => fn(run)).update({
      id: sessionId, expectedVersion: 2147483647, fields: fields("2099-01-01"), userId: staffId,
    }),
  ).finally(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(done, false, "the edit waits on the session row held FOR SHARE");
  release.open();
  await holder;
  // The add rolled back, so the edit sees no registration: STALE_VERSION from the guard (rolled back too).
  assert.equal(await edit, "STALE_VERSION");
});

// --- 09.5 delete ------------------------------------------------------------------------------------

const sqlState = (error: unknown) => {
  const get = (v: unknown, k: string): unknown => (typeof v === "object" && v !== null ? Reflect.get(v, k) : undefined);
  return get(get(get(get(error, "meta"), "driverAdapterError"), "cause"), "originalCode") ?? get(error, "code");
};

test("09.5 delete: an unchosen session (upcoming, past, retired) goes; STALE_VERSION; twice → NOT_FOUND", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-08-10");
    assert.equal(await ctx.store.remove(id, 2), "STALE_VERSION");
    assert.equal(await ctx.store.remove(id, 1), "ok");
    assert.equal((await ctx.store.list(true)).some((r) => r.id === id), false);
    assert.equal(await ctx.store.remove(id, 1), "NOT_FOUND");
    const past = await pastSession(ctx); // retired, test date 2003
    assert.equal(await ctx.store.remove(past, 1), "ok");
  }));

test("09.5 delete: IN_USE once any registration named it (also after a retake); the trigger backstop raises 23001", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-09-10");
    await register(ctx, id);
    await record(ctx, "topik:test", "topik_retake", {});
    assert.equal((await row(ctx, id)).pickedBy, 0, "no current pick");
    assert.equal(await ctx.store.remove(id, 1), "IN_USE");
    assert.equal((await ctx.store.list(true)).some((r) => r.id === id), true);
    // The trigger alone (no admin check): restrict_violation.
    const error = await ctx
      .transact((run) => run(m.Prisma.sql`DELETE FROM topik_sessions WHERE id = ${id}::uuid`))
      .then(() => null, (e: unknown) => e);
    assert.equal(sqlState(error), "23001");
  }));

/** A live session some registration names (read only; nothing is written to it). */
async function liveChosenSession(): Promise<{ id: string; version: number } | null> {
  const rows = await m.db.$queryRaw<{ id: string; version: number }[]>`
    SELECT s.id::text, s.version FROM topik_sessions s
    WHERE EXISTS (SELECT 1 FROM step_records r WHERE r.kind = 'topik_registration' AND r.details->>'sessionId' = s.id::text)
    ORDER BY s.test_date DESC LIMIT 1`;
  return rows[0] ?? null;
}

test("09.5 concurrency: a registration's FOR SHARE makes the delete wait, then IN_USE (both rolled back)", opts, async () => {
  const session = await liveChosenSession();
  if (!session) return;
  const held = gate();
  const release = gate();
  const holder = ownRolledBack(async (run) => {
    // As a registration send (09.0 / 09.4): the session row FOR SHARE.
    assert.ok(await m.sessions.sqlTopikStaffTx(run).sessionForShare(session.id));
    held.open();
    await release.opened;
  });
  await held.opened;
  let done = false;
  const del = ownRolledBack((run) => m.sessions.sqlTopikSessionStore(run, (fn) => fn(run)).remove(session.id, session.version))
    .finally(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(done, false, "the delete waits on the row held FOR SHARE");
  release.open();
  await holder;
  assert.equal(await del, "IN_USE");
});

test("09.5 concurrency: a delete that waits past lock_timeout (5 s) → STALE", opts, async () => {
  const session = await liveChosenSession();
  if (!session) return;
  const held = gate();
  const release = gate();
  const holder = ownRolledBack(async (run) => {
    await run(m.Prisma.sql`SELECT id FROM topik_sessions WHERE id = ${session.id}::uuid FOR SHARE`);
    held.open();
    await release.opened;
  });
  await held.opened;
  const del = await ownRolledBack((run) => m.sessions.sqlTopikSessionStore(run, (fn) => fn(run)).remove(session.id, session.version));
  release.open();
  await holder;
  assert.equal(del, "STALE");
});
