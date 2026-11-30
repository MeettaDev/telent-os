import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import type { ResetStaffPasswordInput } from "./schemas";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let revalidated: string[];
let logged: string[];
let reset: (input: ResetStaffPasswordInput) => Promise<unknown>;
let target: { id: string };
let targetTab: Headers;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  revalidated = [];
  logged = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { resetStaffPassword } = await import("@/lib/server/staff-accounts");
  const { resetStaffPasswordWith } = await import("./reset-staff-password");
  reset = resetStaffPasswordWith({
    requireSuperAdmin: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireSuperAdmin,
    resetStaffPassword: (userId, password) => resetStaffPassword(userId, password, t.auth, { allowSuperAdmin: false }),
    revalidatePath: (path) => void revalidated.push(path),
    log: (line) => void logged.push(line),
  });
  target = await insertUser(t.auth, { email: "target@meetta.test", role: "admin", password: "old-password" });
  targetTab = await signIn(t.auth, "target@meetta.test", "old-password");
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, { email: `${role}-actor@meetta.test`, role, password: "actor-password" });
  requestHeaders = await signIn(t.auth, `${role}-actor@meetta.test`, "actor-password");
  return user;
}

async function signInStatus(email: string, password: string) {
  return (await t.auth.api.signInEmail({ body: { email, password }, asResponse: true })).status;
}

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

function assertNothingWritten() {
  assert.ok(t.store.session.some((row) => row.userId === target.id));
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
}

const newPassword = "new-password";

test("a super admin resets a staff password: new hash, target's sessions ended, actor's kept, logged once", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await reset({ userId: Number(target.id), password: newPassword }), { ok: true });

  assert.equal(await t.auth.api.getSession({ headers: targetTab }), null);
  assert.ok(!t.store.session.some((row) => row.userId === target.id));
  assert.notEqual(await t.auth.api.getSession({ headers: requestHeaders }), null);
  assert.equal(await signInStatus("target@meetta.test", "old-password"), 401);
  assert.equal(await signInStatus("target@meetta.test", newPassword), 200);
  assert.deepEqual(logged, [`staff.password_reset actor=${actor.id} target=${target.id}`]);
  assert.deepEqual(revalidated, ["/staffs"]);
});

test("a signed-out caller is redirected to /login and nothing is written", async () => {
  assert.equal(await redirectTarget(() => reset({ userId: Number(target.id), password: newPassword })), "/login");
  assertNothingWritten();
});

test("an admin is refused and nothing is written", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(() => reset({ userId: Number(target.id), password: newPassword })), "/");
  assertNothingWritten();
  assert.equal(await signInStatus("target@meetta.test", "old-password"), 200);
});

test("invalid input returns invalid", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await reset({ userId: Number(target.id), password: "short" }), { ok: false, error: "invalid" });
  assert.deepEqual(await reset({ userId: 0, password: newPassword }), { ok: false, error: "invalid" });
  assertNothingWritten();
});

test("the caller's own ID returns self", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await reset({ userId: Number(actor.id), password: newPassword }), { ok: false, error: "self" });
  assert.equal(await signInStatus("super_admin-actor@meetta.test", "actor-password"), 200);
  assertNothingWritten();
});

test("a student target or an unknown ID returns notFound", async () => {
  await signInAs("super_admin");
  const student = await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "student-pass" });
  const before = structuredClone(t.store.account);
  assert.deepEqual(await reset({ userId: Number(student.id), password: newPassword }), { ok: false, error: "notFound" });
  assert.deepEqual(await reset({ userId: 9999, password: newPassword }), { ok: false, error: "notFound" });
  assert.deepEqual(t.store.account, before);
  assertNothingWritten();
});

test("a super admin target returns protected and nothing is written", async () => {
  await signInAs("super_admin");
  const other = await insertUser(t.auth, { email: "other-boss@meetta.test", role: "super_admin", password: "boss-password" });
  const otherTab = await signIn(t.auth, "other-boss@meetta.test", "boss-password");
  const before = structuredClone(t.store.account);

  assert.deepEqual(await reset({ userId: Number(other.id), password: newPassword }), { ok: false, error: "protected" });

  assert.deepEqual(t.store.account, before);
  assert.notEqual(await t.auth.api.getSession({ headers: otherTab }), null);
  assertNothingWritten();
});
