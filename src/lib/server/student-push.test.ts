import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { Message } from "firebase-admin/messaging";
import { testEnv } from "./auth-test-utils";
import type { FcmSender } from "./fcm-send";
import type { PushRow, StudentPush } from "./student-push";

let mod: typeof import("./student-push");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-push");
});

// 27.1 sender (mobile 27, Push message): one FCM message per signed-in phone of the row's student,
// only for a row the read finds (id + student + actor + audience student + notified, active student,
// Task updates on); dead tokens removed; never throws; logs event code, counts and FCM codes only.

const now = new Date("2026-12-12T03:00:00Z");
const EXPIRY_S = String(Date.parse("2026-12-15T03:00:00Z") / 1000);
const call: StudentPush = { studentId: 41, notificationId: "9001", actorId: 7 };
const fixRow: PushRow = {
  eventCode: "review_fix",
  payload: { title: { en: "Passport", mm: "ပတ်စ်ပို့" }, reviewId: "r1" },
  target: { kind: "task", id: "task-uuid", stageKey: "documents", stepKey: "passport" },
  tokens: ["token-secret-a", "token-secret-b"],
};

let row: PushRow | null;
let reads: StudentPush[];
let batches: Message[][];
let removed: string[][];
let logged: string[];
beforeEach(() => {
  row = fixRow;
  reads = [];
  batches = [];
  removed = [];
  logged = [];
});
const allOk: FcmSender = async (messages) => {
  batches.push(messages);
  return { responses: messages.map(() => ({ success: true })) };
};
const push = (over: Partial<Parameters<typeof mod.createStudentPush>[0]> = {}) =>
  mod.createStudentPush({
    read: async (p) => {
      reads.push(p);
      return row;
    },
    sender: () => allOk,
    removeGoneTokens: async (tokens) => {
      removed.push(tokens);
      return tokens.length;
    },
    log: (line) => void logged.push(line),
    now: () => now,
    ...over,
  });

test("message: the documented data strings, Android data-only, APNs alert with thread and collapse id, 3-day expiry, no badge", () => {
  assert.deepEqual(
    mod.studentPushMessage({ ...call, eventCode: fixRow.eventCode, body: "Passport needs a fix", target: fixRow.target }, "tok", now),
    {
      token: "tok",
      data: {
        kind: "notification",
        notificationId: "9001",
        receiver_id: "41",
        eventCode: "review_fix",
        title: "Meetta",
        body: "Passport needs a fix",
        targetKind: "task",
        targetId: "task-uuid",
        stageKey: "documents",
        stepKey: "passport",
      },
      android: { priority: "high", ttl: 3 * 24 * 60 * 60 * 1000 },
      apns: {
        headers: { "apns-collapse-id": "notification-9001", "apns-expiration": EXPIRY_S },
        payload: { aps: { alert: { title: "Meetta", body: "Passport needs a fix" }, threadId: "meetta-event" } },
      },
    },
  );
});

test("message: a booking target carries no stageKey or stepKey", () => {
  const m = mod.studentPushMessage(
    { ...call, eventCode: "booking_staff_moved", body: "x", target: { kind: "booking", id: "b-uuid" } },
    "tok",
    now,
  );
  assert.deepEqual(Object.keys(m.data ?? {}), [
    "kind", "notificationId", "receiver_id", "eventCode", "title", "body", "targetKind", "targetId",
  ]);
  assert.equal(m.data?.targetKind, "booking");
});

// 36.5: a staff practice booking opens the Interview step (its task target with stage and step keys).
test("message: booking_staff_practice with its school-interview task target carries the step keys", () => {
  const target = { kind: "task", id: "t-uuid", stageKey: "application", stepKey: "school-interview" };
  const m = mod.studentPushMessage({ ...call, eventCode: "booking_staff_practice", body: "x", target }, "tok", now);
  assert.equal(m.data?.eventCode, "booking_staff_practice");
  assert.equal(m.data?.targetKind, "task");
  assert.equal(m.data?.targetId, "t-uuid");
  assert.equal(m.data?.stageKey, "application");
  assert.equal(m.data?.stepKey, "school-interview");
});

test("a found row: one FCM call, one message per phone, with the row's English text", async () => {
  await push()(call);
  assert.deepEqual(reads, [call]);
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].map((m) => ("token" in m ? m.token : null)), ["token-secret-a", "token-secret-b"]);
  assert.equal(batches[0][0].data?.body, "Passport needs a fix");
  assert.deepEqual(removed, []);
  assert.deepEqual(logged, ["student push: event=review_fix targeted=2 reached=2 failed_batches=0 late=0 skipped=0 codes=-"]);
});

test("nothing found (not notified, wrong student or actor, Task updates off, deactivated): no FCM call", async () => {
  row = null;
  await push()(call);
  assert.equal(batches.length, 0);
  assert.deepEqual(logged, []);
});

test("no signed-in phone: no FCM call", async () => {
  row = { ...fixRow, tokens: [] };
  await push()(call);
  assert.equal(batches.length, 0);
});

test("an event with no push text (an announcement row) sends nothing", async () => {
  row = { ...fixRow, eventCode: "announcement", payload: { announcementId: 4 } };
  await push()(call);
  assert.equal(batches.length, 0);
});

test("a bad notification id or student id is never read", async () => {
  await push()({ ...call, notificationId: "1; DROP" });
  await push()({ ...call, studentId: 0 });
  assert.deepEqual(reads, []);
});

test("no Firebase key: nothing sent, one fixed line", async () => {
  await push({ sender: () => null })(call);
  assert.deepEqual(logged, ["student push: no Firebase key"]);
});

test("a dead token is removed after the send; the log has codes, never tokens, text or the student id", async () => {
  const sender: FcmSender = async (messages) => ({
    responses: messages.map((_, i) =>
      i === 0 ? { success: false, error: { code: "messaging/registration-token-not-registered" } } : { success: true },
    ),
  });
  await push({ sender: () => sender })(call);
  assert.deepEqual(removed, [["token-secret-a"]]);
  const all = logged.join("\n");
  assert.match(all, /event=review_fix targeted=2 reached=1 .*codes=messaging\/registration-token-not-registered=1/);
  assert.match(all, /tokens_removed n=1/);
  assert.doesNotMatch(all, /token-secret|Passport|41/);
});

test("a failing read, sender or token delete never throws and logs no details", async () => {
  const boom = async () => {
    throw new Error("token-secret-a Passport 41");
  };
  await push({ read: boom })(call);
  await push({ sender: () => boom })(call);
  await push({
    sender: () => async () => ({ responses: [{ success: false, error: { code: "messaging/invalid-registration-token" } }] }),
    removeGoneTokens: boom,
  })(call);
  assert.doesNotMatch(logged.join("\n"), /token-secret|Passport|41/);
  assert.ok(logged.includes("student push: read_failed"));
  assert.ok(logged.includes("student push: tokens_remove_failed event=review_fix"));
});

test("capped: a hung read gives up after the limit and never throws", async () => {
  const started = Date.now();
  await push({ read: () => new Promise<never>(() => {}), limitMs: 30 })(call);
  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(logged, ["student push: timeout"]);
});

test("deferPush schedules the push; a defer that throws (no request scope) never fails the caller", async () => {
  const tasks: (() => Promise<unknown>)[] = [];
  const pushed: StudentPush[] = [];
  mod.deferPush((task) => void tasks.push(task), async (p) => void pushed.push(p))(call);
  assert.equal(pushed.length, 0);
  await tasks[0]();
  assert.deepEqual(pushed, [call]);
  assert.doesNotThrow(() =>
    mod.deferPush(() => {
      throw new Error("outside a request scope");
    }, async () => {})(call),
  );
});

test("storedForPush: a failing replay lookup skips the push (null), logs the code only, never throws", async () => {
  const lines: string[] = [];
  const log = (line: string) => void lines.push(line);
  assert.equal(await mod.storedForPush(async () => "n-1", log), "n-1");
  assert.equal(await mod.storedForPush(async () => null, log), null);
  const boom = Object.assign(new Error("token-secret Passport 41"), { code: "P2010" });
  assert.equal(await mod.storedForPush(async () => Promise.reject(boom), log), null);
  assert.equal(await mod.storedForPush(async () => Promise.reject(new Error("no code")), log), null);
  assert.deepEqual(lines, ["student push: lookup_failed code=P2010", "student push: lookup_failed code=-"]);
});
