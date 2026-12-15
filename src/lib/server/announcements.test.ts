import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { PushTarget } from "./announcement-push";
import type { FcmSender } from "./fcm-send";
import type { AnnouncementStore, Commit, StoredSend } from "./announcements";
import type { RunSql, Transact } from "./sql";

// 22.1 send, list and recipients (docs/features/22-announcements.md, Server). The action logic runs on
// a fake store and a fake FCM sender; the SQL store on a scripted runner (statements, order, bound
// values). The same SQL runs on Neon in announcements.db.test.ts (rolled back).

let mod: typeof import("./announcements");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./announcements");
});

const key = "6f1c2b0e-3a4d-4c8e-9f10-2b3c4d5e6f70";
const input = { requestKey: key, title: "  Office closed on Friday ", body: "Closed.\nChat stays open.\n" };
const stored = { title: "Office closed on Friday", body: "Closed.\nChat stays open." };
const targets: PushTarget[] = [
  { token: "tok-a", studentId: 11, notificationId: "501" },
  { token: "tok-b", studentId: 12, notificationId: "502" },
];

// ------------------------------------------------------------------ the action, on a fake store

let calls: string[];
let logged: string[];
let staff: { userId: number } | null;
let commit: () => Promise<Commit>;
let readTargets: () => Promise<PushTarget[]>;
let finish: () => Promise<boolean>;
let lookup: () => Promise<StoredSend | null>;
let removeGone: () => Promise<number>;
let sender: FcmSender | null;
let sent: number;

const store: AnnouncementStore = {
  async commit(arg) {
    calls.push(`commit ${JSON.stringify(arg)}`);
    return commit();
  },
  async lookup(arg) {
    calls.push(`lookup ${JSON.stringify(arg)}`);
    return lookup();
  },
  async pushTargets(id) {
    calls.push(`targets ${id}`);
    return readTargets();
  },
  async finish(arg) {
    calls.push(`finish ${JSON.stringify(arg)}`);
    return finish();
  },
  async removeGoneTokens(tokens) {
    calls.push(`remove ${JSON.stringify(tokens)}`);
    return removeGone();
  },
};

const actions = () =>
  mod.createAnnouncementActions({
    getStaff: async () => {
      calls.push("getStaff");
      return staff;
    },
    store,
    sender: () => sender,
    log: (line) => logged.push(line),
  });

beforeEach(() => {
  calls = [];
  logged = [];
  staff = { userId: 7 };
  commit = async () => ({ kind: "new", id: "4", recipients: 16 });
  readTargets = async () => targets;
  finish = async () => true;
  lookup = async () => null;
  removeGone = async () => 1;
  sent = 0;
  sender = async (messages) => {
    sent += messages.length;
    return { responses: messages.map(() => ({ success: true })) };
  };
});

test("no staff session (a student's included): UNAUTHORIZED before validating or writing", async () => {
  staff = null;
  assert.deepEqual(await actions().sendAnnouncement(input), { error: "UNAUTHORIZED" });
  assert.deepEqual(await actions().sendAnnouncement({}), { error: "UNAUTHORIZED" });
  assert.deepEqual(calls, ["getStaff", "getStaff"]);
});

test("invalid input: INVALID after the staff check, nothing written", async () => {
  for (const bad of [
    { ...input, title: " " },
    { ...input, title: "a".repeat(81) },
    { ...input, body: "b".repeat(1001) },
    { ...input, requestKey: "nope" },
    { ...input, sentBy: 1 },
    null,
  ]) {
    calls = [];
    assert.deepEqual(await actions().sendAnnouncement(bad), { error: "INVALID" }, JSON.stringify(bad));
    assert.deepEqual(calls, ["getStaff"]);
  }
});

test("a new send: trimmed text and the session's staff id are committed, then pushed and finished", async () => {
  const result = await actions().sendAnnouncement(input);
  assert.deepEqual(result, { id: "4", recipients: 16, phonesTargeted: 2, phonesReached: 2 });
  assert.deepEqual(calls, [
    "getStaff",
    `commit ${JSON.stringify({ staffId: 7, requestKey: key, ...stored })}`,
    "targets 4",
    `finish ${JSON.stringify({ id: "4", targeted: 2, reached: 2 })}`,
  ]);
  assert.equal(sent, 2);
});

test("dead tokens are deleted after the push; a failed delete is logged and changes nothing else", async () => {
  sender = async (messages) => ({
    responses: messages.map((_, i) =>
      i === 0 ? { success: false, error: { code: "messaging/registration-token-not-registered" } } : { success: true },
    ),
  });
  assert.deepEqual(await actions().sendAnnouncement(input), { id: "4", recipients: 16, phonesTargeted: 2, phonesReached: 1 });
  assert.deepEqual(calls.slice(-2), [
    `remove ${JSON.stringify(["tok-a"])}`,
    `finish ${JSON.stringify({ id: "4", targeted: 2, reached: 1 })}`,
  ]);
  assert.ok(logged.includes("announcements.tokens_removed id=4 n=1"));

  calls = [];
  removeGone = async () => {
    throw new Error("db down tok-a");
  };
  assert.deepEqual(await actions().sendAnnouncement(input), { id: "4", recipients: 16, phonesTargeted: 2, phonesReached: 1 });
  assert.ok(logged.includes("announcements.tokens_remove_failed id=4"));
  assert.doesNotMatch(logged.join("\n"), /tok-a/);
});

test("no Firebase key: rows written, targeted = tokens, reached 0, the fixed log line only", async () => {
  sender = null;
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: 2,
    phonesReached: 0,
  });
  assert.ok(logged.includes("announcement push: no Firebase key"));
  assert.doesNotMatch(logged.join("\n"), /tok-|Office|Closed/);
});

test("an error before the commit: FAILED, nothing pushed, the log names no text", async () => {
  commit = async () => {
    throw Object.assign(new Error('insert "Office closed on Friday" refused'), { code: "P0001" });
  };
  assert.deepEqual(await actions().sendAnnouncement(input), { error: "FAILED" });
  assert.equal(sent, 0);
  assert.ok(!calls.some((c) => c.startsWith("targets")));
  assert.deepEqual(logged, ["announcements.send_failed by=7 code=P0001"]);
  assert.ok(calls.includes(`lookup ${JSON.stringify({ staffId: 7, requestKey: key })}`));
});

const lostAck = () => {
  commit = async () => {
    throw Object.assign(new Error("connection closed"), { code: "P1017" });
  };
};

test("commit throws but it landed (lost ack): the key's row for this sender gives the stored result", async () => {
  lostAck();
  lookup = async () => ({ id: "4", ...stored, recipients: 16, phonesTargeted: null, phonesReached: null });
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: null,
    phonesReached: null,
  });
  assert.equal(sent, 0);
  assert.ok(!calls.some((c) => c.startsWith("targets") || c.startsWith("finish")));
});

test("commit throws but a row with other text holds the key: ALREADY_SENT", async () => {
  lostAck();
  lookup = async () => ({ id: "4", title: stored.title, body: "older text", recipients: 16, phonesTargeted: 3, phonesReached: 3 });
  assert.deepEqual(await actions().sendAnnouncement(input), { error: "ALREADY_SENT", id: "4" });
});

test("commit throws and the lookup fails too: FAILED", async () => {
  lostAck();
  lookup = async () => {
    throw new Error("still down");
  };
  assert.deepEqual(await actions().sendAnnouncement(input), { error: "FAILED" });
});

test("replay, same staff and text: the stored result, no second push", async () => {
  commit = async () => ({ kind: "replay", id: "4", recipients: 16, phonesTargeted: 3, phonesReached: 3 });
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: 3,
    phonesReached: 3,
  });
  commit = async () => ({ kind: "replay", id: "4", recipients: 16, phonesTargeted: null, phonesReached: null });
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: null,
    phonesReached: null,
  });
  assert.equal(sent, 0);
  assert.ok(!calls.some((c) => c.startsWith("targets") || c.startsWith("finish")));
});

test("replay with changed text: ALREADY_SENT with the id; another staff member's key: INVALID", async () => {
  commit = async () => ({ kind: "changed", id: "4" });
  assert.deepEqual(await actions().sendAnnouncement(input), { error: "ALREADY_SENT", id: "4" });
  commit = async () => ({ kind: "foreign" });
  assert.deepEqual(await actions().sendAnnouncement(input), { error: "INVALID" });
  assert.equal(sent, 0);
});

test("after the commit nothing is an error: a failed token read leaves the send open (null counts)", async () => {
  readTargets = async () => {
    throw new Error("connection reset");
  };
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: null,
    phonesReached: null,
  });
  assert.ok(!calls.some((c) => c.startsWith("finish")));
  assert.deepEqual(logged, ["announcements.targets_failed id=4"]);
});

test("after the commit: a failed or refused finish returns null counts (the list shows the stored state)", async () => {
  finish = async () => {
    throw new Error("connection reset");
  };
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: null,
    phonesReached: null,
  });
  assert.ok(logged.includes("announcements.finish_failed id=4"));
  finish = async () => false;
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: null,
    phonesReached: null,
  });
});

test("after the commit: a sender that throws outside sendEach still finishes with 0 reached", async () => {
  sender = async () => {
    throw new Error("tok-a credential failure");
  };
  assert.deepEqual(await actions().sendAnnouncement(input), {
    id: "4",
    recipients: 16,
    phonesTargeted: 2,
    phonesReached: 0,
  });
  assert.doesNotMatch(logged.join("\n"), /tok-a/);
});

// ------------------------------------------------------------------ SQL the rolled-back DB test can't see

type Statement = { text: string; values: unknown[] };
type Rule = [RegExp, unknown[] | (() => unknown[])];
let statements: Statement[];
let rules: Rule[];
const run: RunSql = async (query) => {
  statements.push({ text: query.text, values: query.values });
  const rule = rules.find(([pattern]) => pattern.test(query.text));
  if (!rule) return [];
  return typeof rule[1] === "function" ? rule[1]() : rule[1];
};
const transact: Transact = (fn) => fn(run);

beforeEach(() => {
  statements = [];
  rules = [];
});

test("SQL: a racing same-key send waits on the unique key and does nothing; the app's store sends to every active student", async () => {
  rules = [
    [/INSERT INTO announcements/, [{ id: "4" }]],
    [/INSERT INTO notifications/, [{ n: 16 }]],
    [/UPDATE announcements SET recipients/, [{ id: "4" }]],
  ];
  await mod.createAnnouncementStore(transact, run).commit({ staffId: 7, requestKey: key, ...stored });
  assert.match(statements[0].text, /ON CONFLICT \(request_key\) DO NOTHING/);
  // No test-only student filter outside the DB test.
  assert.doesNotMatch(statements[1].text, /ANY\(/);
});

test("SQL: session expiry compares the zone-less expiresAt with UTC now (a UTC database hides a slip)", async () => {
  await mod.createAnnouncementStore(transact, run).pushTargets("4");
  assert.match(statements[0].text, /s\."expiresAt" > \(now\(\) AT TIME ZONE 'UTC'\)/);
});

test("SQL: dead tokens are deleted by exact token, one statement", async () => {
  rules = [[/DELETE FROM device_tokens/, [{ id: "85" }]]];
  assert.equal(await mod.createAnnouncementStore(transact, run).removeGoneTokens(["tok-a"]), 1);
  assert.match(statements[0].text, /DELETE FROM device_tokens WHERE token = ANY\(\$1::text\[\]\)/);
  assert.deepEqual(statements[0].values, [["tok-a"]]);
});

// ------------------------------------------------------------------ reads

test("status: done once finished; sending under 2 minutes; unfinished from 2 minutes", () => {
  const sentAt = new Date("2026-12-12T03:00:00Z");
  const at = (s: number) => new Date(sentAt.getTime() + s * 1000);
  assert.equal(mod.announcementStatus(sentAt, at(2), at(500)), "done");
  assert.equal(mod.announcementStatus(sentAt, null, at(0)), "sending");
  assert.equal(mod.announcementStatus(sentAt, null, at(119)), "sending");
  assert.equal(mod.announcementStatus(sentAt, null, at(120)), "unfinished");
});

test("list: newest first, 20 a page, status from the database clock, ISO times", async () => {
  rules = [
    [/count\(\*\)/, [{ total: 23, now: new Date("2026-12-12T03:05:00Z") }]],
    [
      /ORDER BY a\.created_at DESC, a\.id DESC/,
      [
        {
          id: "5",
          title: "B",
          body: "b",
          sentByName: "Thiha",
          sentAt: new Date("2026-12-12T03:04:00Z"),
          recipients: 16,
          phonesTargeted: null,
          phonesReached: null,
          finishedAt: null,
        },
        {
          id: "4",
          title: "Office closed on Friday",
          body: "Our Yangon office is closed on Friday 19 December. Chat stays open.",
          sentByName: "Thiha",
          sentAt: new Date("2026-12-12T03:00:00Z"),
          recipients: 16,
          phonesTargeted: 3,
          phonesReached: 3,
          finishedAt: new Date("2026-12-12T03:00:02Z"),
        },
      ],
    ],
  ];
  const page = await mod.listAnnouncements({ page: 2 }, run);
  assert.deepEqual(page, {
    total: 23,
    items: [
      {
        id: "5",
        title: "B",
        body: "b",
        sentByName: "Thiha",
        sentAt: "2026-12-12T03:04:00.000Z",
        recipients: 16,
        phonesTargeted: null,
        phonesReached: null,
        finishedAt: null,
        status: "sending",
      },
      {
        id: "4",
        title: "Office closed on Friday",
        body: "Our Yangon office is closed on Friday 19 December. Chat stays open.",
        sentByName: "Thiha",
        sentAt: "2026-12-12T03:00:00.000Z",
        recipients: 16,
        phonesTargeted: 3,
        phonesReached: 3,
        finishedAt: "2026-12-12T03:00:02.000Z",
        status: "done",
      },
    ],
  });
  assert.match(statements[1].text, /LIMIT \$1 OFFSET \$2/);
  assert.deepEqual(statements[1].values, [20, 20]);
  assert.doesNotMatch(statements[1].text, /request_key/);
});

test("list: no rows skips the page query", async () => {
  rules = [[/count\(\*\)/, [{ total: 0, now: new Date() }]]];
  assert.deepEqual(await mod.listAnnouncements({ page: 1 }, run), { total: 0, items: [] });
  assert.equal(statements.length, 1);
});

test("recipients: active students now", async () => {
  rules = [[/count\(\*\)/, [{ count: 16 }]]];
  assert.deepEqual(await mod.countRecipients(run), { count: 16 });
  assert.match(statements[0].text, /role = 'student' AND "deactivatedAt" IS NULL/);
});
