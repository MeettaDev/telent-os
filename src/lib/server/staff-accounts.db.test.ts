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
  accounts: typeof import("./staff-accounts");
  auth: typeof import("./auth").auth;
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    accounts: await import("./staff-accounts"),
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

/** A savepoint standing in for the write's own transaction; `failAudit` makes its audit insert throw. */
function nested(outer: RunSql, { failAudit = false } = {}): Transact {
  const sql = m.Prisma.sql;
  const run: RunSql = (query) => {
    if (failAudit && query.sql.includes("staff_audit_events")) throw new Error("audit insert failed");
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
    m.sql.dbTransact(async (run) => {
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
        deps: { transact: nested(run), hash },
        failingDeps: { transact: nested(run, { failAudit: true }), hash },
        seed,
        audit,
        roleOf,
      });
      throw new Rollback();
    }),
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

  // A real transaction that does the change, then holds its locks until released, then rolls back.
  const holding = () => {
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
  };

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
        WHERE wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%' AND query LIKE '%super_admin%'`),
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
