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
  });
  assert.deepEqual(await accounts.findUserByEmail("student@meetta.test", t.auth), {
    id: Number(student.id),
    staffRole: null,
  });
  assert.equal(await accounts.findUserByEmail("nobody@meetta.test", t.auth), null);
});
