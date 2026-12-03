import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";

type Guards = ReturnType<typeof import("./staff").createStaffGuards>;
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let guards: Guards;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  const { createStaffGuards } = await import("./staff");
  guards = createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders }));
});

// next/navigation redirect() throws an error whose digest names the target.
async function redirectTarget(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const digest = error instanceof Error ? Reflect.get(error, "digest") : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw error;
  }
  return null;
}

async function signInAs(role: string) {
  const user = await insertUser(t.auth, { email: `${role}@meetta.test`, role, password: "correct-horse" });
  requestHeaders = await signIn(t.auth, `${role}@meetta.test`, "correct-horse");
  return user;
}

test("requireStaff returns the session staff member", async () => {
  const user = await signInAs("admin");
  assert.deepEqual(await guards.requireStaff(), {
    userId: Number(user.id),
    name: "Test User",
    email: "admin@meetta.test",
    role: "admin",
  });
});

test("requireStaff and requireSuperAdmin send a request without a session to /login", async () => {
  assert.equal(await redirectTarget(guards.requireStaff), "/login");
  assert.equal(await redirectTarget(guards.requireSuperAdmin), "/login");
});

test("a revoked session is refused on the next call", async () => {
  await signInAs("super_admin");
  t.store.session.length = 0;
  assert.equal(await redirectTarget(guards.requireStaff), "/login");
  assert.equal(await redirectTarget(guards.requireSuperAdmin), "/login");
});

test("the role is re-read on every call: a staff member turned student is refused", async () => {
  const user = await signInAs("super_admin");
  assert.equal((await guards.requireSuperAdmin()).role, "super_admin");
  const row = t.store.user.find((candidate) => candidate.id === user.id);
  assert.ok(row);
  row.role = "student";
  assert.equal(await redirectTarget(guards.requireStaff), "/login");
  assert.equal(await redirectTarget(guards.requireSuperAdmin), "/login");
});

test("requireSuperAdmin refuses an admin", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(guards.requireSuperAdmin), "/");
});

test("getStaff returns null instead of redirecting", async () => {
  assert.equal(await guards.getStaff(), null);
});

test("a deactivated staff member who still holds a session is refused by every guard", async () => {
  const user = await signInAs("admin");
  const row = t.store.user.find((candidate) => candidate.id === user.id);
  assert.ok(row);
  row.deactivatedAt = new Date();
  assert.equal(await guards.getStaff(), null);
  assert.equal(await redirectTarget(() => guards.requireStaff()), "/login");
  assert.equal(await redirectTarget(() => guards.requireSuperAdmin()), "/login");
});
