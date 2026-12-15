import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  announcementMessage,
  pushAnnouncement,
  type PushTarget,
} from "./announcement-push";
import type { FcmBatchResult, FcmSender } from "./fcm-send";
import type { Message } from "firebase-admin/messaging";

// 22.1 push (mobile doc, Push message): the exact FCM message, batches of 500 sent one after another,
// a failed or late batch counted as not reached, and logs with counts and codes only.

const now = new Date("2026-12-12T03:00:00Z");
const announcement = { id: "4", title: "Office closed on Friday", body: "Our office is closed.\nChat stays open." };
/** The token of a token message. */
const tokenOf = (m: Message) => ("token" in m ? m.token : undefined);
const target = (i: number): PushTarget => ({
  token: `token-secret-${i}`,
  studentId: 1000 + i,
  notificationId: String(500 + i),
});
const targets = (n: number) => Array.from({ length: n }, (_, i) => target(i));

let logged: string[];
let batches: Message[][];
beforeEach(() => {
  logged = [];
  batches = [];
});
const log = (line: string) => logged.push(line);
const allOk: FcmSender = async (messages) => {
  batches.push(messages);
  return { responses: messages.map(() => ({ success: true })) };
};

test("message: data strings, Android data-only high priority, APNs alert, 3-day expiry, no badge", () => {
  assert.deepEqual(announcementMessage(announcement, target(0), now), {
    token: "token-secret-0",
    data: {
      kind: "announcement",
      announcementId: "4",
      notificationId: "500",
      receiver_id: "1000",
      title: "Office closed on Friday",
      body: "Our office is closed.\nChat stays open.",
    },
    android: { priority: "high", ttl: 3 * 24 * 60 * 60 * 1000 },
    apns: {
      headers: { "apns-expiration": String(Date.parse("2026-12-15T03:00:00Z") / 1000) },
      payload: {
        aps: {
          alert: { title: "Office closed on Friday", body: "Our office is closed.\nChat stays open." },
          threadId: "meetta-announcement",
        },
      },
    },
  });
});

test("message: the body is cut to 150 characters plus an ellipsis; 150 exactly is kept whole", () => {
  const long = announcementMessage({ ...announcement, body: `${"😀".repeat(150)}tail` }, target(0), now);
  assert.equal(long.data?.body, `${"😀".repeat(150)}…`);
  const exact = announcementMessage({ ...announcement, body: "a".repeat(150) }, target(0), now);
  assert.equal(exact.data?.body, "a".repeat(150));
});

test("no Firebase key: nothing sent, targeted = tokens, reached 0, one fixed log line", async () => {
  const result = await pushAnnouncement({ announcement, targets: targets(3), sender: null, log, now });
  assert.deepEqual(result, { targeted: 3, reached: 0, gone: [] });
  assert.deepEqual(logged, ["announcement push: no Firebase key"]);
});

test("no tokens: no FCM call, 0 of 0", async () => {
  assert.deepEqual(await pushAnnouncement({ announcement, targets: [], sender: allOk, log, now }), {
    targeted: 0,
    reached: 0,
    gone: [],
  });
  assert.equal(batches.length, 0);
});

test("1001 tokens go in batches of 500, 500, 1, one after another, each message paired with its own row", async () => {
  let inFlight = 0;
  const sender: FcmSender = async (messages) => {
    inFlight++;
    assert.equal(inFlight, 1, "batches overlap");
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    return allOk(messages);
  };
  const result = await pushAnnouncement({ announcement, targets: targets(1001), sender, log, now });
  assert.deepEqual(result, { targeted: 1001, reached: 1001, gone: [] });
  assert.deepEqual(batches.map((b) => b.length), [500, 500, 1]);
  const last = batches[2][0];
  assert.equal(tokenOf(last), "token-secret-1000");
  assert.equal(last.data?.notificationId, "1500");
  assert.equal(last.data?.receiver_id, "2000");
});

test("a batch that throws counts as not reached; the rest are still sent", async () => {
  let call = 0;
  const sender: FcmSender = async (messages) => {
    call++;
    if (call === 1) throw new Error("token-secret-0 transport blew up");
    return allOk(messages);
  };
  const result = await pushAnnouncement({ announcement, targets: targets(600), sender, log, now });
  assert.deepEqual(result, { targeted: 600, reached: 100, gone: [] });
  assert.equal(call, 2);
});

test("per-token failures are not reached; the log has counts and codes only, never tokens", async () => {
  const sender: FcmSender = async (messages): Promise<FcmBatchResult> => ({
    responses: messages.map((m, i) =>
      i === 0
        ? { success: false, error: { code: "messaging/registration-token-not-registered" } }
        : i === 1
          ? { success: false, error: { code: `weird code with ${tokenOf(m) ?? ""}` } }
          : { success: true },
    ),
  });
  const result = await pushAnnouncement({ announcement, targets: targets(4), sender, log, now });
  assert.deepEqual(result, { targeted: 4, reached: 2, gone: ["token-secret-0"] });
  const all = logged.join("\n");
  assert.doesNotMatch(all, /token-secret/);
  assert.match(all, /messaging\/registration-token-not-registered=1/);
  assert.match(all, /targeted=4 reached=2/);
});

test("a late batch (over its 10 s limit) counts as not reached and the next batch still goes", async () => {
  let call = 0;
  const sender: FcmSender = async (messages) => {
    call++;
    if (call === 1) return new Promise(() => {}); // never answers
    return allOk(messages);
  };
  const result = await pushAnnouncement({
    announcement,
    targets: targets(501),
    sender,
    log,
    now,
    limits: { batchMs: 20, totalMs: 1000 },
  });
  assert.deepEqual(result, { targeted: 501, reached: 1, gone: [] });
  assert.match(logged.join("\n"), /late=1/);
});

test("past the 60 s total, the remaining batches are not sent and count as not reached", async () => {
  // A stubbed clock: each batch "takes" 30 ms, so the test doesn't depend on timer timing under load.
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  let started = 0;
  const sender: FcmSender = async (messages) => {
    started++;
    clock += 30;
    return { responses: messages.map(() => ({ success: true })) };
  };
  try {
    const result = await pushAnnouncement({
      announcement,
      targets: targets(1500),
      sender,
      log,
      now,
      limits: { batchMs: 1000, totalMs: 45 },
    });
    // Batches 1 and 2 start inside the 45 ms; by then 60 ms have passed, so batch 3 never starts.
    assert.deepEqual(result, { targeted: 1500, reached: 1000, gone: [] });
    assert.equal(started, 2);
    assert.match(logged.join("\n"), /skipped=500/);
  } finally {
    Date.now = realNow;
  }
});

test("an answer with a missing response counts that token as not reached", async () => {
  const sender: FcmSender = async () => ({ responses: [{ success: true }] });
  assert.deepEqual(await pushAnnouncement({ announcement, targets: targets(3), sender, log, now }), {
    targeted: 3,
    reached: 1,
    gone: [],
  });
});

test("only not-registered and invalid-token answers mark a token gone", async () => {
  const codes = [
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
    "messaging/invalid-argument",
    "messaging/internal-error",
  ];
  const sender: FcmSender = async (messages) => ({
    responses: messages.map((_, i) => (codes[i] ? { success: false, error: { code: codes[i] } } : { success: true })),
  });
  const result = await pushAnnouncement({ announcement, targets: targets(5), sender, log, now });
  assert.deepEqual(result, { targeted: 5, reached: 1, gone: ["token-secret-0", "token-secret-1"] });
});
