import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";

type StaffAccounts = typeof import("./staff-accounts");
let t: Awaited<ReturnType<typeof createTestAuth>>;
let accounts: StaffAccounts;

beforeEach(async () => {
  t = await createTestAuth();
  accounts = await import("./staff-accounts");
});

const newAdmin = { name: "Aye Chan", email: "Aye.Chan@Meetta.test ", password: "first-password", role: "admin" } as const;

async function signInStatus(email: string, password: string) {
  const response = await t.auth.api.signInEmail({ body: { email, password }, asResponse: true });
  return response.status;
}

test("createStaffAccount creates a staff user who can sign in with that password", async () => {
  const { id } = await accounts.createStaffAccount(newAdmin, t.auth);
  const user = t.store.user.find((row) => row.id === String(id));
  assert.equal(user?.email, "aye.chan@meetta.test");
  assert.equal(user?.role, "admin");
  const credential = t.store.account.find((row) => row.userId === String(id));
  assert.equal(credential?.providerId, "credential");
  assert.equal(credential?.accountId, String(id));
  assert.notEqual(credential?.password, newAdmin.password);
  assert.equal(await signInStatus("aye.chan@meetta.test", "first-password"), 200);
});

test("createStaffAccount refuses an existing staff email", async () => {
  await accounts.createStaffAccount(newAdmin, t.auth);
  await assert.rejects(
    accounts.createStaffAccount({ ...newAdmin, role: "super_admin" }, t.auth),
    { message: "This email already belongs to a staff member." },
  );
  assert.equal(t.store.user.length, 1);
});

test("createStaffAccount maps a concurrent unique-email violation to the staff message", async () => {
  const unique = Object.assign(new Error("Unique constraint failed on the fields: (`email`)"), { code: "P2002" });
  t = await createTestAuth({ userCreateError: unique });
  await assert.rejects(accounts.createStaffAccount(newAdmin, t.auth), {
    message: "This email already belongs to a staff member.",
  });
});

test("createStaffAccount refuses a student email and leaves the student untouched", async () => {
  await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "student-pass" });
  const before = structuredClone(t.store);
  await assert.rejects(
    accounts.createStaffAccount({ ...newAdmin, email: "student@meetta.test" }, t.auth),
    { message: "This email can't be used for a staff account." },
  );
  assert.deepEqual(t.store, before);
});

test("createStaffAccount rejects short passwords and unknown roles", async () => {
  await assert.rejects(accounts.createStaffAccount({ ...newAdmin, password: "short" }, t.auth));
  await assert.rejects(accounts.createStaffAccount({ ...newAdmin, role: "student" as "admin" }, t.auth));
  assert.equal(t.store.user.length, 0);
});

test("resetStaffPassword replaces the hash and ends every session of that user", async () => {
  const { id } = await accounts.createStaffAccount(newAdmin, t.auth);
  await signIn(t.auth, "aye.chan@meetta.test", "first-password");
  await signIn(t.auth, "aye.chan@meetta.test", "first-password");
  const other = await accounts.createStaffAccount({ ...newAdmin, email: "other@meetta.test" }, t.auth);
  await signIn(t.auth, "other@meetta.test", "first-password");

  await accounts.resetStaffPassword(id, "second-password", t.auth);

  assert.deepEqual(t.store.session.map((row) => row.userId), [String(other.id)]);
  assert.equal(await signInStatus("aye.chan@meetta.test", "first-password"), 401);
  assert.equal(await signInStatus("aye.chan@meetta.test", "second-password"), 200);
});

test("resetStaffPassword refuses a short password and a non-staff user", async () => {
  const { id } = await accounts.createStaffAccount(newAdmin, t.auth);
  await assert.rejects(accounts.resetStaffPassword(id, "short", t.auth));
  const student = await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "student-pass" });
  await assert.rejects(accounts.resetStaffPassword(Number(student.id), "second-password", t.auth), {
    message: "Staff account not found.",
  });
});

test("findUserByEmail reports the owner of an email and whether they are staff", async () => {
  const { id } = await accounts.createStaffAccount(newAdmin, t.auth);
  const student = await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "student-pass" });
  assert.deepEqual(await accounts.findUserByEmail(" AYE.CHAN@meetta.test", t.auth), { id, staffRole: "admin" });
  assert.deepEqual(await accounts.findUserByEmail("student@meetta.test", t.auth), {
    id: Number(student.id),
    staffRole: null,
  });
  assert.equal(await accounts.findUserByEmail("nobody@meetta.test", t.auth), null);
});

test("resetStaffPassword with allowSuperAdmin: false refuses a super admin and changes nothing", async () => {
  const { id } = await accounts.createStaffAccount({ ...newAdmin, role: "super_admin" }, t.auth);
  await signIn(t.auth, "aye.chan@meetta.test", "first-password");
  const before = structuredClone(t.store);
  await assert.rejects(accounts.resetStaffPassword(id, "second-password", t.auth, { allowSuperAdmin: false }), {
    code: "protected",
  });
  assert.deepEqual(t.store, before);
  // The CLI default still resets super admins (recovery path).
  await accounts.resetStaffPassword(id, "second-password", t.auth);
  assert.equal(await signInStatus("aye.chan@meetta.test", "second-password"), 200);
});
