import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser } from "./auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
beforeEach(async () => {
  t = await createTestAuth();
});

async function signInStatus(email: string, password: string) {
  const response = await t.auth.api.signInEmail({ body: { email, password }, asResponse: true });
  return { status: response.status, body: await response.json() };
}

test("staff sign in and get an admin-prefixed session cookie", async () => {
  await insertUser(t.auth, { email: "boss@meetta.test", role: "super_admin", password: "correct-horse" });
  const response = await t.auth.api.signInEmail({
    body: { email: "boss@meetta.test", password: "correct-horse" },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie") ?? "", /meetta-admin\.session_token=/);
  assert.equal(t.store.session.length, 1);
});

test("a student with valid credentials is refused like a wrong password, and no session is created", async () => {
  await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "correct-horse" });
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });

  const student = await signInStatus("student@meetta.test", "correct-horse");
  const wrongPassword = await signInStatus("admin@meetta.test", "wrong-password");
  const unknown = await signInStatus("nobody@meetta.test", "correct-horse");

  assert.equal(student.status, 401);
  assert.deepEqual(student, wrongPassword);
  assert.deepEqual(unknown, wrongPassword);
  assert.equal(t.store.session.length, 0);
});

test("public sign-up is disabled", async () => {
  const response = await t.auth.api.signUpEmail({
    body: { name: "Intruder", email: "new@meetta.test", password: "correct-horse" },
    asResponse: true,
  });
  assert.notEqual(response.status, 200);
  assert.equal(t.store.user.length, 0);
});
