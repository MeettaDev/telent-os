import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { FcmSender, PushTarget } from "./announcement-push";
import type { AnnouncementStore, Commit } from "./announcements";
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
let sender: FcmSender | null;
let sent: number;

const store: AnnouncementStore = {
  async commit(arg) {
    calls.push(`commit ${JSON.stringify(arg)}`);
    return commit();
  },
  async pushTargets(id) {
    calls.push(`targets ${id}`);
    return readTargets();
  },
  async finish(arg) {
    calls.push(`finish ${JSON.stringify(arg)}`);
    return finish();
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

// ------------------------------------------------------------------ the SQL store, scripted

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
const sqlStore = () => mod.createAnnouncementStore(transact, run);
const commitArg = { staffId: 7, requestKey: key, ...stored };

beforeEach(() => {
  statements = [];
  rules = [];
});

test("the send transaction has an explicit 15 s timeout", () => {
  assert.equal(mod.SEND_TRANSACTION.timeout, 15_000);
});

test("store commit, new: insert (conflict on request_key does nothing), notifications for active students, then recipients", async () => {
  rules = [
    [/INSERT INTO announcements/, [{ id: "4" }]],
    [/INSERT INTO notifications/, [{ n: 16 }]],
    [/UPDATE announcements SET recipients/, [{ id: "4" }]],
  ];
  assert.deepEqual(await sqlStore().commit(commitArg), { kind: "new", id: "4", recipients: 16 });
  const [insert, notify, update] = statements;
  assert.equal(statements.length, 3);
  assert.match(insert.text, /ON CONFLICT \(request_key\) DO NOTHING RETURNING id/);
  assert.deepEqual(insert.values, [key, stored.title, stored.body, 7]);
  assert.match(notify.text, /role = 'student' AND u\."deactivatedAt" IS NULL/);
  assert.match(notify.text, /'announcement'/);
  assert.match(notify.text, /jsonb_build_object\('announcementId', \$\d+::bigint\)/);
  assert.match(notify.text, /jsonb_build_object\('kind', 'announcement', 'id', \$\d+::text\)/);
  assert.match(notify.text, /true/);
  assert.ok(notify.values.includes("announcement-4"));
  assert.ok(notify.values.includes(7));
  assert.match(update.text, /recipients = \$1::int/);
  assert.deepEqual(update.values.slice(0, 2), [16, "4"]);
});

const existing = (over: object = {}) => [
  {
    id: "4",
    sentBy: 7,
    ...stored,
    recipients: 16,
    phonesTargeted: 3,
    phonesReached: 2,
    ...over,
  },
];

test("store commit, key already used: same staff and text → replay with the stored counts", async () => {
  rules = [[/FROM announcements WHERE request_key/, existing()]];
  assert.deepEqual(await sqlStore().commit(commitArg), {
    kind: "replay",
    id: "4",
    recipients: 16,
    phonesTargeted: 3,
    phonesReached: 2,
  });
  assert.ok(!statements.some((s) => /INSERT INTO notifications/.test(s.text)));
});

test("store commit, key already used: changed text → changed; another sender → foreign", async () => {
  rules = [[/FROM announcements WHERE request_key/, existing({ body: "Something else" })]];
  assert.deepEqual(await sqlStore().commit(commitArg), { kind: "changed", id: "4" });
  rules = [[/FROM announcements WHERE request_key/, existing({ title: "Other" })]];
  assert.deepEqual(await sqlStore().commit(commitArg), { kind: "changed", id: "4" });
  rules = [[/FROM announcements WHERE request_key/, existing({ sentBy: 8 })]];
  assert.deepEqual(await sqlStore().commit(commitArg), { kind: "foreign" });
});

test("store commit: a refused insert (trigger, CHECK) throws so the transaction rolls back", async () => {
  rules = [
    [/INSERT INTO announcements/, [{ id: "4" }]],
    [
      /INSERT INTO notifications/,
      () => {
        throw Object.assign(new Error("notifications: inactive student"), { code: "P0001" });
      },
    ],
  ];
  await assert.rejects(sqlStore().commit(commitArg), /inactive student/);
  assert.ok(!statements.some((s) => /UPDATE announcements/.test(s.text)));
});

test("store pushTargets: the documented join, minus switched-off students, paired by student and dedupe key", async () => {
  rules = [[/FROM device_tokens/, [{ token: "tok-a", studentId: 11, notificationId: "501" }]]];
  assert.deepEqual(await sqlStore().pushTargets("4"), [{ token: "tok-a", studentId: 11, notificationId: "501" }]);
  const [{ text, values }] = statements;
  assert.match(text, /JOIN sessions s ON s\.id = t\.session_id AND s\."userId" = t\.user_id/);
  assert.match(text, /s\."expiresAt" > \(now\(\) AT TIME ZONE 'UTC'\)/);
  assert.match(text, /n\.student_id = t\.user_id AND n\.audience = 'student' AND n\.dedupe_key = \$1/);
  assert.match(text, /notify_announcements IS DISTINCT FROM false/);
  assert.deepEqual(values, ["announcement-4"]);
});

test("store finish: sets the result once (only while still open); false when nothing matched", async () => {
  rules = [[/UPDATE announcements/, [{ id: "4" }]]];
  assert.equal(await sqlStore().finish({ id: "4", targeted: 3, reached: 2 }), true);
  assert.match(statements[0].text, /send_finished_at = now\(\)/);
  assert.match(statements[0].text, /send_finished_at IS NULL/);
  assert.deepEqual(statements[0].values, [3, 2, "4"]);
  rules = [];
  assert.equal(await sqlStore().finish({ id: "4", targeted: 3, reached: 2 }), false);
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

test("routes: 401 JSON with no staff session, before any read; no-store; bad page falls back to 1", async () => {
  let reads = 0;
  const deny = async () => null;
  const list = async (q: { page: number }) => {
    reads++;
    return { total: 0, items: [], q };
  };
  const count = async () => {
    reads++;
    return { count: 1 };
  };
  for (const res of [
    await mod.announcementsResponse(new URLSearchParams("page=2"), { getStaff: deny, list }),
    await mod.recipientsResponse({ getStaff: deny, count }),
  ]) {
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "unauthorized" });
  }
  assert.equal(reads, 0);
  const ok = await mod.announcementsResponse(new URLSearchParams("page=abc"), {
    getStaff: async () => ({ userId: 7 }),
    list,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await ok.json(), { total: 0, items: [], q: { page: 1 } });
  const rec = await mod.recipientsResponse({ getStaff: async () => ({ userId: 7 }), count });
  assert.deepEqual(await rec.json(), { count: 1 });
});
