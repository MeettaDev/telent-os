import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import type { StaffAccountError } from "@/lib/server/staff-accounts";

// The action's rules with the real session guard; the SQL write (hash, sessions, audit row,
// protected super admins) is checked on Neon in src/lib/server/staff-accounts.db.test.ts.
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let calls: { userId: number; password: string; actorId: number }[];
let outcome: () => Promise<void>;
let revalidated: string[];
let logged: string[];
let reset: (input: unknown) => Promise<unknown>;
let Errors: typeof StaffAccountError;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  outcome = async () => {};
  revalidated = [];
  logged = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  Errors = (await import("@/lib/server/staff-accounts")).StaffAccountError;
  const { resetStaffPasswordWith } = await import("./reset-staff-password");
  reset = resetStaffPasswordWith({
    requireSuperAdmin: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireSuperAdmin,
    resetStaffPassword: (userId, password, actorId) => {
      calls.push({ userId, password, actorId });
      return outcome();
    },
    revalidatePath: (path) => void revalidated.push(path),
    log: (line) => void logged.push(line),
  });
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, { email: `${role}-actor@meetta.test`, role, password: "actor-password" });
  requestHeaders = await signIn(t.auth, `${role}-actor@meetta.test`, "actor-password");
  return Number(user.id);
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
  assert.deepEqual(calls, []);
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
}

const newPassword = "new-password";

test("a super admin resets a staff password as the actor; revalidated and logged once", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await reset({ userId: 42, password: newPassword }), { ok: true });
  assert.deepEqual(calls, [{ userId: 42, password: newPassword, actorId: actor }]);
  assert.deepEqual(logged, [`staff.password_reset actor=${actor} target=42`]);
  assert.deepEqual(revalidated, ["/staffs"]);
});

test("a signed-out caller is redirected to /login and nothing is written", async () => {
  assert.equal(await redirectTarget(() => reset({ userId: 42, password: newPassword })), "/login");
  assertNothingWritten();
});

test("an admin is refused and nothing is written", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(() => reset({ userId: 42, password: newPassword })), "/");
  assertNothingWritten();
});

test("invalid input returns invalid", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await reset({ userId: 42, password: "short" }), { ok: false, error: "invalid" });
  assert.deepEqual(await reset({ userId: 0, password: newPassword }), { ok: false, error: "invalid" });
  assertNothingWritten();
});

test("the caller's own ID returns self", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await reset({ userId: actor, password: newPassword }), { ok: false, error: "self" });
  assertNothingWritten();
});

test("a non-staff target or a super admin comes back as its error code, unlogged", async () => {
  await signInAs("super_admin");
  for (const code of ["notFound", "protected", "deactivated", "forbidden"] as const) {
    outcome = async () => {
      throw new Errors("refused", code);
    };
    assert.deepEqual(await reset({ userId: 42, password: newPassword }), { ok: false, error: code });
  }
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
});

test("an unexpected error (e.g. a failed audit insert) is rethrown and nothing is logged", async () => {
  await signInAs("super_admin");
  const boom = new Error("audit insert failed");
  outcome = async () => {
    throw boom;
  };
  await assert.rejects(reset({ userId: 42, password: newPassword }), boom);
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
});
