import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import type { SystemMessage } from "./chat";

// postChatEvent (13.3): staff actions post an event after their write commits. Stream, the
// channel ensure and the student lookup are fakes; the node-sdk send itself is checked live.
let mod: typeof import("./chat-events");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./chat-events");
});

const SECRET = "test-secret";
const bookingId = "3f1c2a4e-1b2c-4d5e-8f90-1234567890ab";
const journeyId = "c0ffee00-1b2c-4d5e-8f90-1234567890ab";
const startsAt = "2026-08-12T03:00:00.000Z";
const title = { en: "Father's NRC", mm: "" };

let sent: { channelId: string; message: SystemMessage }[];
let stored: Set<string>;
let channels: Set<string>;
/** 16.1: channels left frozen on Stream (a failed unfreeze after a restore). */
let frozen: Set<string>;
let unfrozen: string[];
/** Answers of activeStudent after the first (the recheck before a repair); default: the same as the first. */
let recheck: boolean[];
let students: Set<number>;
let ensured: number[];
let logged: string[];
let failWith: { name: string; code: number } | null;
let hang: boolean;
let secret: () => string;
/** 19.1: students whose notify_tasks is off (no row = on). */
let tasksOff: Set<number>;
/** 19.3: ms each Neon read (activeStudent, notifyTasks) and each Stream send take. */
let readDelay: number;
let sendDelay: number;
const wait = (ms: number) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

beforeEach(() => {
  tasksOff = new Set();
  readDelay = 0;
  sendDelay = 0;
  sent = [];
  stored = new Set();
  channels = new Set(["student-7"]);
  frozen = new Set();
  unfrozen = [];
  recheck = [];
  students = new Set([7, 8]);
  ensured = [];
  logged = [];
  failWith = null;
  hang = false;
  secret = () => SECRET;
});

let checked = new Set<number>();
const events = () => {
  checked = new Set();
  return mod.createChatEvents({
    ensureChannel: async (id) => {
      ensured.push(id);
      channels.add(`student-${id}`);
      return { channelId: `student-${id}` };
    },
    activeStudent: async (id) => {
      await wait(readDelay);
      const first = !checked.has(id);
      checked.add(id);
      return first || recheck.length === 0 ? students.has(id) : recheck.shift()!;
    },
    unfreeze: async (channelId) => {
      unfrozen.push(channelId);
      frozen.delete(channelId);
    },
    send: async (channelId, message) => {
      if (hang) return new Promise<never>(() => {});
      await wait(sendDelay);
      if (failWith) throw Object.assign(new Error("secret request details Nang Mya"), failWith);
      // node-sdk errors carry the HTTP status in metadata.responseCode, not `status`.
      if (!channels.has(channelId)) throw Object.assign(new Error("channel missing"), { name: "StreamError", metadata: { responseCode: 404 } });
      if (frozen.has(channelId)) throw Object.assign(new Error("SendMessage failed: channel is frozen"), { name: "StreamError", code: 17 });
      sent.push({ channelId, message });
      if (stored.has(message.id)) return "duplicate";
      stored.add(message.id);
      return "sent";
    },
    secret: () => secret(),
    notifyTasks: async (id) => {
      await wait(readDelay);
      return !tasksOff.has(id);
    },
    timeoutMs: 20,
    readTimeoutMs: 500,
    log: (line) => void logged.push(line),
  });
};
const post = (studentId: number, event: unknown, options?: { push?: boolean }) =>
  events().postChatEvent(studentId, event as ChatEvent, options);

test("message ids match meetta-v3's test vectors exactly", () => {
  const id = (event: ChatEvent) => mod.chatEventMessageId(event, SECRET);
  assert.equal(
    id({ kind: "consultation_booked", bookingId, startsAt, mode: "online" }),
    "event-booking-3f1c2a4e-1b2c-4d5e-8f90-1234567890ab-booked-2d4917e7316c507ee726c88de2c17c8f",
  );
  assert.equal(
    id({ kind: "paper_received", attemptId: journeyId, title, version: 2 }),
    "event-evidence-c0ffee00-1b2c-4d5e-8f90-1234567890ab-received-0d1c4226201d4fd5683dcf7c7111b861",
  );
  assert.equal(
    id({ kind: "introduction", studentId: 7, bookingId, startsAt, mode: "online" }),
    "event-intro-7-4c10804e456b5a4676c56dd52a854a84",
  );
  // 19.1
  assert.equal(
    id({ kind: "change_request_declined", requestId: "r1", journeyId: "j1", actorId: 1 }),
    "event-change-r1-declined-a1d75cd9134b4e3c4d654ff9108017b2",
  );
  assert.equal(
    id({ kind: "consultation_rescheduled", bookingId, startsAt, mode: "online", previousStartsAt: "2026-08-10T03:00:00.000Z", moveId: "m1" }),
    "event-booking-3f1c2a4e-1b2c-4d5e-8f90-1234567890ab-moved-m1-5c1ca5570f067bb1fa7e9abfcfa5ce78",
  );
});

// The staff-side kinds telent-os posts, with the staff member's id; fallback text never names them.
const staffEvents: [ChatEvent, string][] = [
  [{ kind: "consultation_completed", bookingId, startsAt, mode: "online", actorId: 1 }, "Consultation completed"],
  [{ kind: "consultation_no_show", bookingId, startsAt, mode: "office", actorId: 1 }, "Consultation missed"],
  [
    { kind: "consultation_rescheduled", bookingId, startsAt, previousStartsAt: "2026-08-10T03:00:00.000Z", mode: "online", actorId: 1 },
    "Consultation moved to Wed, Aug 12, 09:30",
  ],
  [{ kind: "consultation_cancelled", bookingId, startsAt, mode: "online", actorId: 1 }, "Consultation cancelled"],
  [{ kind: "plan_sent", journeyId, version: 2, actorId: 1 }, "Your plan was sent"],
  [{ kind: "paper_approved", reviewId: bookingId, attemptId: journeyId, title, version: 2, actorId: 1 }, "Father's NRC approved"],
  [{ kind: "paper_fix_requested", reviewId: bookingId, attemptId: journeyId, title, version: 2, actorId: 1 }, "Father's NRC · needs a fix"],
];

test("each staff kind goes to student-<id>, silent, with its HMAC id, English fallback (no staff) and payload", async () => {
  for (const [event, text] of staffEvents) {
    sent = [];
    assert.equal(await post(7, event), "sent", event.kind);
    assert.deepEqual(
      sent,
      [{ channelId: "student-7", message: { id: mod.chatEventMessageId(event, SECRET), text, silent: true, custom: { meetta_event: event } } }],
      event.kind,
    );
    assert.doesNotMatch(text, /\b1\b|staff/i);
  }
  // The channel already exists: no ensure round trip.
  assert.deepEqual(ensured, []);
  assert.deepEqual(logged, []);
});

test("a retry (or two staff completing at once) posts once: the duplicate id counts as success", async () => {
  const [[event]] = staffEvents;
  const results = await Promise.all([post(7, event), post(7, event)]);
  assert.deepEqual(results.sort(), ["duplicate", "sent"]);
  assert.equal(await post(7, event), "duplicate");
  assert.equal(stored.size, 1);
  assert.deepEqual(logged, []);
});

test("consultation_booked also tries the introduction, not silent, once per student", async () => {
  const booked: ChatEvent = { kind: "consultation_booked", bookingId, startsAt, mode: "online", actorId: 1 };
  assert.equal(await post(7, booked), "sent");
  const intro: ChatEvent = { kind: "introduction", studentId: 7, bookingId, startsAt, mode: "online" };
  assert.deepEqual(
    sent.map((s) => s.message),
    [
      { id: mod.chatEventMessageId(booked, SECRET), text: "Consultation booked · Wed, Aug 12, 09:30 · Online", silent: true, custom: { meetta_event: booked } },
      { id: mod.chatEventMessageId(intro, SECRET), text: sent[1].message.text, silent: false, custom: { meetta_event: intro } },
    ],
  );
  // A later booking: the intro id is taken, so Stream refuses it as a duplicate.
  const later: ChatEvent = { ...booked, bookingId: journeyId };
  assert.equal(await post(7, later), "sent");
  assert.equal(stored.size, 3);
});

test("channel missing: ensures it and retries once", async () => {
  channels.clear();
  assert.equal(await post(7, staffEvents[0][0]), "sent");
  assert.deepEqual(ensured, [7]);
  assert.equal(sent.length, 1);
  assert.deepEqual(logged, []);
});

test("channel missing and not an active student (deactivated, staff, unknown): skipped, nothing sent", async () => {
  channels.clear();
  assert.equal(await post(9, staffEvents[0][0]), "skipped");
  assert.deepEqual(sent, []);
  assert.deepEqual(ensured, []);
});

test("an invalid payload or student id is logged by kind only and never sent", async () => {
  const bad: [number, unknown][] = [
    [7, { kind: "consultation_completed", bookingId: "x y", startsAt, mode: "online" }],
    [7, { kind: "made_up" }],
    [7, { kind: "plan_sent", journeyId, version: 0 }],
    [7, { kind: "plan_sent", journeyId, version: 1, actorId: "Hsu Wai" }],
    [0, staffEvents[0][0]],
    [1.5, staffEvents[0][0]],
  ];
  for (const [studentId, event] of bad) assert.equal(await post(studentId, event), "invalid");
  assert.deepEqual(sent, []);
  assert.equal(logged.length, bad.length);
  for (const line of logged) assert.match(line, /^chat\.event_invalid kind=[a-z_]+$/);
});

test("Stream hanging past the limit is logged as a timeout and never thrown", async () => {
  hang = true;
  const started = Date.now();
  assert.equal(await post(7, staffEvents[0][0]), "failed");
  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(logged, [`chat.event_failed student=7 kind=consultation_completed base=event-booking-${bookingId}-completed error=Timeout code=none`]);
});

test("a Stream failure or missing secret is logged with kind, base id and code only, never thrown", async () => {
  failWith = { name: "StreamError", code: 5 };
  assert.equal(await post(7, staffEvents[4][0]), "failed");
  failWith = null;
  secret = () => {
    throw new Error("STREAM_API_SECRET is required");
  };
  assert.equal(await post(7, staffEvents[0][0]), "failed");
  assert.deepEqual(logged, [
    `chat.event_failed student=7 kind=plan_sent base=event-plan-${journeyId}-v2-sent error=StreamError code=5`,
    `chat.event_failed student=7 kind=consultation_completed base=event-booking-${bookingId}-completed error=Error code=none`,
  ]);
  assert.ok(logged.every((line) => !/secret|Nang Mya|Father|test-secret/i.test(line)));
});

// 16.1: every server-side event checks the student first (a past booking's outcome still records on
// a deactivated student, but posts nothing into the frozen channel).
test("16.1: an event for a deactivated student is skipped even when the channel exists, nothing sent", async () => {
  students.delete(7);
  assert.equal(await post(7, staffEvents[0][0]), "skipped");
  assert.deepEqual(sent, []);
  assert.deepEqual(ensured, []);
});

test("16.1: a channel left frozen after a restore is unfrozen (student still active) and the send retried once", async () => {
  frozen.add("student-7");
  assert.equal(await post(7, staffEvents[0][0]), "sent");
  assert.deepEqual(unfrozen, ["student-7"]);
  assert.equal(sent.length, 1);
  assert.deepEqual(logged, []);
});

test("16.1: frozen and deactivated by the recheck: skipped, never unfrozen", async () => {
  frozen.add("student-7");
  recheck = [false];
  assert.equal(await post(7, staffEvents[0][0]), "skipped");
  assert.deepEqual(unfrozen, []);
  assert.deepEqual(sent, []);
});

test("channel missing and deactivated by the recheck: skipped, never ensured", async () => {
  channels.clear();
  recheck = [false];
  assert.equal(await post(7, staffEvents[0][0]), "skipped");
  assert.deepEqual(ensured, []);
});

// 19.1 push rule: the writer passes push (tick or always-push action) after commit; postChatEvent
// sends non-silent only when the student is active and notify_tasks is on.
test("19.1: push with notify_tasks on posts non-silent, mentioning the student", async () => {
  const [[event, text]] = staffEvents;
  assert.equal(await post(7, event, { push: true }), "sent");
  assert.deepEqual(sent, [
    { channelId: "student-7", message: { id: mod.chatEventMessageId(event, SECRET), text, silent: false, mentionedUsers: ["7"], custom: { meetta_event: event } } },
  ]);
});

test("19.1: push with notify_tasks off, or no push, stays silent with no mention", async () => {
  const [[event]] = staffEvents;
  tasksOff.add(7);
  assert.equal(await post(7, event, { push: true }), "sent");
  assert.equal(await post(8, { ...event, bookingId: journeyId }, { push: false }), "sent");
  assert.deepEqual(sent.map((s) => [s.message.silent, s.message.mentionedUsers]), [[true, undefined], [true, undefined]]);
});

test("19.1: the introduction never pushes, even when the booked line does", async () => {
  const booked: ChatEvent = { kind: "consultation_booked", bookingId, startsAt, mode: "online", actorId: 1 };
  assert.equal(await post(7, booked, { push: true }), "sent");
  assert.deepEqual(sent.map((s) => [s.message.custom.meetta_event.kind, s.message.mentionedUsers]), [
    ["consultation_booked", ["7"]],
    ["introduction", undefined],
  ]);
});

test("19.1: change_request_declined has its own id and fallback; a move's id is the moved outcome row id", async () => {
  const requestId = "a1b2c3d4-1b2c-4d5e-8f90-1234567890ab";
  const declined: ChatEvent = { kind: "change_request_declined", requestId, journeyId, actorId: 1 };
  assert.equal(await post(7, declined), "sent");
  assert.equal(sent[0].message.text, "Your plan change request was declined.");
  assert.match(sent[0].message.id, new RegExp(`^event-change-${requestId}-declined-[0-9a-f]{32}$`));
  const moved = (moveId: string): ChatEvent => ({
    kind: "consultation_rescheduled", bookingId, startsAt, previousStartsAt: startsAt, mode: "online", moveId, actorId: 1,
  });
  // A→B→A: the same time again is a new move, so a new line.
  assert.match(mod.chatEventMessageId(moved("m1"), SECRET), new RegExp(`^event-booking-${bookingId}-moved-m1-`));
  assert.notEqual(mod.chatEventMessageId(moved("m1"), SECRET), mod.chatEventMessageId(moved("m3"), SECRET));
});

// 19.3: the limit covers Stream only; a slow Neon start must not eat it.
test("19.3: slow Neon reads before a slow Stream post still land: the limit covers Stream only", async () => {
  // Scaled down from 3 s: reads 30 ms + 30 ms, Stream 15 ms, limit 20 ms.
  readDelay = 30;
  sendDelay = 15;
  const [[event]] = staffEvents;
  assert.equal(await post(7, event, { push: true }), "sent");
  assert.deepEqual(sent.map((s) => [s.message.silent, s.message.mentionedUsers]), [[false, ["7"]]]);
  assert.deepEqual(logged, []);
});

test("19.3: a hung Neon read hits its own looser cap: logged as a timeout, never thrown", async () => {
  const hung = mod.createChatEvents({
    ensureChannel: async () => null,
    activeStudent: () => new Promise<never>(() => {}),
    unfreeze: async () => {},
    send: async () => "sent",
    secret: () => SECRET,
    notifyTasks: async () => true,
    timeoutMs: 20,
    readTimeoutMs: 40,
    log: (line) => void logged.push(line),
  });
  const started = Date.now();
  assert.equal(await hung.postChatEvent(7, staffEvents[0][0], { push: true }), "failed");
  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(logged, [`chat.event_failed student=7 kind=consultation_completed base=event-booking-${bookingId}-completed error=Timeout code=none`]);
});

test("19.3: the read cap is about 8 s, looser than Stream's 3 s", () => {
  assert.equal(mod.READ_TIMEOUT_MS, 8000);
});

test("19.3: a failing Neon read is logged and never thrown", async () => {
  const failing = mod.createChatEvents({
    ensureChannel: async () => null,
    activeStudent: async () => {
      throw Object.assign(new Error("connect Nang Mya"), { name: "PrismaClientKnownRequestError", code: "P1001" });
    },
    unfreeze: async () => {},
    send: async () => "sent",
    secret: () => SECRET,
    notifyTasks: async () => true,
    timeoutMs: 20,
    log: (line) => void logged.push(line),
  });
  assert.equal(await failing.postChatEvent(7, staffEvents[0][0], { push: true }), "failed");
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^chat\.event_failed student=7 kind=consultation_completed base=event-booking-\S+-completed error=PrismaClientKnownRequestError code=/);
  assert.doesNotMatch(logged[0], /Nang Mya/);
});
