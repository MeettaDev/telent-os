import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";
import type { StudentAccountError } from "./student-accounts";
import type { Transact } from "./sql";

// 16.2: the deactivateStudent / reactivateStudent actions' rules with the real session guard. The
// locked SQL (marker, bookings, sessions, events, lock order and races) is checked on Neon in
// student-accounts.db.test.ts.
type Call = { actorId: number; studentId: number; action: string; expectedKind?: string };
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let calls: Call[];
let outcome: () => Promise<boolean>;
let logged: string[];
let chatCalls: string[];
let chatGate: Promise<void>;
let deactivate: (input: unknown) => Promise<unknown>;
let reactivate: (input: unknown) => Promise<unknown>;
let accounts: typeof import("./student-accounts");
let Errors: typeof StudentAccountError;

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  outcome = async () => true;
  logged = [];
  chatCalls = [];
  chatGate = Promise.resolve();
  const { createStaffGuards } = await import("./staff");
  accounts = await import("./student-accounts");
  Errors = accounts.StudentAccountError;
  const deps = {
    requireStaff: createStaffGuards(() => t.auth.api.getSession({ headers: requestHeaders })).requireStaff,
    deactivate: (actorId: number, studentId: number) => {
      calls.push({ actorId, studentId, action: "deactivate" });
      return outcome();
    },
    reactivate: (actorId: number, studentId: number, expectedKind: "self" | "staff") => {
      calls.push({ actorId, studentId, action: "reactivate", expectedKind });
      return outcome();
    },
    log: (line: string) => void logged.push(line),
    chat: {
      studentDeactivated: async (id: number) => {
        await chatGate;
        chatCalls.push(`deactivated ${id}`);
      },
      studentReactivated: async (id: number) => {
        await chatGate;
        chatCalls.push(`reactivated ${id}`);
      },
    },
  };
  deactivate = accounts.studentAccountActionWith(deps, "deactivate");
  reactivate = accounts.studentAccountActionWith(deps, "reactivate");
});

async function signInAs(role: string, deactivatedAt?: Date) {
  const email = `${role}-actor@meetta.test`;
  const user = await insertUser(t.auth, { email, role, password: "actor-password" });
  requestHeaders = await signIn(t.auth, email, "actor-password");
  if (deactivatedAt) {
    const ctx = await t.auth.$context;
    await ctx.adapter.update({ model: "user", where: [{ field: "id", value: user.id }], update: { deactivatedAt } });
  }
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

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("an admin deactivates a student: one locked write, logged with ids, chat closed after", async () => {
  const actor = await signInAs("admin");
  assert.deepEqual(await deactivate({ studentId: 1288 }), { ok: true });
  assert.deepEqual(calls, [{ actorId: actor, studentId: 1288, action: "deactivate" }]);
  assert.deepEqual(logged, [`student.deactivate actor=${actor} student=1288`]);
  await tick();
  assert.deepEqual(chatCalls, ["deactivated 1288"]);
});

test("a super admin reactivates a student: logged, chat reopened after", async () => {
  const actor = await signInAs("super_admin");
  assert.deepEqual(await reactivate({ studentId: 1288, expectedKind: "staff" }), { ok: true });
  assert.deepEqual(calls, [{ actorId: actor, studentId: 1288, action: "reactivate", expectedKind: "staff" }]);
  assert.deepEqual(logged, [`student.reactivate actor=${actor} student=1288`]);
  await tick();
  assert.deepEqual(chatCalls, ["reactivated 1288"]);
});

test("the action answers without waiting for Stream", async () => {
  await signInAs("admin");
  let open = () => {};
  chatGate = new Promise((resolve) => (open = resolve));
  assert.deepEqual(await deactivate({ studentId: 1288 }), { ok: true });
  assert.deepEqual(chatCalls, []);
  open();
  await tick();
  assert.deepEqual(chatCalls, ["deactivated 1288"]);
});

test("a Stream failure is logged with ids, the error name and code (no message), and never fails the action", async () => {
  const actor = await signInAs("admin");
  const failing = accounts.studentAccountActionWith(
    {
      requireStaff: createGuard(),
      deactivate: async () => true,
      reactivate: async () => true,
      log: (line) => void logged.push(line),
      chat: {
        studentDeactivated: async () => Promise.reject(Object.assign(new Error("stream down for a@b.test"), { code: 16 })),
        studentReactivated: async () => Promise.reject(new Error("stream down")),
      },
    },
    "deactivate",
  );
  assert.deepEqual(await failing({ studentId: 1288 }), { ok: true });
  await tick();
  assert.deepEqual(logged, [`student.deactivate actor=${actor} student=1288`, "student.deactivate_chat_failed student=1288 error=Error code=16"]);
});

function createGuard() {
  return async () => ({ userId: Number((await t.auth.api.getSession({ headers: requestHeaders }))?.user.id) });
}

test("already in the requested state: ok, nothing logged, chat still repaired", async () => {
  await signInAs("admin");
  outcome = async () => false;
  assert.deepEqual(await deactivate({ studentId: 1288 }), { ok: true });
  assert.deepEqual(await reactivate({ studentId: 1288, expectedKind: "staff" }), { ok: true });
  assert.deepEqual(logged, []);
  await tick();
  assert.deepEqual(chatCalls, ["deactivated 1288", "reactivated 1288"]);
});

test("a signed-out caller is redirected to /login and nothing is written", async () => {
  assert.equal(await redirectTarget(() => deactivate({ studentId: 1288 })), "/login");
  assert.equal(await redirectTarget(() => reactivate({ studentId: 1288, expectedKind: "staff" })), "/login");
  assert.deepEqual(calls, []);
});

test("a deactivated staff caller is redirected to /login and nothing is written", async () => {
  await signInAs("admin", new Date());
  assert.equal(await redirectTarget(() => deactivate({ studentId: 1288 })), "/login");
  assert.equal(await redirectTarget(() => reactivate({ studentId: 1288, expectedKind: "staff" })), "/login");
  assert.deepEqual(calls, []);
});

test("an out-of-range or non-integer studentId returns invalid", async () => {
  await signInAs("admin");
  for (const input of [{ studentId: 2_147_483_648 }, { studentId: 0 }, { studentId: "1288" }, {}, null]) {
    assert.deepEqual(await deactivate(input), { ok: false, error: "invalid" }, JSON.stringify(input));
    assert.deepEqual(await reactivate(input), { ok: false, error: "invalid" }, JSON.stringify(input));
  }
  // Reactivate needs the kind the page showed.
  for (const input of [{ studentId: 1288 }, { studentId: 1288, expectedKind: "other" }]) {
    assert.deepEqual(await reactivate(input), { ok: false, error: "invalid" }, JSON.stringify(input));
  }
  assert.deepEqual(calls, []);
});

test("refusals from the locked transaction come back as error codes, unlogged, no chat", async () => {
  await signInAs("admin");
  for (const code of ["notFound", "forbidden", "changed"] as const) {
    outcome = async () => {
      throw new Errors(code);
    };
    assert.deepEqual(await deactivate({ studentId: 1288 }), { ok: false, error: code });
    assert.deepEqual(await reactivate({ studentId: 1288, expectedKind: "staff" }), { ok: false, error: code });
  }
  assert.deepEqual(logged, []);
  await tick();
  assert.deepEqual(chatCalls, []);
});

test("a lock timeout (55P03, plain or through the Prisma adapter) answers busy", async () => {
  await signInAs("admin");
  for (const error of [
    Object.assign(new Error("lock timeout"), { code: "55P03" }),
    Object.assign(new Error("P2010"), { meta: { driverAdapterError: { cause: { originalCode: "55P03" } } } }),
  ]) {
    outcome = async () => Promise.reject(error);
    assert.deepEqual(await deactivate({ studentId: 1288 }), { ok: false, error: "busy" });
  }
});

test("any other failure is rethrown", async () => {
  await signInAs("admin");
  outcome = async () => Promise.reject(new Error("boom"));
  await assert.rejects(deactivate({ studentId: 1288 }), /boom/);
});

// A deadlock victim is rolled back whole, so the transaction reruns once; anything else is not retried.
test("setStudentAccountDeactivated reruns its transaction once after a deadlock (40P01) only", async () => {
  let runs = 0;
  const deadlock = Object.assign(new Error("deadlock"), { code: "40P01" });
  const always: Transact = async () => {
    runs++;
    throw deadlock;
  };
  await assert.rejects(accounts.setStudentAccountDeactivated(200, 1288, "deactivate", { transact: always }), /deadlock/);
  assert.equal(runs, 2);
  runs = 0;
  const timeout: Transact = async () => {
    runs++;
    throw Object.assign(new Error("lock timeout"), { code: "55P03" });
  };
  await assert.rejects(accounts.setStudentAccountDeactivated(200, 1288, "reactivate", { transact: timeout, expectedKind: "staff" }), /lock timeout/);
  assert.equal(runs, 1);
});

test("studentAccountChat: deactivate re-syncs the channel (freeze) first, then revokes tokens, then removes push devices", async () => {
  const seen: string[] = [];
  const chat = accounts.studentAccountChat({
    ensureStudentChannel: async (id) => void seen.push(`ensure ${id}`),
    revokeTokens: async (id) => void seen.push(`revoke ${id}`),
    removeDevices: async (id) => void seen.push(`devices ${id}`),
  });
  await chat.studentDeactivated(1288);
  assert.deepEqual(seen, ["ensure 1288", "revoke 1288", "devices 1288"]);
  seen.length = 0;
  await chat.studentReactivated(1288);
  assert.deepEqual(seen, ["ensure 1288"]);
});

test("studentAccountChat: a student Stream never saw (code 16 or HTTP 404 on revoke) is not a failure", async () => {
  for (const missing of [
    Object.assign(new Error("user does not exist"), { code: 16 }),
    Object.assign(new Error("not found"), { metadata: { responseCode: 404 } }),
  ]) {
    const chat = accounts.studentAccountChat({
      ensureStudentChannel: async () => undefined,
      revokeTokens: async () => Promise.reject(missing),
      removeDevices: async () => undefined,
    });
    await chat.studentDeactivated(1288);
  }
});

test("studentAccountChat: the revoke still runs when the channel sync failed; the first real error is rethrown", async () => {
  const seen: string[] = [];
  const chat = accounts.studentAccountChat({
    ensureStudentChannel: async (id) => {
      seen.push(`ensure ${id}`);
      throw new Error("stream down");
    },
    revokeTokens: async (id) => void seen.push(`revoke ${id}`),
    removeDevices: async () => undefined,
  });
  await assert.rejects(chat.studentDeactivated(1288), /stream down/);
  assert.deepEqual(seen, ["ensure 1288", "revoke 1288"]);
  const revokeFails = accounts.studentAccountChat({
    ensureStudentChannel: async () => undefined,
    revokeTokens: async () => Promise.reject(new Error("rate limited")),
  });
  await assert.rejects(revokeFails.studentDeactivated(1288), /rate limited/);
});

// 19.1: a deactivated student's phones stop getting pushes.
test("removeStudentDevices: Stream devices first, then the device_tokens rows; a Stream failure keeps the rows", async () => {
  const seen: string[] = [];
  const run = async (q: { sql: string; values: unknown[] }) => {
    seen.push(`${q.sql.replace(/\s+/g, " ").trim()} ${q.values.join(",")}`);
    return [];
  };
  await accounts.removeStudentDevices(1288, { stream: async (id) => void seen.push(`stream ${id}`), run });
  assert.deepEqual(seen, ["stream 1288", "DELETE FROM device_tokens WHERE user_id = ?::int 1288"]);
  seen.length = 0;
  await assert.rejects(
    accounts.removeStudentDevices(1288, { stream: async () => Promise.reject(new Error("stream down")), run }),
    /stream down/,
  );
  assert.deepEqual(seen, []);
  // A student Stream never saw has no devices: the rows still go.
  await accounts.removeStudentDevices(1288, { stream: async () => Promise.reject(Object.assign(new Error("x"), { code: 16 })), run });
  assert.equal(seen.length, 1);
});

test("studentAccountChat: a device removal failure is rethrown after the revoke; reactivate never touches devices", async () => {
  const seen: string[] = [];
  const chat = accounts.studentAccountChat({
    ensureStudentChannel: async () => undefined,
    revokeTokens: async (id) => void seen.push(`revoke ${id}`),
    removeDevices: async () => Promise.reject(new Error("devices down")),
  });
  await assert.rejects(chat.studentDeactivated(1288), /devices down/);
  assert.deepEqual(seen, ["revoke 1288"]);
  await chat.studentReactivated(1288);
});
