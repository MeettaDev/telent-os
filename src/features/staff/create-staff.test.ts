import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import type { StaffAccountError } from "@/lib/server/staff-accounts";
import type { CreateStaffInput } from "./schemas";

// The action's rules with the real session guard; the SQL write and its audit row are checked on
// Neon in src/lib/server/staff-accounts.db.test.ts.
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let calls: { input: CreateStaffInput; actorId: number }[];
let outcome: () => Promise<{ id: number }>;
let revalidated: string[];
let logged: string[];
let chatCalls: number[];
let chatError: Error | null;
let createStaff: (input: unknown) => Promise<unknown>;
let Errors: typeof StaffAccountError;

const input: CreateStaffInput = { name: "Aye Chan", email: "aye.chan@meetta.test", password: "first-password", role: "admin" };

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  outcome = async () => ({ id: 42 });
  revalidated = [];
  logged = [];
  chatCalls = [];
  chatError = null;
  const { createStaffGuards } = await import("@/lib/server/staff");
  Errors = (await import("@/lib/server/staff-accounts")).StaffAccountError;
  const { createStaffWith } = await import("./create-staff");
  createStaff = createStaffWith({
    requireSuperAdmin: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireSuperAdmin,
    createStaffAccount: (data, actorId) => {
      calls.push({ input: data, actorId });
      return outcome();
    },
    revalidatePath: (path) => void revalidated.push(path),
    log: (line) => void logged.push(line),
    // 13.1: Stream membership; the real one (chat.staffCreated) logs its own failures and never throws.
    staffCreated: async (userId) => {
      chatCalls.push(userId);
      if (chatError) throw chatError;
    },
  });
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, { email: `${role}@meetta.test`, role, password: "correct-horse" });
  requestHeaders = await signIn(t.auth, `${role}@meetta.test`, "correct-horse");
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
  assert.deepEqual(chatCalls, []);
}

test("a super admin adds staff as the actor; revalidated and logged with IDs and role, no secrets", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await createStaff({ ...input, email: " Aye.Chan@Meetta.test " }), { ok: true });
  assert.deepEqual(calls, [{ input, actorId: actor }]);
  assert.deepEqual(revalidated, ["/staffs"]);
  assert.deepEqual(logged, [`staff.create actor=${actor} target=42 role=admin`]);
});

test("a signed-out caller is redirected to /login and nothing is created", async () => {
  assert.equal(await redirectTarget(() => createStaff(input)), "/login");
  assertNothingWritten();
});

test("an admin is refused and nothing is created", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(() => createStaff(input)), "/");
  assertNothingWritten();
});

test("invalid input returns invalid without writing", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await createStaff({ ...input, password: "short" }), { ok: false, error: "invalid" });
  assert.deepEqual(await createStaff({ ...input, role: "student" }), { ok: false, error: "invalid" });
  assertNothingWritten();
});

test("an existing staff or student email comes back as its error code, unlogged", async () => {
  await signInAs("super_admin");
  for (const code of ["staffExists", "emailUnavailable", "staffDeactivated"] as const) {
    outcome = async () => {
      throw new Errors("refused", code);
    };
    assert.deepEqual(await createStaff(input), { ok: false, error: code });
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
  await assert.rejects(createStaff(input), boom);
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
});

test("13.1: after the account exists, the new staff member is added to every student chat", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await createStaff(input), { ok: true });
  assert.deepEqual(chatCalls, [42]);
});

test("13.1: a chat failure never fails Add staff; it is logged with ids only", async () => {
  const actor = await signInAs("super_admin");
  chatError = new Error("stream down");
  assert.deepEqual(await createStaff(input), { ok: true });
  assert.deepEqual(revalidated, ["/staffs"]);
  assert.deepEqual(logged, [`staff.create actor=${actor} target=42 role=admin`, "staff.create_chat_failed target=42"]);
});

test("13.1: a refused or failed create never touches chat", async () => {
  await signInAs("super_admin");
  outcome = async () => {
    throw new Errors("refused", "staffExists");
  };
  await createStaff(input);
  assert.deepEqual(chatCalls, []);
});
