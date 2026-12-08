import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser } from "./auth-test-utils";
import type { Transact } from "./sql";

// The SQL writes and their audit rows are checked on Neon in staff-accounts.db.test.ts.
type StaffAccounts = typeof import("./staff-accounts");
let t: Awaited<ReturnType<typeof createTestAuth>>;
let accounts: StaffAccounts;
let transactions: number;
const transact: Transact = (fn) => {
  transactions++;
  return fn(async () => []);
};
const deps = {
  transact,
  hash: async (password: string) => `hashed:${password.length}`,
};

beforeEach(async () => {
  t = await createTestAuth();
  accounts = await import("./staff-accounts");
  transactions = 0;
});

const newAdmin = { name: "Aye Chan", email: "aye.chan@meetta.test", password: "first-password", role: "admin" } as const;

test("createStaffAccount rejects short passwords and unknown roles before opening a transaction", async () => {
  await assert.rejects(accounts.createStaffAccount({ ...newAdmin, password: "short" }, { source: "cli" }, deps));
  await assert.rejects(accounts.createStaffAccount({ ...newAdmin, role: "student" as "admin" }, { source: "cli" }, deps));
  assert.equal(transactions, 0);
});

test("resetStaffPassword rejects a password breaking the shared rules before opening a transaction", async () => {
  await assert.rejects(accounts.resetStaffPassword(7, "short", { source: "cli" }, {}, deps));
  await assert.rejects(accounts.resetStaffPassword(7, "new-pass\u0004word", { source: "cli" }, {}, deps));
  assert.equal(transactions, 0);
});

test("findUserByEmail reports the owner of an email and whether they are staff", async () => {
  const admin = await insertUser(t.auth, { email: "aye.chan@meetta.test", role: "admin", password: "first-password" });
  const student = await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "student-pass" });
  assert.deepEqual(await accounts.findUserByEmail(" AYE.CHAN@meetta.test", t.auth), {
    id: Number(admin.id),
    staffRole: "admin",
    deactivated: false,
  });
  assert.deepEqual(await accounts.findUserByEmail("student@meetta.test", t.auth), {
    id: Number(student.id),
    staffRole: null,
    deactivated: false,
  });
  assert.equal(await accounts.findUserByEmail("nobody@meetta.test", t.auth), null);
  await insertUser(t.auth, { email: "gone@meetta.test", role: "admin", password: "gone-password", deactivatedAt: new Date() });
  assert.equal((await accounts.findUserByEmail("gone@meetta.test", t.auth))?.deactivated, true);
});

// A deadlock victim is rolled back whole, so the write reruns once; anything else is not retried.
test("deactivate, role change and reset rerun their transaction once after a deadlock (40P01) only", async () => {
  const deadlock = () =>
    Object.assign(new Error("Raw query failed"), {
      code: "P2010",
      meta: { driverAdapterError: { cause: { originalCode: "40P01" } } },
    });
  // Actor 1 is an active super admin; target 2 an active admin.
  const run = async () => [
    { id: 1, role: "super_admin", deactivated: false },
    { id: 2, role: "admin", deactivated: false },
  ];
  const failing = (errors: Error[]) => {
    let calls = 0;
    const transact: Transact = (fn) => {
      calls++;
      const error = errors.shift();
      return error ? Promise.reject(error) : fn(run);
    };
    return { deps: { transact, hash: deps.hash }, calls: () => calls };
  };

  let t1 = failing([deadlock()]);
  assert.equal(await accounts.setStaffAccountDeactivated(1, 2, "reactivate", t1.deps), null);
  assert.equal(t1.calls(), 2);
  t1 = failing([deadlock()]);
  assert.equal(await accounts.changeStaffAccountRole(1, 2, "admin", t1.deps), null);
  assert.equal(t1.calls(), 2);
  t1 = failing([deadlock()]);
  await accounts.resetStaffPassword(2, "new-password", { source: "cli" }, {}, t1.deps);
  assert.equal(t1.calls(), 2);

  t1 = failing([deadlock(), deadlock()]);
  await assert.rejects(accounts.setStaffAccountDeactivated(1, 2, "deactivate", t1.deps), { code: "P2010" });
  assert.equal(t1.calls(), 2);
  const timeout = Object.assign(new Error("lock timeout"), { code: "55P03" });
  t1 = failing([timeout]);
  await assert.rejects(accounts.setStaffAccountDeactivated(1, 2, "deactivate", t1.deps), timeout);
  assert.equal(t1.calls(), 1);
});

// 16.1 backstops: a deactivated student is never treated as deactivated staff.
test("16.1: createStaffAccount with a deactivated student's email is emailUnavailable, not staffDeactivated", async () => {
  const studentRow: Transact = (fn) => fn(async () => [{ id: 9, role: "student", deactivated: true }]);
  await assert.rejects(
    accounts.createStaffAccount(newAdmin, { source: "cli" }, { transact: studentRow, hash: deps.hash }),
    { code: "emailUnavailable" },
  );
  const staffRow: Transact = (fn) => fn(async () => [{ id: 9, role: "admin", deactivated: true }]);
  await assert.rejects(
    accounts.createStaffAccount(newAdmin, { source: "cli" }, { transact: staffRow, hash: deps.hash }),
    { code: "staffDeactivated" },
  );
});

test("16.1: the reactivate UPDATE only matches a staff row", async () => {
  const seen: string[] = [];
  const transact: Transact = (fn) =>
    fn(async (query) => {
      seen.push(query.sql.replace(/\s+/g, " "));
      if (query.sql.includes("FOR NO KEY UPDATE"))
        return [
          { id: 1, role: "super_admin", deactivated: false },
          { id: 2, role: "admin", deactivated: true },
        ];
      return query.sql.includes("UPDATE users") ? [{ id: 2 }] : [];
    });
  await accounts.setStaffAccountDeactivated(1, 2, "reactivate", { transact });
  const update = seen.find((s) => s.includes("UPDATE users"));
  assert.match(update ?? "", /WHERE id = \? AND role IN \('admin', 'super_admin'\) AND "deactivatedAt" IS NOT NULL/);
});
