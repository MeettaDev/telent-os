import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ChannelThread, ChatMessage } from "./chat";
import type { InboxStudent } from "./inbox";
import { inboxThreadsPageSchema as threadsPageSchema } from "@/features/inbox/types";

// GET /api/inbox/threads (13.1): Neon students left-joined with Stream channels, filtered and
// paged on the server. Stream and Neon are fakes here.
let mod: typeof import("./inbox");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox");
});

const ME = 1;
let staff: { userId: number } | null;
let students: InboxStudent[];
let channels: ChannelThread[];
let searched: string[];
let threadCalls: { ids: string[]; viewer: number }[];

const t0 = Date.parse("2026-12-03T08:00:00.000Z");
const none = { images: 0, files: 0, firstFileName: null };
const msg = (
  userId: string,
  minutes: number,
  text = `m${minutes}`,
  deleted = false,
  attachments: ChatMessage["attachments"] = none,
): ChatMessage => ({
  id: `${userId}-${minutes}`,
  userId,
  text,
  at: t0 + minutes * 60_000,
  deleted,
  attachments,
  event: false,
});
// Newest first, as the gateway returns them.
const channel = (studentId: number, ...messages: ChatMessage[]): ChannelThread => ({
  channelId: `student-${studentId}`,
  messages: [...messages].sort((a, b) => b.at - a.at),
  reads: {},
});

beforeEach(() => {
  staff = { userId: ME };
  searched = [];
  threadCalls = [];
  students = [
    { id: 10, name: "Nang Mya", ownerId: ME },
    { id: 11, name: "Ko Aung", ownerId: 2 },
    { id: 12, name: "Su Su", ownerId: null },
    { id: 13, name: "No Channel", ownerId: ME },
    { id: 14, name: "Welcome Only", ownerId: null },
  ];
  channels = [
    // Student wrote last: Waiting.
    channel(10, msg("meetta", 0), msg("10", 5, "Can I join from my phone?")),
    // Staff replied last: not Waiting.
    channel(11, msg("11", 1), msg("2", 3, "Yes")),
    // Staff reply deleted: back to Waiting, last message is the student's.
    channel(12, msg("12", 2, "hello"), msg("1", 4, "wrong student", true)),
    // Only the system welcome.
    channel(14, msg("meetta", 6, "Welcome")),
  ];
});

const deps = () => ({
  getStaff: async () => staff,
  students: async (q: string) => {
    searched.push(q);
    return students.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));
  },
  threads: async (ids: string[], viewer: number) => {
    threadCalls.push({ ids, viewer });
    return channels.filter((c) => ids.includes(c.channelId));
  },
});

async function get(query = "") {
  const response = await mod.inboxThreadsResponse(new URLSearchParams(query), deps());
  return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
}

const ids = (body: { threads: { studentId: number }[] }) => body.threads.map((row) => row.studentId);

test("signed out: 401 JSON, nothing read", async () => {
  staff = null;
  const { status, cache, body } = await get();
  assert.equal(status, 401);
  assert.equal(cache, "no-store");
  assert.deepEqual(body, { error: "unauthorized" });
  assert.deepEqual(searched, []);
  assert.deepEqual(threadCalls, []);
});

test("bad params are a 400", async () => {
  for (const query of ["filter=nope", "cursor=%%%", "cursor=abc", `q=${"x".repeat(101)}`, "q=%00"]) {
    assert.equal((await get(query)).status, 400, query);
  }
});

test("Waiting is the default: the newest non-deleted message is the student's; staff and meetta never count", async () => {
  const { status, cache, body } = await get();
  assert.equal(status, 200);
  assert.equal(cache, "no-store");
  assert.deepEqual(ids(body), [10, 12]);
  assert.equal(body.waitingCount, 2);
  assert.equal(body.nextCursor, null);
  assert.deepEqual(body.threads[0], {
    studentId: 10,
    channelId: "student-10",
    name: "Nang Mya",
    image: null,
    lastMessage: {
      text: "Can I join from my phone?",
      at: new Date(t0 + 5 * 60_000).toISOString(),
      fromStudent: true,
      attachments: none,
    },
    waiting: true,
    ownerId: ME,
    unread: 1,
  });
  // A deleted staff reply is skipped: the thread shows the student's message and is Waiting again.
  assert.deepEqual(body.threads[1].lastMessage, {
    text: "hello",
    at: new Date(t0 + 2 * 60_000).toISOString(),
    fromStudent: true,
    attachments: none,
  });
  assert.deepEqual(threadCalls, [{ ids: ["student-10", "student-11", "student-12", "student-13", "student-14"], viewer: ME }]);
});

test("a staff action card (13.4) previews as 📎 <title> and never makes Waiting", async () => {
  const card: ChatMessage = { ...msg("2", 9, "Please add the back side too"), actionPreview: "📎 Father's NRC" };
  channels = [channel(10, msg("10", 5, "Can I join from my phone?"), card)];
  const res = await mod.inboxThreadsResponse(new URLSearchParams("filter=all"), deps());
  const row = (await res.json()).threads.find((r: { studentId: number }) => r.studentId === 10);
  assert.equal(row.lastMessage.text, "📎 Father's NRC");
  assert.equal(row.lastMessage.fromStudent, false);
  assert.equal(row.waiting, false);
});

test("All: every student, newest message first, students without messages last", async () => {
  const { body } = await get("filter=all");
  assert.deepEqual(ids(body), [14, 10, 11, 12, 13]);
  const noChannel = body.threads.at(-1);
  assert.deepEqual(noChannel, { studentId: 13, channelId: "student-13", name: "No Channel", image: null, lastMessage: null, waiting: false, ownerId: ME, unread: 0 });
  assert.equal(body.threads[0].waiting, false); // the welcome alone never makes a thread Waiting
  assert.equal(body.waitingCount, 2);
});

test("Mine: every student the session user owns, those without messages last", async () => {
  const { body } = await get("filter=mine");
  assert.deepEqual(ids(body), [10, 13]);
  assert.equal(body.threads[1].lastMessage, null);
});

test("search filters by name on the server before paging; waitingCount follows the search", async () => {
  const { body } = await get("filter=all&q=  su ");
  assert.deepEqual(searched, ["su"]);
  assert.deepEqual(ids(body), [12]);
  assert.equal(body.waitingCount, 1);
});

test("Waiting filters before paging, so the pill count matches the Waiting rows across pages", async () => {
  students = Array.from({ length: 70 }, (_, i) => ({ id: 100 + i, name: `S${i}`, ownerId: null }));
  // Every other student is Waiting: 35 Waiting threads.
  channels = students.map((s, i) => channel(s.id, i % 2 === 0 ? msg(String(s.id), i) : msg("1", i)));
  const first = await get();
  assert.equal(first.body.threads.length, 30);
  assert.equal(first.body.waitingCount, 35);
  assert.ok(first.body.threads.every((row: { waiting: boolean }) => row.waiting));
  assert.ok(first.body.nextCursor);
  const second = await get(`cursor=${first.body.nextCursor}`);
  assert.equal(second.body.threads.length, 5);
  assert.equal(second.body.nextCursor, null);
  const all = [...ids(first.body), ...ids(second.body)];
  assert.equal(new Set(all).size, 35);
});

test("keyset cursor: equal times page by student id; a thread that moves up never repeats on a later page", async () => {
  students = Array.from({ length: 35 }, (_, i) => ({ id: 200 + i, name: `T${i}`, ownerId: null }));
  channels = students.map((s) => channel(s.id, msg(String(s.id), 1)));
  const first = await get("filter=all");
  assert.deepEqual(ids(first.body).slice(0, 3), [234, 233, 232]);
  assert.equal(ids(first.body).at(-1), 205);
  // Page 1 is loaded; a new message moves 206 (on page 1) and 201 (not loaded yet) to the top.
  channels[6] = channel(206, msg("206", 1), msg("206", 9));
  channels[1] = channel(201, msg("201", 1), msg("201", 9));
  const second = await get(`filter=all&cursor=${first.body.nextCursor}`);
  // Page 2 continues after the cursor: no repeat of 206; 201 comes back when the live refresh refetches page 1.
  assert.deepEqual(ids(second.body), [204, 203, 202, 200]);
  assert.equal(second.body.nextCursor, null);
});

test("All pages past the messaged threads into the students without messages", async () => {
  students = Array.from({ length: 40 }, (_, i) => ({ id: 300 + i, name: `U${i}`, ownerId: null }));
  channels = students.slice(0, 20).map((s) => channel(s.id, msg(String(s.id), 1)));
  const first = await get("filter=all");
  const second = await get(`filter=all&cursor=${first.body.nextCursor}`);
  const all = [...ids(first.body), ...ids(second.body)];
  assert.equal(new Set(all).size, 40);
  assert.equal(second.body.nextCursor, null);
});

test("a channel whose messages are all deleted counts as no message", async () => {
  channels = [channel(10, msg("10", 1, "x", true))];
  const { body } = await get("filter=all");
  assert.equal(body.threads.find((row: { studentId: number }) => row.studentId === 10).lastMessage, null);
  assert.equal(body.waitingCount, 0);
});

test("attachments (13.2): an attachment-only student message makes the thread Waiting and carries its counts", async () => {
  const photos = { images: 2, files: 0, firstFileName: null };
  const guide = { images: 0, files: 1, firstFileName: "guide.pdf" };
  channels = [
    channel(10, msg("1", 1, "Hi"), msg("10", 2, "", false, photos)),
    channel(11, msg("11", 1, "Need it"), msg("2", 3, "", false, guide)),
  ];
  const { body } = await get("filter=all");
  const row = (id: number) => body.threads.find((r: { studentId: number }) => r.studentId === id);
  assert.deepEqual(row(10).lastMessage, { text: "", at: new Date(t0 + 2 * 60_000).toISOString(), fromStudent: true, attachments: photos });
  assert.equal(row(10).waiting, true);
  // A staff file never makes the thread Waiting.
  assert.deepEqual(row(11).lastMessage, { text: "", at: new Date(t0 + 3 * 60_000).toISOString(), fromStudent: false, attachments: guide });
  assert.equal(row(11).waiting, false);
  assert.equal(body.waitingCount, 1);
  // The page parses against the client schema.
  assert.ok(threadsPageSchema.safeParse(body).success);
});

test("events: a staff-caused event newer than the student's message ends Waiting; a newer student message brings it back", async () => {
  const event = (minutes: number, staffEvent?: boolean): ChatMessage => ({
    ...msg("meetta", minutes, "Consultation booked"),
    event: true,
    ...(staffEvent ? { staffEvent } : {}),
  });
  channels = [
    channel(10, msg("10", 1, "Question"), event(2, true)), // staff booked: answered
    channel(11, msg("11", 1, "Question"), event(2)), // student or system event: still Waiting
    channel(12, msg("12", 3, "Question"), event(2, true)), // staff event is older than the question: Waiting
    channel(14, msg("14", 1, "Question"), event(2, true), msg("14", 3, "Another")), // student wrote again after: Waiting
    channel(13, msg("13", 1, "Question"), { ...event(2, true), deleted: true }), // a deleted event answers nothing
  ];
  const { body } = await get("filter=all");
  const waiting = (id: number) => body.threads.find((r: { studentId: number }) => r.studentId === id).waiting;
  assert.equal(waiting(10), false);
  assert.equal(waiting(11), true);
  assert.equal(waiting(12), true);
  assert.equal(waiting(14), true);
  assert.equal(waiting(13), true);
  // The preview is still the student's message, never the event.
  assert.equal(body.threads.find((r: { studentId: number }) => r.studentId === 10).lastMessage.text, "Question");
});

test("reactions: a staff reaction after the student's message ends Waiting; the student's own or an older one does not", async () => {
  const reacted = (m: ChatMessage, userId: string, minutes: number): ChatMessage => ({
    ...m,
    reactions: [{ userId, at: t0 + minutes * 60_000 }],
  });
  channels = [
    channel(10, reacted(msg("10", 1, "Question"), "2", 2)), // staff reacted to it: answered
    channel(11, reacted(msg("11", 1, "Question"), "11", 2)), // the student's own reaction: still Waiting
    channel(12, reacted(msg("12", 1, "Old"), "2", 2), msg("12", 3, "New")), // reacted before the newest message: Waiting
    channel(13, reacted(msg("13", 1, "First"), "2", 4), msg("13", 3, "Second")), // reacted after it, on an older message: answered
    channel(14, reacted(msg("14", 1, "Question", true), "2", 2), msg("14", 0, "Earlier")), // a reaction on a deleted message answers nothing
  ];
  const { body } = await get("filter=all");
  const waiting = (id: number) => body.threads.find((r: { studentId: number }) => r.studentId === id).waiting;
  assert.deepEqual([10, 11, 12, 13, 14].map(waiting), [false, true, true, false, true]);
});

test("events (13.3): a meetta event never becomes the preview nor changes Waiting; the welcome still does", async () => {
  const event = (minutes: number, text: string): ChatMessage => ({ ...msg("meetta", minutes, text), event: true });
  channels = [
    // Student wrote, then an event: still Waiting, preview is the student's message.
    channel(10, msg("10", 1, "Question"), event(2, "Consultation booked")),
    // Staff replied, then an event: not Waiting, preview is the staff reply.
    channel(11, msg("11", 1, "Hi"), msg("2", 2, "Reply"), event(3, "Plan sent")),
    // Only events: no message at all.
    channel(12, event(1, "Consultation booked")),
    // The 13.1 welcome (meetta, no event) stays the preview.
    channel(14, msg("meetta", 4, "Welcome"), event(5, "Consultation booked")),
  ];
  const { body } = await get("filter=all");
  const row = (id: number) => body.threads.find((r: { studentId: number }) => r.studentId === id);
  assert.equal(row(10).lastMessage.text, "Question");
  assert.equal(row(10).waiting, true);
  assert.equal(row(11).lastMessage.text, "Reply");
  assert.equal(row(11).waiting, false);
  assert.equal(row(12).lastMessage, null);
  assert.equal(row(14).lastMessage.text, "Welcome");
  assert.equal(row(14).waiting, false);
  assert.equal(body.waitingCount, 1);
  // Sorting follows the preview, not the event time.
  assert.deepEqual(ids(body), [14, 11, 10, 13, 12]);
});

test("Stream failure: 503 JSON", async () => {
  const response = await mod.inboxThreadsResponse(new URLSearchParams(), {
    ...deps(),
    threads: async () => {
      throw new Error("down");
    },
    logError: () => {},
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "chat_unavailable" });
});

// GET /api/inbox/threads/[studentId]: conversation header and side panel.
type Detail = Parameters<typeof import("./inbox").threadDetailOf>[0];
type Page = Parameters<typeof import("./inbox").threadDetailOf>[1];
type Task = NonNullable<Page["checklist"]>["tasks"][number];
type Step = Task["steps"][number];

const text = (en: string) => ({ en, mm: "" });
const SIX = ["consultation", "documents", "application", "visa", "arrival", "study"].map((key) => ({ key, title: null, icon: null }));
const step = (stepKey: string, status: Step["status"], steps: Step[] = []): Step => ({
  id: stepKey, stepKey, kind: "upload", actor: "student", status, dueAt: null, completedAt: null, content: { title: text(stepKey) }, papers: [], steps,
});
const task = (taskKey: string, status: Task["status"], steps: Step[]): Task => ({
  id: taskKey, taskKey, stage: "documents", status, dueAt: null, completedAt: null, content: { title: text(taskKey) }, steps, latestAttempt: null, skip: null,
});
const page = (tasks: Task[]): Page => ({
  hasJourney: true,
  hasPrevious: false,
  checklist: { id: "c", view: "active", readOnly: false, planVersion: 1, templateRevision: 1, assignedAt: "2026-11-01T00:00:00.000Z", school: null, program: null, stages: SIX, tasks },
});
const detail = (over: Partial<Detail> = {}): Detail => ({
  id: 10,
  name: "Nang Mya",
  journey: {
    id: "j", stage: "documents", stages: SIX, customAction: "Send notary copy", nextCheck: "2026-12-05", turn: "student",
    owner: { id: ME, name: "Hsu Wai" }, contactChannel: null, revision: 1, phone: null, contactPerson: null, cameInBy: null, heardFrom: null,
  },
  plan: null,
  savedUniversities: [],
  ...over,
});

let ensured: number[];
let ensureResult: { channelId: string } | null | Error;
let detailRow: Detail | null;
let checklistPage: Page | null;

async function getThread(id: string) {
  const response = await mod.inboxThreadResponse(id, {
    getStaff: async () => staff,
    ensureChannel: async (studentId) => {
      ensured.push(studentId);
      if (ensureResult instanceof Error) throw ensureResult;
      return ensureResult;
    },
    detail: async () => detailRow,
    checklist: async () => checklistPage,
    logError: () => {},
  });
  return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
}

beforeEach(() => {
  ensured = [];
  ensureResult = { channelId: "student-10" };
  detailRow = detail();
  checklistPage = page([
    task("passport-copy", "completed", [step("passport-copy:upload", "completed")]),
    task("legalized-papers", "current", [
      step("legalized-papers:stage-originals", "completed"),
      step("legalized-papers:stage-notary", "current", [step("notary-1", "completed"), step("notary-2", "current")]),
    ]),
    task("photo-x2", "submitted", [step("photo-x2:upload", "submitted")]),
  ]);
});

test("thread detail: 401 signed out, 404 for a bad id or a non-student, no channel touched", async () => {
  staff = null;
  assert.equal((await getThread("10")).status, 401);
  staff = { userId: ME };
  assert.equal((await getThread("abc")).status, 404);
  assert.equal((await getThread("0")).status, 404);
  ensureResult = null;
  assert.equal((await getThread("1")).status, 404);
  assert.deepEqual(ensured, [1]);
});

test("thread detail: ensures the channel first, then header, step, university and next action", async () => {
  const { status, cache, body } = await getThread("10");
  assert.equal(status, 200);
  assert.equal(cache, "no-store");
  assert.deepEqual(ensured, [10]);
  assert.deepEqual(body, {
    studentId: 10,
    channelId: "student-10",
    name: "Nang Mya",
    image: null,
    ownerId: ME,
    stage: "documents",
    stageTitle: null,
    step: { task: text("legalized-papers"), step: text("notary-2"), status: "current" },
    university: null,
    nextAction: { text: "Send notary copy", turn: "student", nextCheck: "2026-12-05", reviewDocumentId: "photo-x2" },
  });
});

test("thread detail: the plan wins over saved universities; a saved one shows name only", async () => {
  detailRow = detail({ savedUniversities: [{ universityId: "u", universityName: "Kunjang", routeId: null }] });
  assert.deepEqual((await getThread("10")).body.university, { name: "Kunjang", program: null, intake: null });
  detailRow = detail({
    savedUniversities: [{ universityId: "u", universityName: "Other", routeId: null }],
    plan: { version: 1, status: "sent", university: "Kunjang", program: "Advanced Materials", start: "Mar 2027", topik: "", confirmedAt: null, confirmationMethod: null },
  });
  assert.deepEqual((await getThread("10")).body.university, { name: "Kunjang", program: "Advanced Materials", intake: "Mar 2027" });
});

test("thread detail: no journey and no checklist give nulls", async () => {
  detailRow = detail({ journey: null });
  checklistPage = { hasJourney: false, hasPrevious: false, checklist: null };
  const { body } = await getThread("10");
  assert.equal(body.stage, null);
  assert.equal(body.stageTitle, null);
  assert.equal(body.step, null);
  assert.equal(body.nextAction, null);
  assert.equal(body.ownerId, null);
});

// 35.5: a staff stage keeps its host in `stage` and adds its own title; a built-in has none.
test("thread detail (35.5): a staff stage shows its own title, with its host as the stage", async () => {
  const lang = { key: "stage-lang", title: { en: "Language school", mm: "" }, icon: "book-open" as const };
  const stages = [...SIX.slice(0, 2), lang, ...SIX.slice(2)];
  detailRow = detail({ journey: { ...detail().journey!, stage: "stage-lang", stages } });
  const { body } = await getThread("10");
  assert.equal(body.stage, "documents");
  assert.deepEqual(body.stageTitle, { en: "Language school", mm: "" });
});

test("thread detail (35.5, security N3): a journey stage outside its stage list degrades to no stage, no throw", async () => {
  detailRow = detail({ journey: { ...detail().journey!, stage: "stage-gone" } });
  const { status, body } = await getThread("10");
  assert.equal(status, 200);
  assert.equal(body.stage, null);
  assert.equal(body.stageTitle, null);
});

test("thread detail: Stream down is a 503; the header is not served without a channel", async () => {
  ensureResult = new Error("down");
  const { status, body } = await getThread("10");
  assert.equal(status, 503);
  assert.deepEqual(body, { error: "chat_unavailable" });
});

// 19.1: one waiting-thread read per server for 30 s, shared by the bell, the Inbox and Today.
test("createThreadCache: one read per window, shared by concurrent callers; a failure is not kept", async () => {
  let now = 0;
  let reads = 0;
  let fail = false;
  const cache = mod.createThreadCache({
    ttlMs: 30_000,
    now: () => now,
    read: async () => {
      reads += 1;
      if (fail) throw new Error("stream down");
      return [channel(7, msg("7", 1))];
    },
  });
  const [a, b] = await Promise.all([cache.get(), cache.get()]);
  assert.equal(a, b);
  assert.equal(reads, 1);
  now = 29_999;
  await cache.get();
  assert.equal(reads, 1);
  now = 30_000;
  fail = true;
  await assert.rejects(cache.get());
  fail = false;
  assert.equal((await cache.get()).get("student-7")?.messages.length, 1);
  assert.equal(reads, 3);
});

// The 30 s cache serves one staff member's Stream read to every staff member: a viewer-specific
// field (one viewer's unread count, own reactions) would leak between staff. A new field fails to
// compile here until someone decides it is viewer-independent.
test("the cached ChannelThread carries only viewer-independent fields", () => {
  // `reads` is every member's last_read (13.6): the same for every viewer; each viewer picks its own.
  const threadFields: Record<keyof ChannelThread, true> = { channelId: true, messages: true, reads: true };
  const messageFields: Record<keyof ChatMessage, true> = {
    id: true, userId: true, text: true, at: true, deleted: true, attachments: true, event: true, staffEvent: true, reactions: true, actionPreview: true,
  };
  const thread = channel(7, msg("7", 1));
  assert.deepEqual(Object.keys(thread).sort(), Object.keys(threadFields).sort());
  for (const m of thread.messages) for (const key of Object.keys(m)) assert.ok(key in messageFields, key);
});

// 13.6: unread for the viewer = the student's own messages in the window after the viewer's last_read.
const at = (minutes: number) => t0 + minutes * 60_000;
const rowsFor = (viewer: number, ...threads: ChannelThread[]) =>
  mod.readThreadRows([{ id: 10, name: "Nang Mya", ownerId: null }], viewer, async () => threads);

test("unread: student messages after the viewer's last_read count; staff, meetta, events, cards and deleted never do", async () => {
  const thread = {
    ...channel(
      10,
      msg("10", 1, "read already"),
      msg("10", 3, "one"),
      msg("2", 4, "staff reply"),
      { ...msg("2", 5, "card"), actionPreview: "📎 Passport" },
      { ...msg("meetta", 6, "booked"), event: true, staffEvent: true },
      msg("meetta", 7, "welcome"),
      msg("10", 8, "deleted", true),
      msg("10", 9, "two"),
    ),
    reads: { [String(ME)]: at(2) },
  };
  const [row] = await rowsFor(ME, thread);
  assert.equal(row.unread, 2);
});

test("unread: two viewers with different last_read get different counts from one cached read", async () => {
  const thread = { ...channel(10, msg("10", 1), msg("10", 2), msg("3", 3), msg("10", 4), msg("10", 5)), reads: { "1": at(3), "2": at(10) } };
  let reads = 0;
  const cache = mod.createThreadCache({ ttlMs: 30_000, read: async () => ((reads += 1), [thread]) });
  const cached = async (ids: string[]) => {
    const map = await cache.get();
    return ids.flatMap((id) => map.get(id) ?? []);
  };
  const student = [{ id: 10, name: "Nang Mya", ownerId: null }];
  const [mine] = await mod.readThreadRows(student, 1, cached);
  const [theirs] = await mod.readThreadRows(student, 2, cached);
  // No read state at all counts from the beginning.
  const [fresh] = await mod.readThreadRows(student, 3, cached);
  assert.deepEqual([mine.unread, theirs.unread, fresh.unread], [2, 0, 4]);
  assert.equal(reads, 1);
});

test("unread: the window only, no plus; no channel yet is 0", async () => {
  const full = Array.from({ length: 30 }, (_, i) => msg(i % 5 === 0 ? "2" : "10", i + 10));
  const [never] = await rowsFor(ME, { ...channel(10, ...full), reads: {} });
  assert.equal(never.unread, 24);
  const [none] = await rowsFor(ME);
  assert.equal(none.unread, 0);
});

// 13.6: a staff read drops the shared cache, so the next dashboard and bell read sees the new last_read.
test("createThreadCache: clear() makes the next get read again", async () => {
  let reads = 0;
  const cache = mod.createThreadCache({ ttlMs: 30_000, now: () => 0, read: async () => ((reads += 1), []) });
  await cache.get();
  await cache.get();
  cache.clear();
  await cache.get();
  assert.equal(reads, 2);
});

test("chatReadChanged: staff only; non-staff are refused and nothing is dropped", async () => {
  let cleared = 0;
  const clear = () => void (cleared += 1);
  assert.deepEqual(await mod.createChatReadChanged({ getStaff: async () => null, clear })(), { ok: false, code: "FORBIDDEN" });
  assert.equal(cleared, 0);
  assert.deepEqual(await mod.createChatReadChanged({ getStaff: async () => ({ userId: ME }), clear })(), { ok: true });
  assert.equal(cleared, 1);
});
