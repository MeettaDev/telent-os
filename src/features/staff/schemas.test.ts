import assert from "node:assert/strict";
import test from "node:test";
import { createStaffSchema } from "./schemas";

const valid = { name: "  Aye Chan ", email: " Aye.Chan@Meetta.TEST ", password: "first-password", role: "admin" };

function issueCodes(input: Record<string, unknown>) {
  const result = createStaffSchema.safeParse(input);
  assert.equal(result.success, false);
  return result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
}

// Messages are copy keys: the client form maps each to en/my text.
test("trims the name and normalizes the email", () => {
  assert.deepEqual(createStaffSchema.parse(valid), {
    name: "Aye Chan",
    email: "aye.chan@meetta.test",
    password: "first-password",
    role: "admin",
  });
  assert.equal(createStaffSchema.parse({ ...valid, role: "super_admin" }).role, "super_admin");
});

test("name is 1 to 100 characters after trimming", () => {
  assert.deepEqual(issueCodes({ ...valid, name: "   " }), [{ path: "name", message: "required" }]);
  assert.deepEqual(issueCodes({ ...valid, name: "x".repeat(101) }), [{ path: "name", message: "nameLength" }]);
  assert.equal(createStaffSchema.parse({ ...valid, name: "x".repeat(100) }).name.length, 100);
});

test("email must be a valid address", () => {
  assert.deepEqual(issueCodes({ ...valid, email: "not-an-email" }), [
    { path: "email", message: "invalidEmail" },
  ]);
});

test("password is 8 to 128 characters without control characters", () => {
  assert.deepEqual(issueCodes({ ...valid, password: "short" }), [{ path: "password", message: "passwordLength" }]);
  assert.deepEqual(issueCodes({ ...valid, password: "x".repeat(129) }), [
    { path: "password", message: "passwordLength" },
  ]);
  assert.deepEqual(issueCodes({ ...valid, password: "first-pass\u0004word" }), [
    { path: "password", message: "invalidCharacters" },
  ]);
  assert.equal(createStaffSchema.parse({ ...valid, password: "x".repeat(128) }).password.length, 128);
});

test("role must be a staff role", () => {
  assert.deepEqual(issueCodes({ ...valid, role: "student" }).map((issue) => issue.path), ["role"]);
});

test("reset password input: a positive integer user ID and a valid password", async () => {
  const { resetStaffPasswordSchema } = await import("./schemas");
  assert.deepEqual(resetStaffPasswordSchema.parse({ userId: 7, password: "new-password" }), {
    userId: 7,
    password: "new-password",
  });
  for (const userId of [0, -1, 1.5, "7", null, 2_147_483_648]) {
    assert.equal(resetStaffPasswordSchema.safeParse({ userId, password: "new-password" }).success, false, String(userId));
  }
  const issues = (password: string) =>
    resetStaffPasswordSchema.safeParse({ userId: 7, password }).error?.issues.map((issue) => issue.message);
  assert.deepEqual(issues("short"), ["passwordLength"]);
  assert.deepEqual(issues("new-pass\u0004word"), ["invalidCharacters"]);
});

test("change role input: a positive int4 user ID and a staff role", async () => {
  const { changeStaffRoleSchema } = await import("./schemas");
  assert.deepEqual(changeStaffRoleSchema.parse({ userId: 7, role: "super_admin" }), { userId: 7, role: "super_admin" });
  assert.equal(changeStaffRoleSchema.parse({ userId: 2_147_483_647, role: "admin" }).userId, 2_147_483_647);
  for (const userId of [0, -1, 1.5, "7", null, 2_147_483_648]) {
    assert.equal(changeStaffRoleSchema.safeParse({ userId, role: "admin" }).success, false, String(userId));
  }
  for (const role of ["student", "counselor", "", null]) {
    assert.equal(changeStaffRoleSchema.safeParse({ userId: 7, role }).success, false, String(role));
  }
});
