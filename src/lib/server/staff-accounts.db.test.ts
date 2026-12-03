// Real-database checks of the staff account writes and their staff_audit_events rows on Neon.
// Every case runs inside one transaction that is always rolled back, on users it seeds there, so no
// rows remain; the inner "transaction" each write opens is a savepoint, so a failed write rolls back
// exactly as its own transaction would. The one concurrent case uses two real transactions that both
// roll back. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql, Transact } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  sql: typeof import("./sql");
  db: typeof import("./db").db;
  accounts: typeof import("./staff-accounts");
  directory: typeof import("./staff-directory");
  intake: typeof import("./student-intake-actions");
  detail: typeof import("./student-detail");
  outcome: typeof import("./consultation-outcome");
  students: typeof import("./students");
  changeOwner: typeof import("@/features/students/lib/change-owner");
  auth: typeof import("./auth").auth;
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    db: (await import("./db")).db,
    accounts: await import("./staff-accounts"),
    directory: await import("./staff-directory"),
    intake: await import("./student-intake-actions"),
    detail: await import("./student-detail"),
    outcome: await import("./consultation-outcome"),
    students: await import("./students"),
    changeOwner: await import("@/features/students/lib/change-owner"),
    auth: (await import("./auth")).auth,
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

const rowsOf = (rows: unknown[]) => z.array(z.record(z.string(), z.unknown())).parse(rows);
const auditSchema = z.object({
  action: z.string(),
  actorId: z.number().nullable(),
  targetId: z.number(),
  details: z.record(z.string(), z.unknown()),
});

class Rollback extends Error {}

/** A savepoint standing in for the write's own transaction; a statement containing `failOn` throws. */
function nested(outer: RunSql, { failOn }: { failOn?: string } = {}): Transact {
  const sql = m.Prisma.sql;
  const run: RunSql = (query) => {
    if (failOn && query.sql.includes(failOn)) {
      throw new Error(failOn === "staff_audit_events" ? "audit insert failed" : `${failOn} insert failed`);
    }
    return outer(query);
  };
  return async (fn) => {
    await outer(sql`SAVEPOINT staff_write`);
    try {
      const result = await fn(run);
      await outer(sql`RELEASE SAVEPOINT staff_write`);
      return result;
    } catch (error) {
      await outer(sql`ROLLBACK TO SAVEPOINT staff_write`);
      throw error;
    }
  };
}

type Ctx = {
  run: RunSql;
  tx: Tx;
  deps: { transact: Transact; hash: (password: string) => Promise<string> };
  failingDeps: { transact: Transact; hash: (password: string) => Promise<string> };
  seed: (role: string, password?: string) => Promise<number>;
  audit: (targetId: number) => Promise<z.infer<typeof auditSchema>[]>;
  roleOf: (id: number) => Promise<string>;
};

/** Runs `fn` in a transaction that always rolls back. */
async function rolledBack(fn: (ctx: Ctx) => Promise<void>) {
  const sql = m.Prisma.sql;
  const hash = async (password: string) => (await m.auth.$context).password.hash(password);
  await assert.rejects(
    m.db.$transaction(async (tx) => {
      const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
      const seed = async (role: string, password = "seed-password") => {
        const [row] = rowsOf(
          await run(sql`
            INSERT INTO users (name, email, role, "emailVerified")
            VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, ${role}::account_role, false)
            RETURNING id`),
        );
        const id = Number(row.id);
        await run(sql`
          INSERT INTO accounts (id, "accountId", "providerId", "userId", password)
          VALUES (${randomUUID()}, ${String(id)}, 'credential', ${id}, ${await hash(password)})`);
        return id;
      };
      const audit = async (targetId: number) =>
        z.array(auditSchema).parse(
          await run(sql`
            SELECT action::text AS action, actor_id AS "actorId", target_id AS "targetId", details
            FROM staff_audit_events WHERE target_id = ${targetId} ORDER BY id`),
        );
      const roleOf = async (id: number) =>
        String(rowsOf(await run(sql`SELECT role::text AS role FROM users WHERE id = ${id}`))[0]?.role);
      await fn({
        run,
        tx,
        deps: { transact: nested(run), hash },
        failingDeps: { transact: nested(run, { failOn: "staff_audit_events" }), hash },
        seed,
        audit,
        roleOf,
      });
      throw new Rollback();
    }, { maxWait: 10_000, timeout: 20_000 }),
    Rollback,
  );
}

const newStaff = (role: "admin" | "super_admin" = "admin") => ({
  name: "DB Test Staff",
  email: `DB-Test-${randomUUID()}@Meetta.test`,
  password: "first-password",
  role,
});

async function userByEmail(run: RunSql, email: string) {
  const sql = m.Prisma.sql;
  return rowsOf(
    await run(sql`
      SELECT u.id, u.role::text AS role, a.password, a."providerId"
      FROM users u LEFT JOIN accounts a ON a."userId" = u.id
      WHERE u.email = ${email.trim().toLowerCase()}`),
  );
}

async function verify(hash: unknown, password: string) {
  return (await m.auth.$context).password.verify({ hash: String(hash), password });
}

// Create

test("db: an admin create writes the user, a credential that verifies, and one create audit row", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit }) => {
    const actor = await seed("super_admin");
    const input = newStaff();
    const { id } = await m.accounts.createStaffAccount(input, { source: "admin", actorId: actor }, deps);
    const [user] = await userByEmail(run, input.email);
    assert.equal(Number(user.id), id);
    assert.equal(user.role, "admin");
    assert.equal(user.providerId, "credential");
    assert.equal(await verify(user.password, "first-password"), true);
    assert.deepEqual(await audit(id), [
      { action: "create", actorId: actor, targetId: id, details: { role: "admin", source: "admin" } },
    ]);
  });
});

test("db: a CLI create has no actor and source cli", opts, async () => {
  await rolledBack(async ({ deps, audit }) => {
    const { id } = await m.accounts.createStaffAccount(newStaff("super_admin"), { source: "cli" }, deps);
    assert.deepEqual(await audit(id), [
      { action: "create", actorId: null, targetId: id, details: { role: "super_admin", source: "cli" } },
    ]);
  });
});

test("db: a failed audit insert rolls the create back", opts, async () => {
  await rolledBack(async ({ run, failingDeps, seed }) => {
    const actor = await seed("super_admin");
    const input = newStaff();
    await assert.rejects(
      m.accounts.createStaffAccount(input, { source: "admin", actorId: actor }, failingDeps),
      { message: "audit insert failed" },
    );
    assert.deepEqual(await userByEmail(run, input.email), []);
  });
});

test("db: an existing staff or student email is refused with no audit row", opts, async () => {
  await rolledBack(async ({ run, deps, audit }) => {
    const input = newStaff();
    const { id } = await m.accounts.createStaffAccount(input, { source: "cli" }, deps);
    await assert.rejects(m.accounts.createStaffAccount({ ...input, role: "super_admin" }, { source: "cli" }, deps), {
      code: "staffExists",
    });
    assert.equal((await audit(id)).length, 1);
    const sql = m.Prisma.sql;
    await run(sql`UPDATE users SET role = 'student' WHERE id = ${id}`);
    await assert.rejects(m.accounts.createStaffAccount(input, { source: "cli" }, deps), { code: "emailUnavailable" });
    assert.equal((await audit(id)).length, 1);
  });
});

// Reset

test("db: an admin reset replaces the hash, ends the target's sessions only, and writes one audit row", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit }) => {
    const sql = m.Prisma.sql;
    const actor = await seed("super_admin");
    const target = await seed("admin", "old-password");
    for (const userId of [target, target, actor]) {
      await run(sql`
        INSERT INTO sessions (id, "expiresAt", token, "updatedAt", "userId")
        VALUES (${randomUUID()}, now() + interval '1 day', ${randomUUID()}, now(), ${userId})`);
    }
    await m.accounts.resetStaffPassword(target, "new-password", { source: "admin", actorId: actor }, { allowSuperAdmin: false }, deps);
    const [account] = rowsOf(await run(sql`SELECT password FROM accounts WHERE "userId" = ${target}`));
    assert.equal(await verify(account.password, "new-password"), true);
    const sessions = rowsOf(await run(sql`SELECT "userId" FROM sessions WHERE "userId" IN (${target}, ${actor})`));
    assert.deepEqual(sessions.map((row) => Number(row.userId)), [actor]);
    assert.deepEqual(await audit(target), [
      { action: "password_reset", actorId: actor, targetId: target, details: { source: "admin" } },
    ]);
  });
});

test("db: a CLI reset works on a super admin, with no actor and source cli", opts, async () => {
  await rolledBack(async ({ deps, seed, audit }) => {
    const target = await seed("super_admin");
    await m.accounts.resetStaffPassword(target, "new-password", { source: "cli" }, undefined, deps);
    assert.deepEqual(await audit(target), [
      { action: "password_reset", actorId: null, targetId: target, details: { source: "cli" } },
    ]);
  });
});

test("db: reset refuses a protected super admin and a student, writing nothing", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit }) => {
    const sql = m.Prisma.sql;
    const actor = await seed("super_admin");
    const boss = await seed("super_admin", "boss-password");
    const student = await seed("student", "student-pass");
    const by = { source: "admin", actorId: actor } as const;
    await assert.rejects(m.accounts.resetStaffPassword(boss, "new-password", by, { allowSuperAdmin: false }, deps), {
      code: "protected",
    });
    await assert.rejects(m.accounts.resetStaffPassword(student, "new-password", by, { allowSuperAdmin: false }, deps), {
      code: "notFound",
    });
    const [account] = rowsOf(await run(sql`SELECT password FROM accounts WHERE "userId" = ${boss}`));
    assert.equal(await verify(account.password, "boss-password"), true);
    assert.deepEqual([...(await audit(boss)), ...(await audit(student))], []);
  });
});

test("db: a failed audit insert rolls the reset back (hash and sessions kept)", opts, async () => {
  await rolledBack(async ({ run, failingDeps, seed }) => {
    const sql = m.Prisma.sql;
    const actor = await seed("super_admin");
    const target = await seed("admin", "old-password");
    await run(sql`
      INSERT INTO sessions (id, "expiresAt", token, "updatedAt", "userId")
      VALUES (${randomUUID()}, now() + interval '1 day', ${randomUUID()}, now(), ${target})`);
    await assert.rejects(
      m.accounts.resetStaffPassword(target, "new-password", { source: "admin", actorId: actor }, {}, failingDeps),
      { message: "audit insert failed" },
    );
    const [account] = rowsOf(await run(sql`SELECT password FROM accounts WHERE "userId" = ${target}`));
    assert.equal(await verify(account.password, "old-password"), true);
    assert.equal(rowsOf(await run(sql`SELECT 1 FROM sessions WHERE "userId" = ${target}`)).length, 1);
  });
});

// Role change

test("db: a promotion and a demotion each write the role, updatedAt and one role_change audit row", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit, roleOf }) => {
    const sql = m.Prisma.sql;
    const actor = await seed("super_admin");
    const target = await seed("admin");
    await run(sql`UPDATE users SET "updatedAt" = now() - interval '1 day' WHERE id = ${target}`);
    assert.deepEqual(await m.accounts.changeStaffAccountRole(actor, target, "super_admin", deps), {
      from: "admin",
      to: "super_admin",
    });
    assert.equal(await roleOf(target), "super_admin");
    const [row] = rowsOf(await run(sql`SELECT "updatedAt" > now() - interval '1 minute' AS fresh FROM users WHERE id = ${target}`));
    assert.equal(row.fresh, true);
    assert.deepEqual(await m.accounts.changeStaffAccountRole(actor, target, "admin", deps), {
      from: "super_admin",
      to: "admin",
    });
    assert.equal(await roleOf(target), "admin");
    assert.deepEqual(await audit(target), [
      { action: "role_change", actorId: actor, targetId: target, details: { from: "admin", to: "super_admin" } },
      { action: "role_change", actorId: actor, targetId: target, details: { from: "super_admin", to: "admin" } },
    ]);
  });
});

test("db: a change to the role someone already has writes nothing (double submit)", opts, async () => {
  await rolledBack(async ({ deps, seed, audit }) => {
    const actor = await seed("super_admin");
    const target = await seed("admin");
    assert.equal(await m.accounts.changeStaffAccountRole(actor, target, "admin", deps), null);
    assert.deepEqual(await m.accounts.changeStaffAccountRole(actor, target, "super_admin", deps), {
      from: "admin",
      to: "super_admin",
    });
    assert.equal(await m.accounts.changeStaffAccountRole(actor, target, "super_admin", deps), null);
    assert.equal((await audit(target)).length, 1);
  });
});

test("db: a student or unknown target is notFound; a caller who is not a super admin is forbidden", opts, async () => {
  await rolledBack(async ({ deps, seed, audit, roleOf }) => {
    const actor = await seed("super_admin");
    const admin = await seed("admin");
    const student = await seed("student");
    await assert.rejects(m.accounts.changeStaffAccountRole(actor, student, "admin", deps), { code: "notFound" });
    await assert.rejects(m.accounts.changeStaffAccountRole(actor, 2_147_483_647, "admin", deps), { code: "notFound" });
    await assert.rejects(m.accounts.changeStaffAccountRole(admin, student, "admin", deps), { code: "forbidden" });
    assert.equal(await roleOf(student), "student");
    assert.deepEqual(await audit(student), []);
  });
});

test("db: opposite demotions one after the other: the second caller is forbidden, one audit row, a super admin remains", opts, async () => {
  await rolledBack(async ({ deps, seed, audit, roleOf }) => {
    const a = await seed("super_admin");
    const b = await seed("super_admin");
    await m.accounts.changeStaffAccountRole(a, b, "admin", deps);
    await assert.rejects(m.accounts.changeStaffAccountRole(b, a, "admin", deps), { code: "forbidden" });
    assert.equal(await roleOf(a), "super_admin");
    assert.equal(await roleOf(b), "admin");
    assert.equal((await audit(a)).length + (await audit(b)).length, 1);
  });
});

test("db: demoting the last super admin is refused", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit, roleOf }) => {
    const sql = m.Prisma.sql;
    // Inside this rolled-back transaction only: every other super admin becomes admin.
    await run(sql`UPDATE users SET role = 'admin' WHERE role = 'super_admin'`);
    const last = await seed("super_admin");
    // The action refuses `self` before this; called directly, the count check still holds.
    await assert.rejects(m.accounts.changeStaffAccountRole(last, last, "admin", deps), { code: "lastSuperAdmin" });
    assert.equal(await roleOf(last), "super_admin");
    assert.deepEqual(await audit(last), []);
  });
});

test("db: a failed audit insert leaves the role unchanged", opts, async () => {
  await rolledBack(async ({ failingDeps, seed, roleOf }) => {
    const actor = await seed("super_admin");
    const target = await seed("admin");
    await assert.rejects(m.accounts.changeStaffAccountRole(actor, target, "super_admin", failingDeps), {
      message: "audit insert failed",
    });
    assert.equal(await roleOf(target), "admin");
  });
});

test("db: the audit table refuses details beyond from/to/role/source", opts, async () => {
  await rolledBack(async ({ run, seed }) => {
    const sql = m.Prisma.sql;
    const target = await seed("admin");
    await run(sql`SAVEPOINT bad_details`);
    await assert.rejects(
      run(sql`
        INSERT INTO staff_audit_events (action, target_id, details)
        VALUES ('create', ${target}, '{"email":"x@meetta.test"}'::jsonb)`),
    );
    await run(sql`ROLLBACK TO SAVEPOINT bad_details`);
  });
});

/** A real transaction that does its work, then holds its locks until released, then rolls back. */
function holding() {
  let reached = () => {};
  let release = () => {};
  const atGate = new Promise<void>((resolve) => (reached = resolve));
  const gate = new Promise<void>((resolve) => (release = resolve));
  const transact: Transact = (fn) =>
    m.sql.dbTransact(async (run) => {
      const result = await fn(run);
      reached();
      await gate;
      throw new Rollback(JSON.stringify(result));
    });
  return { transact, atGate, release };
}

// Two real transactions on the live staff rows, both rolled back: the second role change waits on
// the first one's row locks (super admins + target, in id order) instead of reading stale roles.
// Once the first commits, READ COMMITTED re-checks the locked rows, which is the sequential case above.
test("db: parallel role changes serialize on the locked super admin rows", opts, async () => {
  const sql = m.Prisma.sql;
  const staff = rowsOf(
    await m.sql.runDb(sql`
      SELECT id, role::text AS role FROM users WHERE role IN ('admin', 'super_admin') ORDER BY role DESC, id`),
  );
  const boss = staff.find((row) => row.role === "super_admin");
  const admin = staff.find((row) => row.role === "admin");
  assert.ok(boss && admin, "needs a super admin and an admin");
  const actor = Number(boss.id);
  const target = Number(admin.id);

  const one = holding();
  const first = m.accounts.changeStaffAccountRole(actor, target, "super_admin", { transact: one.transact });
  await one.atGate;
  const two = holding();
  two.release();
  let secondDone = false;
  const second = m.accounts
    .changeStaffAccountRole(actor, target, "super_admin", { transact: two.transact })
    .finally(() => (secondDone = true));

  // The second transaction is blocked on a row lock while the first holds its locks.
  let waiting = false;
  for (let attempt = 0; attempt < 40 && !waiting; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const rows = rowsOf(
      await m.sql.runDb(sql`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND query LIKE '%FOR NO KEY UPDATE%' AND query LIKE '%super_admin%'`),
    );
    waiting = Number(rows[0].n) > 0;
  }
  assert.equal(waiting, true, "second transaction should wait on the first one's locks");
  assert.equal(secondDone, false);

  one.release();
  // Each transaction saw the target as admin when it ran: the first changed it (rolled back), the
  // second ran after the first rolled back and changed it again (rolled back too).
  await assert.rejects(first, { message: JSON.stringify({ from: "admin", to: "super_admin" }) });
  await assert.rejects(second, { message: JSON.stringify({ from: "admin", to: "super_admin" }) });
  const [after] = rowsOf(await m.sql.runDb(sql`SELECT role::text AS role FROM users WHERE id = ${target}`));
  assert.equal(after.role, "admin");
});

// Deactivation (15.2)

/** A student with an active journey (revision 0) owned by `ownerId`, through the intake SQL. */
async function seedJourney(ctx: Ctx, createdById: number, ownerId: number | null) {
  const studentId = await m.intake.sqlStore(ctx.tx).create(newStudent(createdById, ownerId));
  assert.ok(studentId, "the owner must be active staff");
  return { studentId, journeyId: await journeyOf(ctx.run, studentId) };
}

const newStudent = (createdById: number, ownerId: number | null): import("./student-intake-actions").NewStudent => ({
  name: "DB Test Student",
  email: `db-test-${randomUUID()}@meetta.test`,
  createdById,
  ownerId,
  phone: null,
  contactChannel: "viber",
  contactPerson: "student",
  cameInBy: "office",
  heardFrom: null,
  firstNote: null,
  nextActor: ownerId === null ? "noOne" : "meetta",
});

async function journeyOf(run: RunSql, studentId: number) {
  const [row] = rowsOf(await run(m.Prisma.sql`SELECT id FROM student_journeys WHERE student_id = ${studentId}`));
  return String(row.id);
}

async function journey(run: RunSql, journeyId: string) {
  const [row] = rowsOf(
    await run(m.Prisma.sql`SELECT owner_id AS "ownerId", revision FROM student_journeys WHERE id = ${journeyId}`),
  );
  return { ownerId: row.ownerId === null ? null : Number(row.ownerId), revision: Number(row.revision) };
}

async function addSession(run: RunSql, userId: number) {
  await run(m.Prisma.sql`
    INSERT INTO sessions (id, "expiresAt", token, "updatedAt", "userId")
    VALUES (${randomUUID()}, now() + interval '1 day', ${randomUUID()}, now(), ${userId})`);
}

async function sessionCount(run: RunSql, userId: number) {
  return rowsOf(await run(m.Prisma.sql`SELECT 1 FROM sessions WHERE "userId" = ${userId}`)).length;
}

async function marker(run: RunSql, userId: number) {
  const [row] = rowsOf(
    await run(m.Prisma.sql`SELECT "deactivatedAt" IS NOT NULL AS deactivated, "deactivatedById" AS by FROM users WHERE id = ${userId}`),
  );
  return { deactivated: row.deactivated, by: row.by === null ? null : Number(row.by) };
}

const setNextAction = (studentId: number, journeyId: string, ownerId: number | null, expectedRevision: number) => ({
  studentId,
  journeyId,
  expectedRevision,
  customAction: null,
  nextCheck: null,
  turn: "meetta" as const,
  ownerId,
});

test("db: the deactivation audit CHECK refuses a NULL actor, actor = target and non-empty details", opts, async () => {
  await rolledBack(async ({ run, seed }) => {
    const sql = m.Prisma.sql;
    const actor = await seed("super_admin");
    const target = await seed("admin");
    for (const action of ["deactivate", "reactivate"]) {
      for (const [actorId, details] of [
        [null, "{}"],
        [target, "{}"],
        [actor, '{"source":"admin"}'],
      ] as const) {
        await run(sql`SAVEPOINT bad_audit`);
        await assert.rejects(
          run(sql`
            INSERT INTO staff_audit_events (action, actor_id, target_id, details)
            VALUES (${action}::staff_audit_action, ${actorId}, ${target}, ${details}::jsonb)`),
          /staff_audit_events_deactivation|violates check constraint/,
          `${action} ${actorId} ${details}`,
        );
        await run(sql`ROLLBACK TO SAVEPOINT bad_audit`);
      }
    }
  });
});

test("db: deactivate sets the marker, ends only their sessions, unassigns only their students with a revision bump, one audit row", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, deps, seed, audit } = ctx;
    const actor = await seed("super_admin");
    const target = await seed("admin");
    const other = await seed("admin");
    for (const userId of [target, target, other]) await addSession(run, userId);
    const mine = [await seedJourney(ctx, actor, target), await seedJourney(ctx, actor, target)];
    const theirs = await seedJourney(ctx, actor, other);

    assert.deepEqual(await m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", deps), { journeysCleared: 2 });
    assert.deepEqual(await marker(run, target), { deactivated: true, by: actor });
    assert.equal(await sessionCount(run, target), 0);
    assert.equal(await sessionCount(run, other), 1);
    for (const { journeyId } of mine) assert.deepEqual(await journey(run, journeyId), { ownerId: null, revision: 1 });
    assert.deepEqual(await journey(run, theirs.journeyId), { ownerId: other, revision: 0 });
    assert.deepEqual(await audit(target), [{ action: "deactivate", actorId: actor, targetId: target, details: {} }]);
  });
});

test("db: reactivate clears the marker, ends their sessions again, leaves students unassigned, one audit row", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, deps, seed, audit } = ctx;
    const actor = await seed("super_admin");
    const target = await seed("admin", "old-password");
    const { journeyId } = await seedJourney(ctx, actor, target);
    await m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", deps);
    // A session that raced the deactivation.
    await addSession(run, target);
    assert.deepEqual(await m.accounts.setStaffAccountDeactivated(actor, target, "reactivate", deps), { journeysCleared: 0 });
    assert.deepEqual(await marker(run, target), { deactivated: false, by: null });
    assert.equal(await sessionCount(run, target), 0);
    assert.deepEqual(await journey(run, journeyId), { ownerId: null, revision: 1 });
    const [account] = rowsOf(await run(m.Prisma.sql`SELECT password FROM accounts WHERE "userId" = ${target}`));
    assert.equal(await verify(account.password, "old-password"), true);
    assert.deepEqual(
      (await audit(target)).map((row) => row.action),
      ["deactivate", "reactivate"],
    );
  });
});

test("db: deactivating or reactivating into the current state writes nothing (double submit)", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit }) => {
    const actor = await seed("super_admin");
    const target = await seed("admin");
    await addSession(run, target);
    assert.equal(await m.accounts.setStaffAccountDeactivated(actor, target, "reactivate", deps), null);
    assert.equal(await sessionCount(run, target), 1);
    await m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", deps);
    assert.equal(await m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", deps), null);
    assert.equal((await audit(target)).length, 1);
  });
});

test("db: deactivate refuses a student or missing target (notFound) and an admin or deactivated caller (forbidden)", opts, async () => {
  await rolledBack(async ({ deps, seed, audit }) => {
    const actor = await seed("super_admin");
    const admin = await seed("admin");
    const student = await seed("student");
    const ghost = await seed("super_admin");
    await assert.rejects(m.accounts.setStaffAccountDeactivated(actor, student, "deactivate", deps), { code: "notFound" });
    await assert.rejects(m.accounts.setStaffAccountDeactivated(actor, 2_147_483_647, "deactivate", deps), { code: "notFound" });
    await assert.rejects(m.accounts.setStaffAccountDeactivated(admin, student, "deactivate", deps), { code: "forbidden" });
    await m.accounts.setStaffAccountDeactivated(actor, ghost, "deactivate", deps);
    await assert.rejects(m.accounts.setStaffAccountDeactivated(ghost, admin, "deactivate", deps), { code: "forbidden" });
    await assert.rejects(m.accounts.changeStaffAccountRole(ghost, admin, "super_admin", deps), { code: "forbidden" });
    assert.deepEqual([...(await audit(student)), ...(await audit(admin))], []);
  });
});

test("db: the last active super admin can't be deactivated or demoted while a deactivated super admin exists", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit, roleOf }) => {
    const sql = m.Prisma.sql;
    // Inside this rolled-back transaction only: every other active super admin becomes admin.
    await run(sql`UPDATE users SET role = 'admin' WHERE role = 'super_admin' AND "deactivatedAt" IS NULL`);
    const last = await seed("super_admin");
    const ghost = await seed("super_admin");
    await m.accounts.setStaffAccountDeactivated(last, ghost, "deactivate", deps);
    // The actions refuse `self` before this; called directly, the count of active super admins holds.
    await assert.rejects(m.accounts.setStaffAccountDeactivated(last, last, "deactivate", deps), { code: "lastSuperAdmin" });
    await assert.rejects(m.accounts.changeStaffAccountRole(last, last, "admin", deps), { code: "lastSuperAdmin" });
    assert.equal(await roleOf(last), "super_admin");
    assert.deepEqual(await marker(run, last), { deactivated: false, by: null });
    assert.deepEqual(await audit(last), []);
  });
});

test("db: two super admins deactivating each other: the second is forbidden and one stays active", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit }) => {
    const a = await seed("super_admin");
    const b = await seed("super_admin");
    await m.accounts.setStaffAccountDeactivated(a, b, "deactivate", deps);
    await assert.rejects(m.accounts.setStaffAccountDeactivated(b, a, "deactivate", deps), { code: "forbidden" });
    assert.deepEqual(await marker(run, a), { deactivated: false, by: null });
    assert.equal((await audit(a)).length + (await audit(b)).length, 1);
  });
});

test("db: a failed audit insert rolls the deactivation back (marker, sessions and owners kept)", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, failingDeps, seed } = ctx;
    const actor = await seed("super_admin");
    const target = await seed("admin");
    await addSession(run, target);
    const { journeyId } = await seedJourney(ctx, actor, target);
    await assert.rejects(m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", failingDeps), {
      message: "audit insert failed",
    });
    assert.deepEqual(await marker(run, target), { deactivated: false, by: null });
    assert.equal(await sessionCount(run, target), 1);
    assert.deepEqual(await journey(run, journeyId), { ownerId: target, revision: 0 });
  });
});

test("db: change role, reset (app and CLI) and create refuse a deactivated person", opts, async () => {
  await rolledBack(async ({ run, deps, seed, audit }) => {
    const actor = await seed("super_admin");
    const target = await seed("admin", "old-password");
    await m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", deps);
    await assert.rejects(m.accounts.changeStaffAccountRole(actor, target, "super_admin", deps), { code: "deactivated" });
    await assert.rejects(m.accounts.changeStaffAccountRole(actor, target, "admin", deps), { code: "deactivated" });
    const by = { source: "admin", actorId: actor } as const;
    await assert.rejects(m.accounts.resetStaffPassword(target, "new-password", by, { allowSuperAdmin: false }, deps), {
      code: "deactivated",
    });
    await assert.rejects(m.accounts.resetStaffPassword(target, "new-password", { source: "cli" }, undefined, deps), {
      code: "deactivated",
    });
    const [user] = rowsOf(await run(m.Prisma.sql`SELECT email FROM users WHERE id = ${target}`));
    await assert.rejects(
      m.accounts.createStaffAccount({ name: "Again", email: String(user.email), password: "first-password", role: "admin" }, by, deps),
      { code: "staffDeactivated" },
    );
    const [account] = rowsOf(await run(m.Prisma.sql`SELECT password FROM accounts WHERE "userId" = ${target}`));
    assert.equal(await verify(account.password, "old-password"), true);
    assert.equal((await audit(target)).length, 1);
  });
});

test("db: intake, Set next action and the consultation outcome never take a deactivated owner; staffOptions omits them", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, deps, seed } = ctx;
    const actor = await seed("super_admin");
    const target = await seed("admin");
    await run(m.Prisma.sql`UPDATE users SET name = ${`DB Test ${target}`} WHERE id = ${target}`);
    const store = m.intake.sqlStore(tx);
    assert.ok((await store.staffOptions(`DB Test ${target}`)).length === 1);
    const { studentId, journeyId } = await seedJourney(ctx, actor, null);
    await m.accounts.setStaffAccountDeactivated(actor, target, "deactivate", deps);

    assert.deepEqual(await store.staffOptions(`DB Test ${target}`), []);
    assert.equal(await store.create(newStudent(actor, target)), null);
    assert.equal(await m.detail.sqlDetailStore(tx).setNextAction(setNextAction(studentId, journeyId, target, 0), actor), false);
    assert.equal(await m.outcome.sqlOutcomeTx(run).setNextAction(journeyId, target, null), true);
    assert.deepEqual(await journey(run, journeyId), { ownerId: null, revision: 1 });
    // An active recorder still becomes the owner.
    assert.equal(await m.outcome.sqlOutcomeTx(run).setNextAction(journeyId, actor, null), true);
    assert.deepEqual(await journey(run, journeyId), { ownerId: actor, revision: 2 });
  });
});

test("db: listStaff pages across the active / deactivated boundary with no duplicates or gaps", opts, async () => {
  await rolledBack(async ({ run, deps, seed }) => {
    const actor = await seed("super_admin");
    for (const role of ["super_admin", "admin", "admin"]) {
      await m.accounts.setStaffAccountDeactivated(actor, await seed(role), "deactivate", deps);
    }
    await seed("admin");
    await seed("student");
    const { rows: all, total } = await m.directory.listStaff({ offset: 0, limit: 10_000 }, run);
    assert.equal(all.length, total);
    const rank = (row: (typeof all)[number]) => (row.deactivated ? 2 : row.role === "super_admin" ? 0 : 1);
    assert.deepEqual(all.map(rank), all.map(rank).toSorted((x, y) => x - y));
    assert.ok(all.some((row) => row.deactivated) && all.some((row) => !row.deactivated));
    for (const size of [1, 2, 3]) {
      const paged = [];
      for (let offset = 0; offset < total + size; offset += size) {
        const page = await m.directory.listStaff({ offset, limit: size }, run);
        assert.equal(page.total, total);
        paged.push(...page.rows);
      }
      assert.deepEqual(paged.map((row) => row.id), all.map((row) => row.id), `page size ${size}`);
    }
  });
});

/**
 * Held deactivation: a real transaction deactivates a live admin and holds its locks; an owner
 * write naming that admin, in its own real transaction, must wait on the admin's row (FOR SHARE)
 * rather than read the pre-deactivation row. Both roll back, so nothing is committed; what the
 * write sees after a committed deactivation is the sequential test above (READ COMMITTED re-checks
 * the locked row).
 */
async function heldDeactivation(write: (tx: Tx, run: RunSql, ownerId: number, createdById: number) => Promise<unknown>) {
  const { boss, admin: owner } = await liveStaff();

  // The writer seeds its own creator first (no lock on the rows the deactivation takes), then waits.
  let seeded = () => {};
  let go = () => {};
  const atSeed = new Promise<void>((resolve) => (seeded = resolve));
  const goGate = new Promise<void>((resolve) => (go = resolve));
  let writeDone = false;
  const writer = m.db
    .$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const creator = await seedCreator(run);
        seeded();
        await goGate;
        const result = await write(tx, run, owner, creator);
        writeDone = true;
        throw new Rollback(JSON.stringify(result));
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    .catch((error: unknown) => error);
  await atSeed;

  const held = holding();
  const deactivation = m.accounts.setStaffAccountDeactivated(boss, owner, "deactivate", { transact: held.transact });
  await held.atGate;
  go();

  assert.equal(await waitsOnLock("FOR SHARE"), true, "the owner write should wait on the held deactivation");
  assert.equal(writeDone, false);

  held.release();
  await assert.rejects(deactivation, Rollback);
  const outcome = await writer;
  assert.ok(outcome instanceof Rollback, String(outcome));
  assert.equal(writeDone, true);
  assert.deepEqual(await marker(m.sql.runDb, owner), { deactivated: false, by: null });
  // What the write returned once the deactivation rolled back.
  return JSON.parse(outcome.message) as unknown;
}

test("db: intake create waits on a held deactivation of its owner", opts, async () => {
  await heldDeactivation((tx, _run, owner, creator) => m.intake.sqlStore(tx).create(newStudent(creator, owner)));
});

test("db: Set next action waits on a held deactivation of its owner", opts, async () => {
  await heldDeactivation(async (tx, run, owner, creator) => {
    const studentId = await m.intake.sqlStore(tx).create(newStudent(creator, null));
    assert.ok(studentId);
    const journeyId = await journeyOf(run, studentId);
    return m.detail.sqlDetailStore(tx).setNextAction(setNextAction(studentId, journeyId, owner, 0), creator);
  });
});

test("db: the consultation outcome waits on a held deactivation of its recorder", opts, async () => {
  await heldDeactivation(async (tx, run, owner, creator) => {
    const studentId = await m.intake.sqlStore(tx).create(newStudent(creator, null));
    assert.ok(studentId);
    return m.outcome.sqlOutcomeTx(run).setNextAction(await journeyOf(run, studentId), owner, null);
  });
});

/**
 * Writes the rows a consultation outcome holds on its recorder before it sets the owner: the booking
 * (completed_by, booked or walk-in) and the outcome row (recorded_by), each an FK key-share lock on X.
 */
async function recordOutcomeRows(run: RunSql, journeyId: string, recorder: number, path: "booked" | "walkIn") {
  const tx = m.outcome.sqlOutcomeTx(run);
  // A minute far in the past, so the open-slot index never meets a real booking.
  const startsAt = new Date(Date.UTC(2020, 0, 1) + Math.floor(Math.random() * 1e6) * 60_000).toISOString();
  let bookingId: string;
  if (path === "walkIn") {
    bookingId = await tx.insertWalkIn({ journeyId, mode: "office", startsAt, staffId: recorder });
  } else {
    const [row] = rowsOf(
      await run(m.Prisma.sql`
        INSERT INTO booking (journey_id, mode, starts_at) VALUES (${journeyId}, 'office', ${startsAt}::timestamptz)
        RETURNING id::text AS id`),
    );
    bookingId = String(row.id);
    await tx.setBooking(bookingId, { status: "completed", staffId: recorder });
  }
  await tx.insertOutcome({
    bookingId,
    journeyId,
    result: "completed",
    outcome: "not_now",
    routeId: null,
    notes: null,
    previousStartsAt: null,
    newStartsAt: null,
    recordedBy: recorder,
  });
}

for (const path of ["booked", "walkIn"] as const) {
  test(`db: an outcome (${path}) recorded by X, then X deactivated: the owner ends NULL`, opts, async () => {
    await rolledBack(async (ctx) => {
      const { run, deps, seed } = ctx;
      const actor = await seed("super_admin");
      const recorder = await seed("admin");
      const { journeyId } = await seedJourney(ctx, actor, null);
      await recordOutcomeRows(run, journeyId, recorder, path);
      assert.equal(await m.outcome.sqlOutcomeTx(run).setNextAction(journeyId, recorder, null), true);
      assert.deepEqual(await journey(run, journeyId), { ownerId: recorder, revision: 1 });
      assert.deepEqual(await m.accounts.setStaffAccountDeactivated(actor, recorder, "deactivate", deps), {
        journeysCleared: 1,
      });
      assert.deepEqual(await journey(run, journeyId), { ownerId: null, revision: 2 });
    });
  });

  // Two real transactions, both rolled back: the outcome holds key-share locks on X (completed_by,
  // recorded_by) when X's deactivation starts. The deactivation's FOR NO KEY UPDATE doesn't wait on
  // them; the outcome's FOR SHARE on X then waits on the deactivation, and both finish with no
  // deadlock. The NULL owner after both commit is the sequential case above.
  test(`db: an outcome (${path}) holding recorded_by = X, then X's deactivation: no deadlock`, opts, async () => {
    const { boss, admin: recorder } = await liveStaff();
    let holdingRows = () => {};
    let proceed = () => {};
    const atRows = new Promise<void>((resolve) => (holdingRows = resolve));
    const proceedGate = new Promise<void>((resolve) => (proceed = resolve));
    const outcome = m.db
      .$transaction(
        async (tx) => {
          const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
          const creator = await seedCreator(run);
          const studentId = await m.intake.sqlStore(tx).create(newStudent(creator, null));
          assert.ok(studentId);
          const journeyId = await journeyOf(run, studentId);
          await recordOutcomeRows(run, journeyId, recorder, path);
          holdingRows();
          await proceedGate;
          const updated = await m.outcome.sqlOutcomeTx(run).setNextAction(journeyId, recorder, null);
          throw new Rollback(JSON.stringify({ updated, ...(await journey(run, journeyId)) }));
        },
        { maxWait: 10_000, timeout: 20_000 },
      )
      .catch((error: unknown) => error);
    await atRows;

    const held = holding();
    const deactivation = m.accounts.setStaffAccountDeactivated(boss, recorder, "deactivate", {
      transact: held.transact,
    });
    await within(held.atGate, "the deactivation should not wait on the outcome's key-share locks");
    proceed();
    assert.equal(await waitsOnLock("FOR SHARE"), true, "the outcome's owner lock should wait on the deactivation");
    held.release();
    await assert.rejects(deactivation, Rollback);
    const result = await outcome;
    assert.ok(result instanceof Rollback, `the outcome should finish, not deadlock: ${String(result)}`);
    // The deactivation rolled back, so X was still active when the outcome's lock went through.
    assert.deepEqual(JSON.parse(result.message), { updated: true, ownerId: recorder, revision: 1 });
    assert.deepEqual(await marker(m.sql.runDb, recorder), { deactivated: false, by: null });
  });
}

// The deadlock ux hit live: the old FOR UPDATE blocked every FK insert that references a locked
// staff user (FOR KEY SHARE), so a transaction holding a journey and inserting such a row could
// cycle with a deactivation that holds the user and wants the journey. FOR NO KEY UPDATE lets
// those inserts through.
test("db: an FK insert referencing a staff user doesn't wait on a held deactivation of them", opts, async () => {
  const { boss, admin } = await liveStaff();
  const held = holding();
  const deactivation = m.accounts.setStaffAccountDeactivated(boss, admin, "deactivate", { transact: held.transact });
  await held.atGate;
  try {
    // A session row for each locked user, in its own transaction that gives up after 2 s on a lock.
    const insert = m.sql.dbTransact(async (run) => {
      await run(m.Prisma.sql`SELECT set_config('lock_timeout', '2s', true)`);
      for (const userId of [boss, admin]) await addSession(run, userId);
      throw new Rollback("inserted");
    });
    await assert.rejects(insert, { message: "inserted" });
  } finally {
    held.release();
  }
  await assert.rejects(deactivation, Rollback);
});

/** The first active super admin and the first active admin on Neon (live rows; tests only lock them). */
async function liveStaff() {
  const staff = rowsOf(
    await m.sql.runDb(m.Prisma.sql`
      SELECT id, role::text AS role FROM users
      WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY role DESC, id`),
  );
  const boss = staff.find((row) => row.role === "super_admin");
  const admin = staff.find((row) => row.role === "admin");
  assert.ok(boss && admin, "needs an active super admin and an active admin");
  return { boss: Number(boss.id), admin: Number(admin.id) };
}

/** A staff user only this transaction sees, so seeding takes no lock on live staff rows. */
async function seedCreator(run: RunSql) {
  const [creator] = rowsOf(
    await run(m.Prisma.sql`
      INSERT INTO users (name, email, role, "emailVerified")
      VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, 'admin', false) RETURNING id`),
  );
  return Number(creator.id);
}

/** Whether some backend waits on a row lock in a statement containing `text`, within ~4 s. */
async function waitsOnLock(text: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const rows = rowsOf(
      await m.sql.runDb(m.Prisma.sql`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND query LIKE ${`%${text}%`}`),
    );
    if (Number(rows[0].n) > 0) return true;
  }
  return false;
}

/** Resolves when `promise` does within 4 s, else fails with `message`. */
async function within(promise: Promise<unknown>, message: string) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), 4_000)));
  try {
    await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Owner history (15.3). Every case rolls back: student_owner_changes is append-only, so a committed
// row would be permanent. Races that need a committed winner are checked sequentially (READ
// COMMITTED re-checks the updated row, which is what the sequential case shows); the held case
// proves the change waits on a deactivation's lock instead of reading the old row.

type OwnerRow = { from: number | null; to: number | null; reason: string; by: number };

async function ownerHistory(run: RunSql, journeyId: string): Promise<OwnerRow[]> {
  return rowsOf(
    await run(m.Prisma.sql`
      SELECT from_owner_id AS "from", to_owner_id AS "to", reason::text AS reason, changed_by AS by
      FROM student_owner_changes WHERE journey_id = ${journeyId} ORDER BY changed_at, id`),
  ).map((row) => ({
    from: row.from === null ? null : Number(row.from),
    to: row.to === null ? null : Number(row.to),
    reason: String(row.reason),
    by: Number(row.by),
  }));
}

async function nextFields(run: RunSql, journeyId: string) {
  const [row] = rowsOf(
    await run(m.Prisma.sql`
      SELECT next_actor::text AS turn, custom_action AS action, to_char(next_check, 'YYYY-MM-DD') AS "check"
      FROM student_journeys WHERE id = ${journeyId}`),
  );
  return row;
}

/** The changeOwner action's logic on the rolled-back transaction, as `staffId`. */
function changeOwnerAs(tx: Tx, staffId: number, logged: string[] = []) {
  const store = m.detail.sqlDetailStore(tx);
  return m.changeOwner.changeOwnerWith({
    getStaff: async () => ({ userId: staffId }),
    changeOwner: store.changeOwner,
    journeyOwner: store.journeyOwner,
    log: (line) => void logged.push(line),
  });
}

test("db 15.3: Change owner returns each outcome in order; only a real change writes, one row each", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed, deps } = ctx;
    const boss = await seed("super_admin");
    const [a, b, c, gone] = [await seed("admin"), await seed("admin"), await seed("admin"), await seed("admin")];
    const student = await seed("student");
    await m.accounts.setStaffAccountDeactivated(boss, gone, "deactivate", deps);
    const { studentId, journeyId } = await seedJourney(ctx, boss, a);
    const other = await seedJourney(ctx, boss, a);
    const before = await nextFields(run, journeyId);
    const logged: string[] = [];
    const change = changeOwnerAs(tx, c, logged);
    const call = (ownerId: number | null, expectedRevision: number, id = journeyId, sid = studentId) =>
      change({ studentId: sid, journeyId: id, expectedRevision, ownerId });

    assert.deepEqual(await call(b, 0), { ok: true });
    assert.deepEqual(await journey(run, journeyId), { ownerId: b, revision: 1 });
    // Double tap, or a second staff member making the same change at the old revision: ok, no write.
    assert.deepEqual(await call(b, 0), { ok: true });
    assert.deepEqual(await call(b, 1), { ok: true });
    // The parallel A→C lost: the revision moved.
    assert.deepEqual(await call(c, 0), { ok: false, code: "STALE" });
    // Another student's journey, and a closed journey: NOT_FOUND.
    assert.deepEqual(await call(c, 1, other.journeyId), { ok: false, code: "NOT_FOUND" });
    // A deactivated person or a student isn't staff.
    assert.deepEqual(await call(gone, 1), { ok: false, code: "OWNER_UNAVAILABLE" });
    assert.deepEqual(await call(student, 1), { ok: false, code: "OWNER_UNAVAILABLE" });
    assert.deepEqual(await journey(run, journeyId), { ownerId: b, revision: 1 });

    assert.deepEqual(await call(null, 1), { ok: true });
    assert.deepEqual(await call(null, 1), { ok: true });
    assert.deepEqual(await journey(run, journeyId), { ownerId: null, revision: 2 });
    await run(m.Prisma.sql`UPDATE student_journeys SET status = 'closed' WHERE id = ${journeyId}`);
    assert.deepEqual(await call(a, 2), { ok: false, code: "NOT_FOUND" });

    assert.deepEqual(await ownerHistory(run, journeyId), [
      { from: null, to: a, reason: "intake", by: boss },
      { from: a, to: b, reason: "change_owner", by: c },
      { from: b, to: null, reason: "change_owner", by: c },
    ]);
    assert.deepEqual(await nextFields(run, journeyId), before, "turn, action and check date stay");
    assert.deepEqual(logged, [
      `student.owner_change student=${studentId} journey=${journeyId} by=${c} from=${a} to=${b}`,
      `student.owner_change student=${studentId} journey=${journeyId} by=${c} from=${b} to=none`,
    ]);
  });
});

test("db 15.3: an unowned No one journey keeps its turn when it gets an owner", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed } = ctx;
    const boss = await seed("super_admin");
    const { studentId, journeyId } = await seedJourney(ctx, boss, null);
    assert.deepEqual(await changeOwnerAs(tx, boss)({ studentId, journeyId, expectedRevision: 0, ownerId: boss }), { ok: true });
    assert.equal((await nextFields(run, journeyId)).turn, "noOne");
    assert.deepEqual(await ownerHistory(run, journeyId), [{ from: null, to: boss, reason: "change_owner", by: boss }]);
  });
});

test("db 15.3: Change owner waits on a held deactivation of the new owner", opts, async () => {
  const result = await heldDeactivation(async (tx, run, owner, creator) => {
    const studentId = await m.intake.sqlStore(tx).create(newStudent(creator, null));
    assert.ok(studentId);
    const journeyId = await journeyOf(run, studentId);
    return changeOwnerAs(tx, creator)({ studentId, journeyId, expectedRevision: 0, ownerId: owner });
  });
  // The deactivation rolled back, so the owner was still active when the lock went through.
  assert.deepEqual(result, { ok: true });
});

test("db 15.3: after the new owner's deactivation commits, Change owner refuses and writes nothing", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed, deps } = ctx;
    const boss = await seed("super_admin");
    const target = await seed("admin");
    const { studentId, journeyId } = await seedJourney(ctx, boss, null);
    await m.accounts.setStaffAccountDeactivated(boss, target, "deactivate", deps);
    assert.deepEqual(await changeOwnerAs(tx, boss)({ studentId, journeyId, expectedRevision: 0, ownerId: target }), {
      ok: false,
      code: "OWNER_UNAVAILABLE",
    });
    assert.deepEqual(await ownerHistory(run, journeyId), []);
  });
});

test("db 15.3: Set next action keeping the owner writes no row; changing it writes one with the true from", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed } = ctx;
    const boss = await seed("super_admin");
    const [a, b] = [await seed("admin"), await seed("admin")];
    const { studentId, journeyId } = await seedJourney(ctx, boss, a);
    const actions = m.detail.createDetailActions({ getStaff: async () => ({ userId: b }), store: m.detail.sqlDetailStore(tx), log: () => {} });
    assert.deepEqual(await actions.setNextAction(setNextAction(studentId, journeyId, a, 0)), { ok: true });
    assert.equal((await ownerHistory(run, journeyId)).length, 1, "only the intake row");
    assert.deepEqual(await actions.setNextAction(setNextAction(studentId, journeyId, b, 1)), { ok: true });
    assert.deepEqual(await actions.setNextAction({ ...setNextAction(studentId, journeyId, null, 2), turn: "student" }), { ok: true });
    assert.deepEqual((await ownerHistory(run, journeyId)).slice(1), [
      { from: a, to: b, reason: "next_action", by: b },
      { from: b, to: null, reason: "next_action", by: b },
    ]);
  });
});

test("db 15.3: a Set next action card left open across a Change owner gets STALE", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed } = ctx;
    const boss = await seed("super_admin");
    const a = await seed("admin");
    const { studentId, journeyId } = await seedJourney(ctx, boss, a);
    assert.deepEqual(await changeOwnerAs(tx, boss)({ studentId, journeyId, expectedRevision: 0, ownerId: boss }), { ok: true });
    const actions = m.detail.createDetailActions({ getStaff: async () => ({ userId: a }), store: m.detail.sqlDetailStore(tx), log: () => {} });
    assert.deepEqual(await actions.setNextAction(setNextAction(studentId, journeyId, a, 0)), { ok: false, code: "STALE" });
    assert.deepEqual(await journey(run, journeyId), { ownerId: boss, revision: 1 });
  });
});

test("db 15.3: intake writes an intake row only when an owner was picked", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, seed } = ctx;
    const boss = await seed("super_admin");
    const a = await seed("admin");
    const owned = await seedJourney(ctx, boss, a);
    const unowned = await seedJourney(ctx, boss, null);
    assert.deepEqual(await ownerHistory(run, owned.journeyId), [{ from: null, to: a, reason: "intake", by: boss }]);
    assert.deepEqual(await ownerHistory(run, unowned.journeyId), []);
  });
});

test("db 15.3: a consultation outcome writes a row only when it fills an empty owner with the recorder", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, seed } = ctx;
    const boss = await seed("super_admin");
    const [a, recorder] = [await seed("admin"), await seed("admin")];
    const owned = await seedJourney(ctx, boss, a);
    const unowned = await seedJourney(ctx, boss, null);
    for (const { journeyId } of [owned, unowned]) {
      assert.equal(await m.outcome.sqlOutcomeTx(run).setNextAction(journeyId, recorder, null), true);
    }
    assert.deepEqual(await ownerHistory(run, owned.journeyId), [{ from: null, to: a, reason: "intake", by: boss }]);
    assert.deepEqual(await ownerHistory(run, unowned.journeyId), [
      { from: null, to: recorder, reason: "consultation", by: recorder },
    ]);
  });
});

test("db 15.3: deactivating someone with N journeys (closed ones too) writes N rows; reactivate writes none", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, seed, deps } = ctx;
    const boss = await seed("super_admin");
    const target = await seed("admin");
    const journeys = [await seedJourney(ctx, boss, target), await seedJourney(ctx, boss, target), await seedJourney(ctx, boss, target)];
    await run(m.Prisma.sql`UPDATE student_journeys SET status = 'closed' WHERE id = ${journeys[2].journeyId}`);
    assert.deepEqual(await m.accounts.setStaffAccountDeactivated(boss, target, "deactivate", deps), { journeysCleared: 3 });
    for (const { journeyId } of journeys) {
      assert.deepEqual((await ownerHistory(run, journeyId)).slice(1), [{ from: target, to: null, reason: "deactivation", by: boss }]);
    }
    assert.deepEqual(await m.accounts.setStaffAccountDeactivated(boss, target, "reactivate", deps), { journeysCleared: 0 });
    for (const { journeyId } of journeys) assert.equal((await ownerHistory(run, journeyId)).length, 2);
  });
});

test("db 15.3: a failed history insert rolls the whole deactivation back", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, seed } = ctx;
    const boss = await seed("super_admin");
    const target = await seed("admin");
    await addSession(run, target);
    const { journeyId } = await seedJourney(ctx, boss, target);
    const failing = { transact: nested(run, { failOn: "student_owner_changes" }) };
    await assert.rejects(m.accounts.setStaffAccountDeactivated(boss, target, "deactivate", failing), {
      message: "student_owner_changes insert failed",
    });
    assert.deepEqual(await marker(run, target), { deactivated: false, by: null });
    assert.equal(await sessionCount(run, target), 1);
    assert.deepEqual(await journey(run, journeyId), { ownerId: target, revision: 0 });
    assert.equal((await ownerHistory(run, journeyId)).length, 1);
  });
});

test("db 15.3: Activity shows owner rows with from, to, by and reason, deactivated names kept, owner row above its cause", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed, deps } = ctx;
    const boss = await seed("super_admin");
    const a = await seed("admin");
    await run(m.Prisma.sql`UPDATE users SET name = 'DB Boss' WHERE id = ${boss}`);
    await run(m.Prisma.sql`UPDATE users SET name = 'DB Owner A' WHERE id = ${a}`);
    const { studentId, journeyId } = await seedJourney(ctx, boss, a);
    assert.deepEqual(await changeOwnerAs(tx, boss)({ studentId, journeyId, expectedRevision: 0, ownerId: boss }), { ok: true });
    assert.deepEqual(await changeOwnerAs(tx, boss)({ studentId, journeyId, expectedRevision: 1, ownerId: a }), { ok: true });
    await m.accounts.setStaffAccountDeactivated(boss, a, "deactivate", deps);
    const response = await m.detail.studentDetailResponse(String(studentId), {
      getStaff: async () => ({ userId: boss }),
      store: m.detail.sqlDetailStore(tx),
    });
    const { activity } = (await response.json()) as { activity: Record<string, unknown>[] };
    const pick = ({ kind, byName, fromName, toName, reason }: Record<string, unknown>) => ({ kind, byName, fromName, toName, reason });
    // Newest first; the intake's owner row sits right above the "added" entry it came with.
    assert.deepEqual(activity.map(pick), [
      { kind: "owner_changed", byName: "DB Boss", fromName: "DB Owner A", toName: null, reason: "deactivation" },
      { kind: "owner_changed", byName: "DB Boss", fromName: "DB Boss", toName: "DB Owner A", reason: "change_owner" },
      { kind: "owner_changed", byName: "DB Boss", fromName: "DB Owner A", toName: "DB Boss", reason: "change_owner" },
      { kind: "owner_changed", byName: "DB Boss", fromName: null, toName: "DB Owner A", reason: "intake" },
      { kind: "added", byName: "DB Boss", fromName: null, toName: null, reason: null },
    ]);
  });
});

test("db 15.3: owner=me uses the viewer's id (super admins too), owner=none only active unowned journeys; totals match", opts, async () => {
  await rolledBack(async (ctx) => {
    const { run, tx, seed } = ctx;
    const boss = await seed("super_admin");
    const a = await seed("admin");
    const tag = `owner-${randomUUID()}`;
    const named = async (ownerId: number | null, suffix: string) => {
      const studentId = await m.intake.sqlStore(tx).create({ ...newStudent(boss, ownerId), name: `${tag} ${suffix}` });
      assert.ok(studentId);
      return studentId;
    };
    const mineA = await named(a, "a1");
    const mineBoss = await named(boss, "boss");
    const unowned = await named(null, "none");
    const closed = await named(null, "closed");
    await run(m.Prisma.sql`UPDATE student_journeys SET status = 'closed' WHERE student_id = ${closed}`);
    const reader = m.students.sqlStudentReader(tx);
    const ids = async (viewer: number, params: string) => {
      const response = await m.students.studentsListResponse(new URLSearchParams(`pageSize=100&q=${tag}&${params}`), {
        getStaff: async () => ({ userId: viewer }),
        reader,
      });
      const body = (await response.json()) as { rows: { id: number }[]; total: number };
      assert.equal(body.total, body.rows.length, params);
      return body.rows.map((row) => row.id).toSorted((x, y) => x - y);
    };
    const sorted = (...list: number[]) => list.toSorted((x, y) => x - y);
    assert.deepEqual(await ids(a, "owner=me"), [mineA]);
    assert.deepEqual(await ids(boss, "owner=me"), [mineBoss]);
    assert.deepEqual(await ids(a, "owner=none"), [unowned]);
    assert.deepEqual(await ids(a, ""), sorted(mineA, mineBoss, unowned, closed));
    // Combines with the other filters.
    assert.deepEqual(await ids(a, "owner=me&turn=meetta"), [mineA]);
    assert.deepEqual(await ids(a, "owner=me&turn=student"), []);
    assert.deepEqual(await ids(a, "owner=none&turn=noOne&attention=1"), [unowned]);
    assert.deepEqual(await ids(a, "owner=me&changes=1"), []);
    assert.deepEqual(await ids(a, "owner=none&review=waiting"), []);
  });
});
