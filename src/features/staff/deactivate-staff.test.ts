import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "@/lib/server/auth-test-utils";
import type { StaffAccountError } from "@/lib/server/staff-accounts";

// The actions' rules with the real session guard; the locked SQL (sessions, owners, audit row,
// races) is checked against Neon in src/lib/server/staff-accounts.db.test.ts.
type Call = { actorId: number; userId: number; action: string };
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let calls: Call[];
let outcome: () => Promise<{ journeysCleared: number } | null>;
let revalidated: string[];
let logged: string[];
let chatCalls: string[];
let chatError: Error | null;
let deactivate: (input: unknown) => Promise<unknown>;
let reactivate: (input: unknown) => Promise<unknown>;
let Errors: typeof StaffAccountError;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  outcome = async () => ({ journeysCleared: 2 });
  revalidated = [];
  logged = [];
  chatCalls = [];
  chatError = null;
  const { createStaffGuards } = await import("@/lib/server/staff");
  Errors = (await import("@/lib/server/staff-accounts")).StaffAccountError;
  const { setStaffDeactivatedWith } = await import("./deactivate-staff");
  const deps = {
    requireSuperAdmin: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireSuperAdmin,
    setDeactivated: (actorId: number, userId: number, action: "deactivate" | "reactivate") => {
      calls.push({ actorId, userId, action });
      return outcome();
    },
    revalidatePath: (path: string) => void revalidated.push(path),
    log: (line: string) => void logged.push(line),
    // 13.1: Stream membership, tokens and the Stream user; the real hooks never throw.
    chat: {
      staffDeactivated: async (userId: number) => {
        chatCalls.push(`deactivated ${userId}`);
        if (chatError) throw chatError;
      },
      staffReactivated: async (userId: number) => {
        chatCalls.push(`reactivated ${userId}`);
        if (chatError) throw chatError;
      },
    },
  };
  deactivate = setStaffDeactivatedWith(deps, "deactivate");
  reactivate = setStaffDeactivatedWith(deps, "reactivate");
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
  assert.deepEqual(chatCalls, []);
}

test("a super admin deactivates another staff member: revalidated and logged with ids and the cleared count", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await deactivate({ userId: 42 }), { ok: true });
  assert.deepEqual(calls, [{ actorId: actor, userId: 42, action: "deactivate" }]);
  assert.deepEqual(revalidated, ["/staffs"]);
  assert.deepEqual(logged, [`staff.deactivate actor=${actor} target=42 journeys_cleared=2`]);
});

test("a super admin reactivates: revalidated and logged with ids only", async () => {
  const actor = await signInAs("super_admin");
  outcome = async () => ({ journeysCleared: 0 });
  assert.deepEqual(await reactivate({ userId: 42 }), { ok: true });
  assert.deepEqual(calls, [{ actorId: actor, userId: 42, action: "reactivate" }]);
  assert.deepEqual(logged, [`staff.reactivate actor=${actor} target=42`]);
});

test("already in the requested state is ok with nothing logged", async () => {
  await signInAs("super_admin");
  outcome = async () => null;
  assert.deepEqual(await deactivate({ userId: 42 }), { ok: true });
  assert.deepEqual(await reactivate({ userId: 42 }), { ok: true });
  assert.deepEqual(logged, []);
});

test("a signed-out caller is redirected to /login and nothing is written", async () => {
  assert.equal(await redirectTarget(() => deactivate({ userId: 42 })), "/login");
  assert.equal(await redirectTarget(() => reactivate({ userId: 42 })), "/login");
  assertNothingWritten();
});

test("an admin is refused and nothing is written", async () => {
  await signInAs("admin");
  assert.equal(await redirectTarget(() => deactivate({ userId: 42 })), "/");
  assert.equal(await redirectTarget(() => reactivate({ userId: 42 })), "/");
  assertNothingWritten();
});

test("an out-of-range or non-integer userId returns invalid", async () => {
  await signInAs("super_admin");
  for (const input of [{ userId: 2_147_483_648 }, { userId: 0 }, { userId: "42" }, {}, null]) {
    assert.deepEqual(await deactivate(input), { ok: false, error: "invalid" }, JSON.stringify(input));
    assert.deepEqual(await reactivate(input), { ok: false, error: "invalid" }, JSON.stringify(input));
  }
  assertNothingWritten();
});

test("the caller's own id returns self", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await deactivate({ userId: actor }), { ok: false, error: "self" });
  assert.deepEqual(await reactivate({ userId: actor }), { ok: false, error: "self" });
  assertNothingWritten();
});

test("refusals from the locked transaction come back as error codes, unlogged", async () => {
  await signInAs("super_admin");
  for (const code of ["notFound", "forbidden", "lastSuperAdmin"] as const) {
    outcome = async () => {
      throw new Errors("refused", code);
    };
    assert.deepEqual(await deactivate({ userId: 42 }), { ok: false, error: code });
    assert.deepEqual(await reactivate({ userId: 42 }), { ok: false, error: code });
  }
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
});

test("an unexpected error (a failed audit insert, a lock timeout) is rethrown and nothing is logged", async () => {
  await signInAs("super_admin");
  const boom = new Error("canceling statement due to lock timeout");
  outcome = async () => {
    throw boom;
  };
  await assert.rejects(deactivate({ userId: 42 }), boom);
  assert.deepEqual(revalidated, []);
  assert.deepEqual(logged, []);
});

test("13.1: Deactivate removes chat access after the transaction; Reactivate gives it back", async () => {
  await signInAs("super_admin");
  const order: string[] = [];
  const { setStaffDeactivatedWith } = await import("./deactivate-staff");
  const deps = {
    requireSuperAdmin: async () => ({ userId: 1 }),
    setDeactivated: async () => {
      order.push("transaction");
      return { journeysCleared: 0 };
    },
    revalidatePath: () => {},
    log: () => {},
    chat: {
      staffDeactivated: async (userId: number) => void order.push(`chat deactivated ${userId}`),
      staffReactivated: async (userId: number) => void order.push(`chat reactivated ${userId}`),
    },
  };
  await setStaffDeactivatedWith(deps, "deactivate")({ userId: 42 });
  await setStaffDeactivatedWith(deps, "reactivate")({ userId: 42 });
  assert.deepEqual(order, ["transaction", "chat deactivated 42", "transaction", "chat reactivated 42"]);
});

test("13.1: already deactivated still re-runs the chat cleanup (repairs a half-finished one)", async () => {
  await signInAs("super_admin");
  outcome = async () => null;
  await deactivate({ userId: 42 });
  assert.deepEqual(chatCalls, ["deactivated 42"]);
});

test("13.1: a chat failure never undoes or fails the deactivation; logged with ids only", async () => {
  const actor = await signInAs("super_admin");
  chatError = new Error("stream down");
  assert.deepEqual(await deactivate({ userId: 42 }), { ok: true });
  assert.deepEqual(calls, [{ actorId: actor, userId: 42, action: "deactivate" }]);
  assert.deepEqual(logged, [`staff.deactivate actor=${actor} target=42 journeys_cleared=2`, "staff.deactivate_chat_failed target=42"]);
});

test("13.1: refusals never touch chat", async () => {
  await signInAs("super_admin");
  outcome = async () => {
    throw new Errors("refused", "lastSuperAdmin");
  };
  await deactivate({ userId: 42 });
  assert.deepEqual(chatCalls, []);
});
