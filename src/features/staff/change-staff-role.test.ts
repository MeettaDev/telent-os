import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import type { StaffAccountError } from "@/lib/server/staff-accounts";
import type { StaffRole } from "@/lib/staff-role";

// The action's rules with the real session guard; the locked SQL itself is checked against Neon
// in src/lib/server/staff-accounts.db.test.ts.
type Call = { actorId: number; userId: number; role: StaffRole };
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let calls: Call[];
let outcome: () => Promise<{ from: StaffRole; to: StaffRole } | null>;
let revalidated: string[];
let logged: string[];
let change: (input: unknown) => Promise<unknown>;
let Errors: typeof StaffAccountError;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  outcome = async () => ({ from: "admin", to: "super_admin" });
  revalidated = [];
  logged = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  Errors = (await import("@/lib/server/staff-accounts")).StaffAccountError;
  const { changeStaffRoleWith } = await import("./change-staff-role");
  change = changeStaffRoleWith({
    requireSuperAdmin: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireSuperAdmin,
    changeStaffRole: (actorId, userId, role) => {
      calls.push({ actorId, userId, role });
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

test("a super admin changes another staff member's role: revalidated and logged with IDs and roles only", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await change({ userId: 42, role: "super_admin" }), { ok: true });
  assert.deepEqual(calls, [{ actorId: actor, userId: 42, role: "super_admin" }]);
  assert.deepEqual(revalidated, ["/staffs"]);
  assert.deepEqual(logged, [`staff.role_change actor=${actor} target=42 from=admin to=super_admin`]);
});

test("already that role is ok with nothing logged", async () => {
  await signInAs("super_admin");
  outcome = async () => null;
  assert.deepEqual(await change({ userId: 42, role: "admin" }), { ok: true });
  assert.deepEqual(logged, []);
});

test("a signed-out caller is redirected to /login and nothing is written", async () => {
  assert.equal(await redirectTarget(() => change({ userId: 42, role: "admin" })), "/login");
  assertNothingWritten();
});

test("an admin is refused and nothing is written", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(() => change({ userId: 42, role: "super_admin" })), "/");
  assertNothingWritten();
});

test("a student role, an out-of-range or non-integer userId return invalid", async () => {
  await signInAs("super_admin");
  for (const input of [
    { userId: 42, role: "student" },
    { userId: 2_147_483_648, role: "admin" },
    { userId: 0, role: "admin" },
    { userId: "42", role: "admin" },
    null,
  ]) {
    assert.deepEqual(await change(input), { ok: false, error: "invalid" }, JSON.stringify(input));
  }
  assertNothingWritten();
});

test("the caller's own ID returns self", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await change({ userId: actor, role: "admin" }), { ok: false, error: "self" });
  assertNothingWritten();
});

test("refusals from the locked transaction come back as error codes, unlogged", async () => {
  await signInAs("super_admin");
  for (const code of ["notFound", "forbidden", "lastSuperAdmin", "deactivated"] as const) {
    outcome = async () => {
      throw new Errors("refused", code);
    };
    assert.deepEqual(await change({ userId: 42, role: "admin" }), { ok: false, error: code });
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
  await assert.rejects(change({ userId: 42, role: "admin" }), boom);
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
});
