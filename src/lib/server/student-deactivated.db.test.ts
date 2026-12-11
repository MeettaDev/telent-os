// 16.1 real-database checks: a deactivated student (deleted by themselves, or by staff) leaves the
// staff lists and counts, and every guarded staff write refuses them. Every case runs inside one
// transaction that always rolls back, on rows it seeds there. The held-delete cases use the area's
// reserved test student and two real transactions that both roll back, so nothing is committed.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql, Transact } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

// Area 16's reserved test student (UAT Student 3), touched only in rolled-back transactions.
const HELD_STUDENT = 1288;
// 15.2's named test admin, deactivated only in rolled-back transactions.
const TEST_ADMIN = 200;

type Mods = {
  sql: typeof import("./sql");
  db: typeof import("./db").db;
  active: typeof import("./student-active");
  intake: typeof import("./student-intake-actions");
  detail: typeof import("./student-detail");
  plan: typeof import("./student-plan");
  confirm: typeof import("./plan-confirmation");
  decide: typeof import("./evidence-review-tx");
  topik: typeof import("./topik-sessions");
  outcome: typeof import("./consultation-outcome");
  bookCall: typeof import("./inbox-book-call");
  accounts: typeof import("./staff-accounts");
  consultationActions: typeof import("./consultation-actions");
  fileRequest: typeof import("./inbox-file-request");
  students: typeof import("./students");
  inbox: typeof import("./inbox");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    db: (await import("./db")).db,
    active: await import("./student-active"),
    intake: await import("./student-intake-actions"),
    detail: await import("./student-detail"),
    plan: await import("./student-plan"),
    confirm: await import("./plan-confirmation"),
    decide: await import("./evidence-review-tx"),
    topik: await import("./topik-sessions"),
    outcome: await import("./consultation-outcome"),
    bookCall: await import("./inbox-book-call"),
    accounts: await import("./staff-accounts"),
    consultationActions: await import("./consultation-actions"),
    fileRequest: await import("./inbox-file-request"),
    students: await import("./students"),
    inbox: await import("./inbox"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

const rowsOf = (rows: unknown[]) => z.array(z.record(z.string(), z.unknown())).parse(rows);

class Rollback extends Error {}

type Seeded = { tx: Tx; run: RunSql; staffId: number; studentId: number; journeyId: string; email: string };

/** Seeds a staff owner and an owned student with an active journey, runs `fn`, then rolls back. */
async function rolledBack(fn: (ctx: Seeded) => Promise<void>) {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const [staff] = rowsOf(
          await run(sql`
            INSERT INTO users (name, email, role, "emailVerified")
            VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, 'admin', false) RETURNING id`),
        );
        const staffId = Number(staff.id);
        const email = `db-test-${randomUUID()}@meetta.test`;
        const studentId = await m.intake.sqlStore(tx).create({
          name: "DB Test Student",
          email,
          createdById: staffId,
          ownerId: staffId,
          phone: null,
          contactChannel: "viber",
          contactPerson: "student",
          cameInBy: "office",
          heardFrom: null,
          firstNote: null,
          nextActor: "meetta",
        });
        assert.ok(studentId);
        const [journey] = rowsOf(await run(sql`SELECT id FROM student_journeys WHERE student_id = ${studentId}`));
        await fn({ tx, run, staffId, studentId, journeyId: String(journey.id), email });
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 20_000 },
    ),
    Rollback,
  );
}

/** The marker the mobile delete writes (self-delete: deactivatedById is the student). */
async function deactivate(run: RunSql, studentId: number) {
  await run(m.Prisma.sql`
    UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${studentId} WHERE id = ${studentId}`);
}

const listIds = async (tx: Tx, range: { owner?: number; attention?: boolean }, q: string) => {
  const { rows, total } = await m.students.sqlStudentReader(tx).list({
    q,
    turn: undefined,
    attention: range.attention ?? false,
    changes: false,
    review: false,
    owner: range.owner,
    offset: 0,
    limit: 100,
  });
  return { ids: rowsOf(rows).map((r) => Number(r.id)), total };
};

test("db: a deactivated student leaves the students list, Mine, attention and the Inbox search", opts, async () => {
  await rolledBack(async ({ tx, run, staffId, studentId, email }) => {
    const seen = async () => ({
      all: await listIds(tx, {}, email),
      mine: await listIds(tx, { owner: staffId }, email),
      attention: await listIds(tx, { owner: staffId, attention: true }, email),
      inbox: (await m.inbox.sqlInboxStudents(tx)("DB Test Student")).some((s) => Number(s.id) === studentId),
    });
    const before = await seen();
    assert.deepEqual(before.all, { ids: [studentId], total: 1 });
    assert.deepEqual(before.mine, { ids: [studentId], total: 1 });
    assert.deepEqual(before.attention, { ids: [studentId], total: 1 });
    assert.equal(before.inbox, true);

    await deactivate(run, studentId);
    const after = await seen();
    assert.deepEqual(after.all, { ids: [], total: 0 });
    assert.deepEqual(after.mine, { ids: [], total: 0 });
    assert.deepEqual(after.attention, { ids: [], total: 0 });
    assert.equal(after.inbox, false);
  });
});

/** A savepoint around a write that must throw StudentDeactivatedError, so the outer tx stays usable. */
async function refuses(run: RunSql, label: string, write: () => Promise<unknown>) {
  const sql = m.Prisma.sql;
  await run(sql`SAVEPOINT refused`);
  try {
    await assert.rejects(write(), m.active.StudentDeactivatedError, label);
  } finally {
    await run(sql`ROLLBACK TO SAVEPOINT refused`);
  }
}

test("db: every guarded staff write refuses a deactivated student", opts, async () => {
  await rolledBack(async ({ tx, run, staffId, studentId, journeyId }) => {
    await deactivate(run, studentId);
    const detail = m.detail.sqlDetailStore(tx);
    const intake = m.intake.sqlStore(tx);
    const plan = m.plan.sqlPlanStore(tx);
    const id = randomUUID();

    await refuses(run, "setNextAction", () =>
      detail.setNextAction(
        { studentId, journeyId, expectedRevision: 0, customAction: null, nextCheck: null, turn: "meetta", ownerId: staffId },
        staffId,
      ),
    );
    await refuses(run, "changeOwner", () =>
      detail.changeOwner({ studentId, journeyId, expectedRevision: 0, ownerId: null }, staffId),
    );
    await refuses(run, "updateIntake", () =>
      intake.updateIntake({
        studentId,
        journeyId,
        expectedRevision: 0,
        phone: null,
        contactChannel: null,
        contactPerson: null,
        cameInBy: null,
        heardFrom: null,
      }),
    );
    await refuses(run, "recordContact", () =>
      intake.recordContact({ studentId, channel: "office", note: null, requestId: id, recordedBy: staffId }),
    );
    await refuses(run, "updateUnclaimed", () =>
      intake.updateUnclaimed({ studentId, name: "Renamed", email: `db-test-${randomUUID()}@meetta.test` }),
    );
    await refuses(run, "plan decline", () =>
      plan.decline({ studentId, requestId: id, messageToStudent: "No", notifyStudent: false, staffId }),
    );
    await refuses(run, "plan withdraw", () => plan.withdraw({ studentId, expectedPlanVersion: 1, staffId }));
    await refuses(run, "plan confirm", () => m.confirm.sqlConfirmTx(run).journey(journeyId, 1));
    await refuses(run, "evidence review", () => m.decide.sqlDecideTx(run).lockJourney(studentId));
    await refuses(run, "TOPIK staff write", () => m.topik.sqlTopikStaffTx(run).lockStudentJourney(studentId));
    await refuses(run, "reschedule / walk-in", () => m.outcome.sqlOutcomeTx(run).guardStudent(studentId));

    // Book a call: nothing is inserted (null); the caller's re-read answers STUDENT_DEACTIVATED.
    const sql = m.Prisma.sql;
    await run(sql`SAVEPOINT book`);
    const tomorrow = new Date(Date.now() + 26 * 3600_000);
    tomorrow.setUTCMinutes(0, 0, 0);
    assert.equal(await m.bookCall.sqlBookCallStore(run).book(studentId, "office", tomorrow, staffId), null);
    await run(sql`ROLLBACK TO SAVEPOINT book`);
  });
});

/** A past (2020) or future (tomorrow) booking on the seeded journey; returns its id. */
async function seedBooking(run: RunSql, journeyId: string, when: "past" | "future", mode = "office") {
  const startsAt =
    when === "past"
      ? // A minute far in the past, so the open-slot index never meets a real booking.
        new Date(Date.UTC(2020, 0, 1) + Math.floor(Math.random() * 1e6) * 60_000).toISOString()
      : new Date(Date.UTC(2030, 0, 1) + Math.floor(Math.random() * 1e6) * 60_000).toISOString();
  const [booking] = rowsOf(
    await run(m.Prisma.sql`
      INSERT INTO booking (journey_id, mode, starts_at) VALUES (${journeyId}, ${mode}, ${startsAt}::timestamptz)
      RETURNING id::text AS id`),
  );
  return { bookingId: String(booking.id), startsAt };
}

const journeyState = async (run: RunSql, journeyId: string) =>
  rowsOf(
    await run(m.Prisma.sql`
      SELECT owner_id AS "ownerId", custom_action AS "customAction", next_check::text AS "nextCheck", revision
      FROM student_journeys WHERE id = ${journeyId}`),
  )[0];

test("db: a past booking's outcome still records for a deactivated student, outcome only (no next action, no owner fill)", opts, async () => {
  await rolledBack(async ({ run, staffId, studentId, journeyId }) => {
    const sql = m.Prisma.sql;
    // No owner, so an owner fill would show.
    await run(sql`UPDATE student_journeys SET owner_id = NULL WHERE id = ${journeyId}`);
    const { bookingId, startsAt } = await seedBooking(run, journeyId, "past");
    await deactivate(run, studentId);
    const before = await journeyState(run, journeyId);

    const actions = m.outcome.createOutcomeActions({
      getStaff: async () => ({ userId: staffId }),
      store: { transact: (fn) => fn(m.outcome.sqlOutcomeTx(run)) },
      log: () => {},
      postEvent: async () => "skipped",
    });
    const kept = { ok: true, next: null, kept: true };
    assert.deepEqual(
      await actions.recordOutcome({ studentId, bookingId, expectedStartsAt: startsAt, result: "completed", outcome: "not_now", routeId: null, notes: null }),
      kept,
    );
    assert.deepEqual(
      await actions.changeOutcome({ studentId, bookingId, outcome: "needs_help_choosing", routeId: null, notes: null }),
      kept,
    );
    const [b] = rowsOf(await run(sql`SELECT status::text AS status FROM booking WHERE id = ${bookingId}::uuid`));
    assert.equal(b.status, "completed");
    const [o] = rowsOf(await run(sql`SELECT count(*)::int AS n FROM consultation_outcomes WHERE booking_id = ${bookingId}::uuid`));
    assert.equal(o.n, 2);
    assert.deepEqual(await journeyState(run, journeyId), before, "owner, next action and revision unchanged");
    assert.equal(before.ownerId, null);
  });
});

test("db: Delayed and the meeting link on a deactivated student's booking: STUDENT_DEACTIVATED, no row changed", opts, async () => {
  await rolledBack(async ({ tx, run, staffId, studentId, journeyId }) => {
    const sql = m.Prisma.sql;
    const { bookingId } = await seedBooking(run, journeyId, "future", "online");
    await deactivate(run, studentId);
    const actions = m.consultationActions.createBookingActions({
      getStaff: async () => ({ userId: staffId }),
      store: m.consultationActions.sqlStore(tx),
      postEvent: async () => "skipped",
    });
    const refused = { ok: false, code: "STUDENT_DEACTIVATED" };
    for (const [label, call] of [
      ["delayed", () => actions.markDelayed({ bookingId })],
      ["link", () => actions.setMeetingLink({ bookingId, link: "https://meet.google.com/abc-defg-hij" })],
    ] as const) {
      await run(sql`SAVEPOINT booking_write`);
      assert.deepEqual(await call(), refused, label);
      await run(sql`ROLLBACK TO SAVEPOINT booking_write`);
    }
    const [b] = rowsOf(
      await run(sql`SELECT status::text AS status, meeting_link AS link FROM booking WHERE id = ${bookingId}::uuid`),
    );
    assert.deepEqual(b, { status: "scheduled", link: null });
  });
});

test("db: the file-request Undo restore refuses a deactivated student under the journey lock; the date stays", opts, async () => {
  await rolledBack(async ({ run, studentId }) => {
    await deactivate(run, studentId);
    const store = m.fileRequest.sqlFileRequestStore(run, (fn) => fn(run));
    await assert.rejects(
      store.restoreDue(studentId, randomUUID(), new Date().toISOString(), null, { refuseDeactivated: true }),
      m.active.StudentDeactivatedError,
    );
  });
});

// Held delete: transaction A takes the mobile delete's locks on the reserved student (journeys FOR
// UPDATE ORDER BY id, then users FOR NO KEY UPDATE), sets the marker and holds. Transaction B runs a
// guarded write path: it must wait on A (no stale read of the pre-delete row), and both finish with
// no deadlock once A rolls back. What B sees after a committed delete is the sequential test above
// (READ COMMITTED re-reads the users row after the wait).
const heldPaths: { name: string; write: (run: RunSql, tx: Tx, journeyId: string) => Promise<unknown> }[] = [
  { name: "lockStudentThenCheck (guardedWrite stores)", write: (run) => m.active.lockStudentThenCheck(run, HELD_STUDENT) },
  {
    name: "Set next action (stale revision, writes nothing)",
    write: (_run, tx, journeyId) =>
      m.detail.sqlDetailStore(tx).setNextAction(
        {
          studentId: HELD_STUDENT,
          journeyId,
          expectedRevision: 2_000_000_000,
          customAction: null,
          nextCheck: null,
          turn: "meetta",
          ownerId: null,
        },
        HELD_STUDENT,
      ),
  },
  { name: "plan confirm", write: (run, _tx, journeyId) => m.confirm.sqlConfirmTx(run).journey(journeyId, 1) },
  { name: "evidence review", write: (run) => m.decide.sqlDecideTx(run).lockJourney(HELD_STUDENT) },
  { name: "TOPIK staff write", write: (run) => m.topik.sqlTopikStaffTx(run).lockStudentJourney(HELD_STUDENT) },
  { name: "reschedule / walk-in guard", write: (run) => m.outcome.sqlOutcomeTx(run).guardStudent(HELD_STUDENT) },
];

for (const path of heldPaths) {
  test(`db: ${path.name} waits on a held student delete, then finishes with no deadlock`, opts, async () => {
    const sql = m.Prisma.sql;
    const [journey] = rowsOf(
      await m.sql.runDb(sql`
        SELECT id FROM student_journeys WHERE student_id = ${HELD_STUDENT} AND status = 'active' ORDER BY id LIMIT 1`),
    );
    assert.ok(journey, "the reserved student has an active journey");
    const journeyId = String(journey.id);

    let held = () => {};
    let release = () => {};
    const atHold = new Promise<void>((resolve) => (held = resolve));
    const releaseGate = new Promise<void>((resolve) => (release = resolve));
    const deletion = m.db
      .$transaction(
        async (tx) => {
          const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
          await run(sql`SELECT id FROM student_journeys WHERE student_id = ${HELD_STUDENT} ORDER BY id FOR UPDATE`);
          await run(sql`SELECT id FROM users WHERE id = ${HELD_STUDENT} FOR NO KEY UPDATE`);
          await deactivate(run, HELD_STUDENT);
          held();
          await releaseGate;
          throw new Rollback();
        },
        { maxWait: 10_000, timeout: 20_000 },
      )
      .catch((error: unknown) => error);
    await atHold;

    let pid = 0;
    let done = false;
    let started = () => {};
    const atStart = new Promise<void>((resolve) => (started = resolve));
    const writer = m.db
      .$transaction(
        async (tx) => {
          const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
          const [me] = rowsOf(await run(sql`SELECT pg_backend_pid() AS pid`));
          pid = Number(me.pid);
          started();
          await path.write(run, tx, journeyId);
          done = true;
          throw new Rollback();
        },
        { maxWait: 10_000, timeout: 20_000 },
      )
      .catch((error: unknown) => error);
    await atStart;

    try {
      assert.equal(await waitsOnLock(pid), true, `${path.name} should wait on the held delete`);
      assert.equal(done, false);
    } finally {
      release();
    }
    assert.ok((await deletion) instanceof Rollback);
    const outcome = await writer;
    assert.ok(outcome instanceof Rollback, String(outcome));
    assert.equal(done, true);
    const [after] = rowsOf(
      await m.sql.runDb(sql`SELECT "deactivatedAt" IS NULL AS active FROM users WHERE id = ${HELD_STUDENT}`),
    );
    assert.equal(after.active, true, "the rolled-back delete left the reserved student active");
  });
}

/** Whether backend `pid` waits on a lock, within ~4 s (under the writes' 5 s lock_timeout). */
async function waitsOnLock(pid: number) {
  for (let attempt = 0; attempt < 40; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const rows = rowsOf(
      await m.sql.runDb(m.Prisma.sql`
        SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = ${pid}::int AND wait_event_type = 'Lock'`),
    );
    if (Number(rows[0].n) > 0) return true;
  }
  return false;
}

// Edge review (15.2 x 16.1): a guarded Set next action naming owner S holds the student's journey
// lock while S is deactivated (users S FOR NO KEY UPDATE, then S's journeys cleared). Two real
// transactions on the reserved student and an active admin, both rolled back. The write runs as
// guardedWrite does on db (retryOnceOnDeadlock around its own transaction), so whichever order the
// locks meet in, both finish and no 40P01 reaches the action.
for (const order of ["write holds first", "deactivation holds first"] as const) {
  test(`db: a guarded Set next action and a staff deactivation of its owner (${order}): both finish`, opts, async () => {
    const sql = m.Prisma.sql;
    const staff = rowsOf(
      await m.sql.runDb(sql`
        SELECT id, role::text AS role FROM users
        WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY role DESC, id`),
    );
    const boss = Number(staff.find((r) => r.role === "super_admin")?.id);
    // 15.2's named test admin, touched only in rolled-back transactions.
    const owner = TEST_ADMIN;
    assert.ok(boss, "needs an active super admin");
    assert.ok(
      staff.some((r) => Number(r.id) === owner && r.role === "admin"),
      "test admin 200 must be an active admin",
    );
    const [journey] = rowsOf(
      await m.sql.runDb(sql`
        SELECT id, revision FROM student_journeys WHERE student_id = ${HELD_STUDENT} AND status = 'active'
        ORDER BY id LIMIT 1`),
    );
    const journeyId = String(journey.id);
    const revision = Number(journey.revision);

    const gate = () => {
      let open = () => {};
      const opened = new Promise<void>((resolve) => (open = resolve));
      return { open, opened };
    };
    const writeAtHold = gate();
    const writeGo = gate();
    const deactivationAtHold = gate();
    const deactivationGo = gate();
    let writeRuns = 0;

    const writer = m.active
      .retryOnceOnDeadlock(() =>
        m.db.$transaction(
          async (tx) => {
            writeRuns += 1;
            const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
            const row = {
              studentId: HELD_STUDENT,
              journeyId,
              expectedRevision: revision,
              customAction: null,
              nextCheck: null,
              turn: "meetta" as const,
              ownerId: owner,
            };
            if (order === "write holds first") {
              // Journey lock and the owner write (FOR SHARE on S), then hold.
              assert.equal(await m.detail.sqlDetailStore(tx).setNextAction(row, boss), true);
              writeAtHold.open();
              await writeGo.opened;
            } else {
              // Journey lock only, then hold; the owner check comes after the deactivation holds S.
              await m.active.lockStudentThenCheck(run, HELD_STUDENT);
              writeAtHold.open();
              await writeGo.opened;
              await m.detail.sqlDetailStore(tx).setNextAction(row, boss);
            }
            throw new Rollback();
          },
          { maxWait: 10_000, timeout: 20_000 },
        ),
      )
      .catch((error: unknown) => error);
    await writeAtHold.opened;

    const held: Transact = (fn) =>
      m.sql.dbTransact(async (run) => {
        const result = await fn(run);
        deactivationAtHold.open();
        await deactivationGo.opened;
        throw new Rollback(JSON.stringify(result));
      });
    const deactivation = m.accounts
      .setStaffAccountDeactivated(boss, owner, "deactivate", { transact: held })
      .catch((error: unknown) => error);

    if (order === "write holds first") {
      // The deactivation waits on the write's FOR SHARE of S; release the write first.
      await new Promise((resolve) => setTimeout(resolve, 300));
      writeGo.open();
      deactivationGo.open();
    } else {
      await deactivationAtHold.opened;
      writeGo.open(); // the write's owner check now waits on S
      await new Promise((resolve) => setTimeout(resolve, 300));
      deactivationGo.open();
    }
    const [w, d] = await Promise.all([writer, deactivation]);
    assert.ok(w instanceof Rollback, `the write ended with ${String(w)}`);
    assert.ok(d instanceof Rollback, `the deactivation ended with ${String(d)}`);
    assert.ok(writeRuns >= 1 && writeRuns <= 2);
    const [after] = rowsOf(
      await m.sql.runDb(sql`SELECT "deactivatedAt" IS NULL AS active FROM users WHERE id = ${owner}`),
    );
    assert.equal(after.active, true, "the rolled-back deactivation left test admin 200 active");
  });
}
