// 16.2 real-database checks for staff Deactivate / Reactivate on a student. Only area 16's reserved
// test student (UAT Student 3, 1288) and 15.2's test admin (200), always inside transactions that
// roll back, so nothing is committed. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql, Transact } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

const STUDENT = 1288;
const ADMIN = 200;

type Mods = {
  sql: typeof import("./sql");
  db: typeof import("./db").db;
  accounts: typeof import("./student-accounts");
  staffAccounts: typeof import("./staff-accounts");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let boss = 0;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    db: (await import("./db")).db,
    accounts: await import("./student-accounts"),
    staffAccounts: await import("./staff-accounts"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const sql = m.Prisma.sql;
  const staff = rowsOf(
    await m.sql.runDb(sql`
      SELECT id, role::text AS role FROM users
      WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id`),
  );
  boss = Number(staff.find((r) => r.role === "super_admin")?.id);
  assert.ok(boss, "needs an active super admin");
  assert.ok(staff.some((r) => Number(r.id) === ADMIN && r.role === "admin"), "test admin 200 must be an active admin");
  const [student] = rowsOf(
    await m.sql.runDb(sql`SELECT role::text AS role, "deactivatedAt" IS NULL AS active FROM users WHERE id = ${STUDENT}`),
  );
  assert.deepEqual(student, { role: "student", active: true }, "test student 1288 must be an active student");
});

const rowsOf = (rows: unknown[]) => z.array(z.record(z.string(), z.unknown())).parse(rows);

class Rollback extends Error {}

type Ctx = { run: RunSql; inTx: Transact };

/** Runs `fn` in one transaction that always rolls back; `inTx` runs the action's SQL inside it. */
async function rolledBack(fn: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        await fn({ run, inTx: (work) => work(run) });
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 20_000 },
    ),
    Rollback,
  );
}

async function marker(run: RunSql) {
  const [row] = rowsOf(
    await run(m.Prisma.sql`SELECT "deactivatedAt" AS at, "deactivatedById" AS by FROM users WHERE id = ${STUDENT}`),
  );
  return { at: row.at instanceof Date ? row.at.getTime() : null, by: row.by === null ? null : Number(row.by) };
}

async function events(run: RunSql) {
  return rowsOf(
    await run(m.Prisma.sql`
      SELECT actor_id AS actor, action FROM student_account_events
      WHERE student_id = ${STUDENT} AND created_at >= now() ORDER BY id`),
  ).map((r) => ({ actor: Number(r.actor), action: String(r.action) }));
}

const setMarker = (run: RunSql, by: number) =>
  run(m.Prisma.sql`
    UPDATE users SET "deactivatedAt" = now() - interval '1 day', "deactivatedById" = ${by}::int WHERE id = ${STUDENT}`);

async function journeyId(run: RunSql) {
  const [row] = rowsOf(
    await run(m.Prisma.sql`
      SELECT id FROM student_journeys WHERE student_id = ${STUDENT} AND status = 'active' ORDER BY id LIMIT 1`),
  );
  assert.ok(row, "the reserved student has an active journey");
  return String(row.id);
}

/** One open booking (one per journey): a random second keeps clear of real slots. */
async function addBooking(run: RunSql, offset: "future" | "past") {
  const when =
    offset === "future"
      ? m.Prisma.sql`now() + interval '400 days' + random() * interval '1 day'`
      : m.Prisma.sql`now() - interval '1 hour' - random() * interval '1 hour'`;
  // Any open booking the student already has is closed first, inside this rolled-back transaction.
  await run(m.Prisma.sql`
    UPDATE booking SET status = 'cancelled' WHERE journey_id = ${await journeyId(run)}
      AND status IN ('scheduled', 'delayed')`);
  const [row] = rowsOf(
    await run(m.Prisma.sql`
      INSERT INTO booking (journey_id, mode, starts_at) VALUES (${await journeyId(run)}, 'online', ${when})
      RETURNING id::text AS id`),
  );
  return String(row.id);
}

async function bookingStatus(run: RunSql, id: string) {
  const [row] = rowsOf(await run(m.Prisma.sql`SELECT status::text AS status FROM booking WHERE id = ${id}::uuid`));
  return String(row.status);
}

async function sessionCount(run: RunSql) {
  const [row] = rowsOf(await run(m.Prisma.sql`SELECT count(*)::int AS n FROM sessions WHERE "userId" = ${STUDENT}`));
  return Number(row.n);
}

async function addSession(run: RunSql) {
  await run(m.Prisma.sql`
    INSERT INTO sessions (id, "expiresAt", token, "updatedAt", "userId")
    VALUES (gen_random_uuid()::text, now() + interval '1 day', gen_random_uuid()::text, now(), ${STUDENT})`);
}

test("db: deactivate an active student: future booking cancelled, sessions gone, marker = caller, one event", opts, async () => {
  await rolledBack(async ({ run, inTx }) => {
    await addSession(run);
    const future = await addBooking(run, "future");
    assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "deactivate", { transact: inTx }), true);
    assert.equal(await bookingStatus(run, future), "cancelled");
    assert.equal(await sessionCount(run), 0);
    assert.equal((await marker(run)).by, ADMIN);
    assert.deepEqual(await events(run), [{ actor: ADMIN, action: "deactivate" }]);
  });
});

test("db: deactivate leaves a booking that already started for staff's outcome", opts, async () => {
  await rolledBack(async ({ run, inTx }) => {
    const past = await addBooking(run, "past");
    assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "deactivate", { transact: inTx }), true);
    assert.equal(await bookingStatus(run, past), "scheduled");
  });
});

test("db: deactivate never rewrites a staff marker (no-op, no event), also a second call", opts, async () => {
  await rolledBack(async ({ run, inTx }) => {
    await setMarker(run, boss);
    const before = await marker(run);
    assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "deactivate", { transact: inTx }), false);
    assert.deepEqual(await marker(run), before);
    assert.deepEqual(await events(run), []);
  });
  await rolledBack(async ({ run, inTx }) => {
    assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "deactivate", { transact: inTx }), true);
    const first = await marker(run);
    assert.equal(await m.accounts.setStudentAccountDeactivated(boss, STUDENT, "deactivate", { transact: inTx }), false);
    assert.deepEqual(await marker(run), first);
    assert.equal((await events(run)).length, 1);
  });
});

test("db: deactivate overwrites a self-delete with the caller's id and writes one event", opts, async () => {
  await rolledBack(async ({ run, inTx }) => {
    await setMarker(run, STUDENT);
    assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "deactivate", { transact: inTx }), true);
    assert.equal((await marker(run)).by, ADMIN);
    assert.deepEqual(await events(run), [{ actor: ADMIN, action: "deactivate" }]);
  });
});

test("db: reactivate clears either kind of marker with one event; an active student is a no-op", opts, async () => {
  for (const by of [boss, STUDENT]) {
    await rolledBack(async ({ run, inTx }) => {
      await setMarker(run, by);
      assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "reactivate", { transact: inTx, expectedKind: by === STUDENT ? "self" : "staff" }), true);
      assert.deepEqual(await marker(run), { at: null, by: null });
      assert.deepEqual(await events(run), [{ actor: ADMIN, action: "reactivate" }]);
    });
  }
  await rolledBack(async ({ run, inTx }) => {
    assert.equal(await m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "reactivate", { transact: inTx, expectedKind: "staff" }), false);
    assert.deepEqual(await events(run), []);
  });
});

test("db: a staff or missing target is notFound; a deactivated caller is forbidden; nothing written", opts, async () => {
  await rolledBack(async ({ run, inTx }) => {
    for (const action of ["deactivate", "reactivate"] as const) {
      for (const target of [ADMIN, 2_147_483_647]) {
        await assert.rejects(
          m.accounts.setStudentAccountDeactivated(boss, target, action, { transact: inTx, expectedKind: "staff" }),
          (error) => error instanceof m.accounts.StudentAccountError && error.code === "notFound",
        );
      }
    }
    await run(m.Prisma.sql`
      UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${boss}::int WHERE id = ${ADMIN}`);
    for (const action of ["deactivate", "reactivate"] as const) {
      await assert.rejects(
        m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, action, { transact: inTx, expectedKind: "staff" }),
        (error) => error instanceof m.accounts.StudentAccountError && error.code === "forbidden",
      );
    }
    // A student is never a caller.
    await assert.rejects(
      m.accounts.setStudentAccountDeactivated(STUDENT, STUDENT, "deactivate", { transact: inTx }),
      (error) => error instanceof m.accounts.StudentAccountError && error.code === "forbidden",
    );
    assert.deepEqual(await marker(run), { at: null, by: null });
    assert.deepEqual(await events(run), []);
  });
});

// Review edge 1: a page that showed "Deleted by student" must not reactivate a student staff have
// since deactivated (and the other way round): the kind is re-checked under the locks.
test("db: a stale reactivate (the kind changed since the page loaded) is changed and writes nothing", opts, async () => {
  await rolledBack(async ({ run, inTx }) => {
    await setMarker(run, STUDENT);
    // Staff deactivate on top of the self-delete, then a reactivate from a page that still shows "self".
    assert.equal(await m.accounts.setStudentAccountDeactivated(boss, STUDENT, "deactivate", { transact: inTx }), true);
    const staffMarker = await marker(run);
    await assert.rejects(
      m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "reactivate", { transact: inTx, expectedKind: "self" }),
      (error) => error instanceof m.accounts.StudentAccountError && error.code === "changed",
    );
    assert.deepEqual(await marker(run), staffMarker);
    assert.deepEqual(await events(run), [{ actor: boss, action: "deactivate" }]);
  });
  await rolledBack(async ({ run, inTx }) => {
    await setMarker(run, STUDENT);
    await assert.rejects(
      m.accounts.setStudentAccountDeactivated(ADMIN, STUDENT, "reactivate", { transact: inTx, expectedKind: "staff" }),
      (error) => error instanceof m.accounts.StudentAccountError && error.code === "changed",
    );
    assert.equal((await marker(run)).by, STUDENT);
    assert.deepEqual(await events(run), []);
  });
});

test("db: a reactivate waiting on a held staff deactivate re-reads the kind after the wait", opts, async () => {
  const sql = m.Prisma.sql;
  const held = gate();
  const release = gate();
  // A staff deactivation of the (self-deleted) student holds its locks; the reactivate from a page
  // showing "self" waits, then reads whatever the holder left. The holder rolls back, so it sees active.
  const deactivation = m.db
    .$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        await m.accounts.setStudentAccountDeactivated(boss, STUDENT, "deactivate", { transact: (work) => work(run) });
        held.open();
        await release.opened;
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    .catch((error: unknown) => error);
  await held.opened;
  let pid = 0;
  const reactivation = m.accounts
    .setStudentAccountDeactivated(ADMIN, STUDENT, "reactivate", {
      transact: heldTransact((p) => (pid = p), () => {}, Promise.resolve()),
      expectedKind: "self",
    })
    .catch((error: unknown) => error);
  try {
    assert.equal(await waitsOnLock(() => pid), true, "the reactivate should wait on the held deactivate");
  } finally {
    release.open();
  }
  assert.ok((await deactivation) instanceof Rollback);
  // Active after the rollback: nothing to reactivate (no-op), never a write from the stale kind.
  assert.ok(rolledBackWith(await reactivation, "false"));
  const [after] = rowsOf(await m.sql.runDb(sql`SELECT "deactivatedAt" IS NULL AS active FROM users WHERE id = ${STUDENT}`));
  assert.equal(after.active, true);
});

/** Whether backend `pid` waits on a lock, within ~4 s (under the 5 s lock_timeout). */
async function waitsOnLock(pidOf: () => number) {
  for (let attempt = 0; attempt < 40; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const pid = pidOf();
    if (pid === 0) continue;
    const rows = rowsOf(
      await m.sql.runDb(m.Prisma.sql`
        SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = ${pid}::int AND wait_event_type = 'Lock'`),
    );
    if (Number(rows[0].n) > 0) return true;
  }
  return false;
}

const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
};

/** A Transact that runs the work, reports its backend pid first, holds until `go`, then rolls back. */
function heldTransact(onPid: (pid: number) => void, atHold: () => void, go: Promise<void>): Transact {
  return (fn) =>
    m.sql.dbTransact(async (run) => {
      const [me] = rowsOf(await run(m.Prisma.sql`SELECT pg_backend_pid() AS pid`));
      onPid(Number(me.pid));
      const result = await fn(run);
      atHold();
      await go;
      throw new Rollback(JSON.stringify(result));
    });
}

const rolledBackWith = (error: unknown, result: string) =>
  error instanceof Rollback && error.message === result;

test("db: a held mobile-style delete makes a staff deactivate wait, then it finishes (no deadlock)", opts, async () => {
  const sql = m.Prisma.sql;
  const held = gate();
  const release = gate();
  // meetta-v3 server/account/repository.ts runDeleteAccount's locks and marker, then hold.
  const deletion = m.db
    .$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        await run(sql`SELECT id FROM student_journeys WHERE student_id = ${STUDENT} ORDER BY id FOR UPDATE`);
        await run(sql`SELECT id FROM users WHERE id = ${STUDENT} AND role = 'student' FOR NO KEY UPDATE`);
        await run(sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${STUDENT} WHERE id = ${STUDENT}`);
        held.open();
        await release.opened;
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    .catch((error: unknown) => error);
  await held.opened;

  let pid = 0;
  const deactivation = m.accounts
    .setStudentAccountDeactivated(ADMIN, STUDENT, "deactivate", { transact: heldTransact((p) => (pid = p), () => {}, Promise.resolve()) })
    .catch((error: unknown) => error);
  try {
    assert.equal(await waitsOnLock(() => pid), true, "the staff deactivate should wait on the held delete");
  } finally {
    release.open();
  }
  assert.ok((await deletion) instanceof Rollback);
  const outcome = await deactivation;
  assert.ok(rolledBackWith(outcome, "true"), String(outcome));
  const [after] = rowsOf(await m.sql.runDb(sql`SELECT "deactivatedAt" IS NULL AS active FROM users WHERE id = ${STUDENT}`));
  assert.equal(after.active, true, "both rolled back: 1288 stays active");
});

// 15.2 x 16.2: the caller (test admin 200) is deactivated by a super admin while deactivating a student.
for (const order of ["staff deactivation holds first", "student deactivation holds first"] as const) {
  test(`db: a 15.2 deactivation of the caller and a student deactivation (${order}): both finish`, opts, async () => {
    const sql = m.Prisma.sql;
    const staffHeld = gate();
    const staffGo = gate();
    const studentHeld = gate();
    const studentGo = gate();
    let staffPid = 0;
    let studentPid = 0;
    const startStaff = () =>
      m.staffAccounts
        .setStaffAccountDeactivated(boss, ADMIN, "deactivate", {
          transact: heldTransact((p) => (staffPid = p), staffHeld.open, staffGo.opened),
        })
        .catch((error: unknown) => error);
    const startStudent = () =>
      m.accounts
        .setStudentAccountDeactivated(
          ADMIN,
          STUDENT,
          "deactivate",
          { transact: heldTransact((p) => (studentPid = p), studentHeld.open, studentGo.opened) },
        )
        .catch((error: unknown) => error);

    let staff: Promise<unknown>;
    let student: Promise<unknown>;
    try {
      if (order === "staff deactivation holds first") {
        staff = startStaff();
        await staffHeld.opened;
        student = startStudent();
        assert.equal(await waitsOnLock(() => studentPid), true, "the student deactivation waits on the caller's row");
        staffGo.open();
        studentGo.open();
      } else {
        student = startStudent();
        await studentHeld.opened;
        staff = startStaff();
        assert.equal(await waitsOnLock(() => staffPid), true, "the staff deactivation waits on the caller's FOR SHARE");
        studentGo.open();
        staffGo.open();
      }
    } finally {
      staffGo.open();
      studentGo.open();
    }
    const [s, d] = await Promise.all([staff, student]);
    assert.ok(s instanceof Rollback, `the staff deactivation ended with ${String(s)}`);
    // Both orders end with the caller still active (the held 15.2 write rolled back), so the student write lands.
    assert.ok(rolledBackWith(d, "true"), `the student deactivation ended with ${String(d)}`);
    const rows = rowsOf(
      await m.sql.runDb(sql`
        SELECT id, "deactivatedAt" IS NULL AS active FROM users WHERE id IN (${ADMIN}, ${STUDENT}) ORDER BY id`),
    );
    assert.deepEqual(rows.map((r) => r.active), [true, true], "both rolled back: 200 and 1288 stay active");
  });
}
