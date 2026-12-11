import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { dashboardSchema, type Dashboard } from "@/features/dashboard/types";
import type { InboxThread } from "@/features/inbox/types";
import { testEnv } from "./auth-test-utils";
import type { ChatMessage } from "./chat";
import type { DashboardReader } from "./dashboard";
import type { StudentReader } from "./students";

let dashboardResponse: typeof import("./dashboard").dashboardResponse;
let readThreadRows: typeof import("./inbox").readThreadRows;

before(async () => {
  Object.assign(process.env, testEnv);
  ({ dashboardResponse } = await import("./dashboard"));
  ({ readThreadRows } = await import("./inbox"));
});

const journey = (overrides: Record<string, unknown> = {}) => ({
  journeyId: "j-1",
  revision: 4,
  turn: "meetta",
  ownerId: 7,
  ownerName: "Hnin",
  ...overrides,
});

// As the reader's SQL returns rows: Yangon days already "YYYY-MM-DD", timestamps as Date.
const sqlRows = () => [
  { kind: "noNextAction", studentId: 33, studentName: "Aung Min", dueDay: null, at: null, ...journey({ ownerId: null, ownerName: null }), customAction: "Call", nextCheck: "2026-12-06" },
  { kind: "plan", studentId: 95, studentName: "UAT 02.6 Test", dueDay: "2026-12-03", at: new Date("2026-12-01T03:30:00Z"), ...journey() },
  {
    kind: "review", studentId: 52, studentName: "Ma Su", dueDay: "2026-12-10", at: new Date("2026-12-08T01:00:00Z"), ...journey(),
    count: 3,
    oldest: { stepKey: "legalized-papers:stage-notary", stepTitle: { en: "Notary for {{school}}", mm: null }, taskTitle: { en: "Legalized papers", mm: "မ" } },
    school: "Seoul Uni", course: null, level: null, programMinTopik: null, routeMinTopik: null,
  },
  { kind: "consultation", studentId: 60, studentName: "Thiri", dueDay: "2026-12-09", at: new Date("2026-12-09T04:00:00Z"), ...journey(), bookingId: "b-60", mode: "office", purpose: "interview_practice" },
  { kind: "consultation", studentId: 61, studentName: "Thiri 2", dueDay: "2026-12-08", at: new Date("2026-12-08T07:30:00Z"), ...journey(), bookingId: "b-61", mode: "online", purpose: "consultation" },
  { kind: "outcome", studentId: 41, studentName: "Ko Min", dueDay: "2026-12-07", at: new Date("2026-12-07T04:30:00Z"), ...journey(), bookingId: "b-41", mode: "online", purpose: "consultation" },
  { kind: "changeRequest", studentId: 70, studentName: "Hsu", dueDay: "2026-12-08", at: new Date("2026-12-06T09:00:00Z"), ...journey() },
  { kind: "review", studentId: 53, studentName: "Ko Ko", dueDay: "2026-12-12", at: new Date("2026-12-10T01:00:00Z"), ...journey(),
    count: 1, oldest: { stepKey: "passport-copy:upload", stepTitle: { en: "Upload", mm: "" }, taskTitle: { en: "Passport", mm: "" } },
    school: null, course: null, level: null, programMinTopik: null, routeMinTopik: null },
];

const thread = (studentId: number, text: string, at: string, waiting = true, unread = 0): InboxThread => ({
  studentId,
  channelId: `student-${studentId}`,
  name: `S${studentId}`,
  image: null,
  lastMessage: { text, at, fromStudent: waiting, attachments: { images: 0, files: 0, firstFileName: null } },
  waiting,
  ownerId: null,
  unread,
});

let calls: string[];
let staff: { userId: number } | null;
let logged: string[];

const reader: DashboardReader = {
  async days() {
    calls.push("days");
    return { today: "2026-12-08", tomorrow: "2026-12-09" };
  },
  async rows(today) {
    calls.push(`rows:${today}`);
    return sqlRows();
  },
  async chatFacts(threads) {
    calls.push(`chatFacts:${threads.map((t) => t.studentId).join(",")}`);
    return threads.map((t) =>
      t.studentId === 88
        ? { studentId: 88, dueDay: "2026-12-08", journeyId: null, revision: null, turn: null, ownerId: null, ownerName: null }
        : { studentId: t.studentId, dueDay: "2026-12-07", ...journey({ journeyId: "j-89" }) },
    );
  },
  async consultationsToday() {
    calls.push("consultationsToday");
    return 2;
  },
};

const totals = { students: 40, review: 2, plans: 2, attention: 1 };
const students: StudentReader = {
  async list(range) {
    calls.push(`list:${JSON.stringify(range)}`);
    const total = range.review ? totals.review : range.plans ? totals.plans : range.attention ? totals.attention : totals.students;
    return { rows: [], total };
  },
};

// Every active student's row for the session user; only the Waiting ones become chat rows.
const threadsNow = async () => [
  thread(88, "hi\nsecond line", "2026-12-08T02:30:00.000Z", true, 3),
  thread(89, "  hello  ", "2026-12-07T05:00:00.000Z", true, 1),
  // Answered, but the session user hasn't read the student's earlier messages.
  thread(90, "thanks", "2026-12-08T01:00:00.000Z", false, 2),
];

const read = async (overrides: Partial<Parameters<typeof dashboardResponse>[0]> = {}) => {
  const response = await dashboardResponse({
    getStaff: async () => staff,
    reader,
    students,
    threads: threadsNow,
    logError: (line) => logged.push(line),
    ...overrides,
  });
  return response;
};
const body = async (overrides: Partial<Parameters<typeof dashboardResponse>[0]> = {}): Promise<Dashboard> =>
  dashboardSchema.parse(await (await read(overrides)).json());

beforeEach(() => {
  calls = [];
  logged = [];
  staff = { userId: 7 };
});

test("non-staff get 401 JSON without reading", async () => {
  staff = null;
  let waited = false;
  const response = await read({ threads: async () => ((waited = true), []) });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, []);
  assert.equal(waited, false);
});

test("answers the contract with no-store", async () => {
  const response = await read();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  dashboardSchema.parse(await response.json());
});

test("rows land in their group by the server's Yangon day and sort by group, due day, then time", async () => {
  const { today, rows } = await body();
  assert.equal(today, "2026-12-08");
  assert.deepEqual(
    rows.map((r) => [r.group, r.key]),
    [
      ["overdue", "plan:95"], // due 12-03
      ["overdue", "outcome:41:b-41"], // due 12-07, 04:30
      ["overdue", "chat:89"], // due 12-07, 05:00
      ["today", "changeRequest:70"], // 12-06 09:00
      ["today", "chat:88"], // 12-08 02:30
      ["today", "consultation:61:b-61"], // 12-08 07:30
      ["tomorrow", "consultation:60:b-60"],
      ["later", "review:52"],
      ["later", "review:53"],
      ["noNextAction", "noNextAction:33"],
    ],
  );
});

test("counts reuse the Students list filters and the Consultations count; queue counts only overdue, today and no-next-action rows", async () => {
  const { counts, rows } = await body();
  assert.deepEqual(counts, {
    reviews: 2,
    chatReplies: 2,
    inboxUnread: 6,
    consultations: 2,
    plans: 2,
    noNextAction: 1,
    queue: rows.filter((r) => r.group === "overdue" || r.group === "today" || r.group === "noNextAction").length,
    students: 40,
  });
  const ranges = calls.filter((c) => c.startsWith("list:")).map((c) => JSON.parse(c.slice(5)));
  // The same reader ranges /students, ?review=waiting, ?plans=1 and ?attention=1 send (everyone).
  const base = { offset: 0, limit: 0, q: undefined, turn: undefined, attention: false, changes: false, review: false, owner: undefined };
  const strip = (r: object) => JSON.parse(JSON.stringify(r));
  assert.deepEqual(ranges, [
    strip(base),
    strip({ ...base, review: true }),
    strip({ ...base, plans: true }),
    strip({ ...base, attention: true }),
  ]);
});

test("each row carries its student, journey and only its own detail", async () => {
  const { rows } = await body();
  const byKey = new Map(rows.map((r) => [r.key, r]));
  assert.deepEqual(byKey.get("review:52"), {
    kind: "review",
    key: "review:52",
    group: "later",
    dueDay: "2026-12-10",
    at: "2026-12-08T01:00:00.000Z",
    student: { id: 52, name: "Ma Su" },
    journey: { id: "j-1", revision: 4, turn: "meetta", owner: { id: 7, name: "Hnin" } },
    // Placeholders filled like the review page; an empty Myanmar stays empty (the UI shows English).
    detail: {
      count: 3,
      documentId: "legalized-papers",
      stepTitle: { en: "Notary for Seoul Uni", mm: "" },
      taskTitle: { en: "Legalized papers", mm: "မ" },
    },
  });
  assert.deepEqual(byKey.get("consultation:60:b-60")?.detail, { mode: "office", purpose: "interview_practice" });
  assert.deepEqual(byKey.get("outcome:41:b-41")?.detail, { mode: "online", purpose: "consultation" });
  assert.deepEqual(byKey.get("noNextAction:33")?.detail, { customAction: "Call", nextCheck: "2026-12-06" });
  assert.equal(byKey.get("noNextAction:33")?.journey?.owner, null);
  assert.deepEqual(byKey.get("plan:95")?.detail, {});
  assert.deepEqual(byKey.get("changeRequest:70")?.detail, {});
});

test("chat rows: first line of the student's last message; no journey for a student who wrote before onboarding", async () => {
  const { rows } = await body();
  const chat88 = rows.find((r) => r.key === "chat:88");
  const chat89 = rows.find((r) => r.key === "chat:89");
  assert.deepEqual(chat88, {
    kind: "chat",
    key: "chat:88",
    group: "today",
    dueDay: "2026-12-08",
    at: "2026-12-08T02:30:00.000Z",
    student: { id: 88, name: "S88" },
    journey: null,
    detail: { text: "hi" },
  });
  assert.equal(chat89?.detail.text, "hello");
  assert.equal(chat89?.journey?.id, "j-89");
  // The Yangon day the student wrote comes from SQL, for the waiting threads only.
  assert.ok(calls.includes("chatFacts:88,89"));
});

test("Stream failing: still answers, chatReplies null and no chat rows", async () => {
  const { counts, rows } = await body({ threads: async () => Promise.reject(new Error("stream down")) });
  assert.equal(counts.chatReplies, null);
  assert.equal(counts.inboxUnread, null);
  assert.equal(rows.some((r) => r.kind === "chat"), false);
  assert.equal(counts.queue, rows.filter((r) => r.group === "overdue" || r.group === "today" || r.group === "noNextAction").length);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^dashboard\.chat_failed by=7/);
  assert.ok(!calls.some((c) => c.startsWith("chatFacts")));
});

test("Stream slower than the limit counts as a failure", async () => {
  const started = Date.now();
  const { counts, rows } = await body({ threads: () => new Promise(() => {}), timeoutMs: 20 });
  assert.ok(Date.now() - started < 1000);
  assert.equal(counts.chatReplies, null);
  assert.equal(counts.inboxUnread, null);
  assert.equal(rows.some((r) => r.kind === "chat"), false);
  assert.equal(logged.length, 1);
});

test("the chat facts read failing: still answers, chatReplies null and no chat rows, inboxUnread kept", async () => {
  const { counts, rows } = await body({
    reader: { ...reader, chatFacts: async () => Promise.reject(new Error("db down")) },
  });
  assert.equal(counts.chatReplies, null);
  // Only Stream failing hides the unread total; a Neon failure here does not.
  assert.equal(counts.inboxUnread, 6);
  assert.equal(rows.some((r) => r.kind === "chat"), false);
  assert.equal(counts.queue, rows.filter((r) => r.group === "overdue" || r.group === "today" || r.group === "noNextAction").length);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^dashboard\.chat_failed by=7/);
});

test("any other read failing is logged by name and code, then rethrown", async () => {
  const errors: unknown[] = [];
  const failure = Object.assign(new Error("secret detail"), { code: "P1001" });
  await assert.rejects(
    dashboardResponse({
      getStaff: async () => staff,
      reader: { ...reader, rows: async () => Promise.reject(failure) },
      students,
      threads: threadsNow,
      logError: (line, error) => {
        logged.push(line);
        errors.push(error);
      },
    }),
    failure,
  );
  assert.deepEqual(logged, ["dashboard.read_failed by=7"]);
  assert.equal(errors[0], failure);
});

test("today is read once: rows are read against the day days() gave", async () => {
  await body();
  assert.equal(calls.filter((c) => c === "days").length, 1);
  assert.ok(calls.includes("rows:2026-12-08"));
  assert.ok(calls.indexOf("days") < calls.indexOf("rows:2026-12-08"));
});

test("a dated row without a day is Overdue, never No next action; a booking row may have no active journey", async () => {
  const { rows } = await body({
    reader: {
      ...reader,
      rows: async () => [
        { ...sqlRows()[1], dueDay: null, at: null },
        { ...sqlRows()[5], journeyId: null, revision: null, turn: null, ownerId: null, ownerName: null },
      ],
    },
  });
  assert.equal(rows.find((r) => r.kind === "plan")?.group, "overdue");
  assert.equal(rows.find((r) => r.kind === "outcome")?.journey, null);
});

test("no waiting threads: chatReplies 0 and no chat lookup; inboxUnread still sums every thread", async () => {
  const { counts } = await body({ threads: async () => [thread(90, "thanks", "2026-12-08T01:00:00.000Z", false, 2)] });
  assert.equal(counts.chatReplies, 0);
  assert.equal(counts.inboxUnread, 2);
  assert.ok(!calls.some((c) => c.startsWith("chatFacts")));
});

test("the waiting read is the Inbox's: readThreadRows marks a thread waiting when the student wrote last", async () => {
  const msg = (userId: string, at: number): ChatMessage => ({
    id: `m${at}`, text: "x", userId, at, deleted: false, event: false,
    attachments: { images: 0, files: 0, firstFileName: null },
  });
  const rows = await readThreadRows(
    [{ id: 5, name: "A", ownerId: null }, { id: 6, name: "B", ownerId: 7 }],
    7,
    async () => [
      { channelId: "student-5", messages: [msg("5", 2000)], reads: {} },
      { channelId: "student-6", messages: [msg("7", 3000), msg("6", 1000)], reads: {} },
    ],
  );
  assert.deepEqual(rows.map((r) => [r.studentId, r.waiting]), [[5, true], [6, false]]);
});
