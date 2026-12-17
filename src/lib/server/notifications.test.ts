import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { NotificationStore, WaitingMessage } from "./notifications";
import type { Prisma as PrismaNs } from "./generated/prisma/client";

// 19.1 staff bell: GET /api/notifications and the two mark-read actions. Neon and Stream are fakes;
// the SQL itself runs in notifications.db.test.ts.
let mod: typeof import("./notifications");
let Prisma: typeof PrismaNs;

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./notifications");
  ({ Prisma } = await import("./generated/prisma/client"));
});

const ME = 5;
let staff: { userId: number } | null;
let rows: unknown[];
let unread: number;
let marked: { staffId: number; ids?: string[]; upToId?: string }[];
let messages: () => Promise<WaitingMessage[]>;
let pages: { staffId: number; before: string | null; limit: number; unreadOnly: boolean }[];

const row = (id: number, read = false) => ({
  id: String(id),
  eventCode: "evidence_received",
  studentId: 1286,
  studentName: "Test Student",
  params: { title: { en: "Passport", mm: "" }, submissionId: "s1" },
  target: { kind: "review", id: "s1" },
  createdAt: new Date("2026-12-10T03:12:00.000Z"),
  read,
});

beforeEach(() => {
  staff = { userId: ME };
  rows = [row(3), row(2, true)];
  unread = 1;
  marked = [];
  pages = [];
  messages = async () => [{ studentId: 7, studentName: "Hsu", lastAt: "2026-12-10T04:00:00.000Z" }];
});

const store = (): NotificationStore => ({
  async page(staffId, before, limit, unreadOnly) {
    pages.push({ staffId, before, limit, unreadOnly });
    return rows;
  },
  unread: async () => unread,
  async markRead(staffId, ids) {
    marked.push({ staffId, ids });
  },
  async markAll(staffId, upToId) {
    marked.push({ staffId, upToId });
  },
});
const logged: string[] = [];
const deps = () => ({ getStaff: async () => staff, store: store(), messages: () => messages(), logError: (l: string) => void logged.push(l) });
const get = async (query = "") => {
  const res = await mod.notificationsResponse(new URLSearchParams(query), deps());
  return { status: res.status, body: await res.json() };
};

test("GET: no staff session (a student, signed out) is 401 and reads nothing", async () => {
  staff = null;
  assert.deepEqual(await get(), { status: 401, body: { error: "unauthorized" } });
  assert.deepEqual(pages, []);
});

test("GET ?show=unread: only unread stored rows, same paging; count and message rows unchanged", async () => {
  const all = (await get()).body;
  const unread = await get("show=unread");
  assert.equal(unread.status, 200);
  assert.equal((await get("show=unread&before=40")).status, 200);
  assert.deepEqual(pages.map((p) => [p.before, p.unreadOnly]), [[null, false], [null, true], ["40", true]]);
  assert.equal(unread.body.unreadCount, all.unreadCount);
  assert.deepEqual(unread.body.messages, all.messages);
  assert.equal((await get("show=all")).status, 200);
  assert.equal(pages.at(-1)?.unreadOnly, false);
  for (const show of ["read", "UNREAD", ""]) assert.equal((await get(`show=${show}`)).status, 400, show);
});

test("GET: a bad ?before is 400", async () => {
  for (const before of ["0", "abc", "-1", "1".repeat(19), "1.5"]) assert.equal((await get(`before=${before}`)).status, 400, before);
  assert.deepEqual(pages, []);
});

test("GET: stored rows, message rows and the count (stored unread + message rows)", async () => {
  const { status, body } = await get();
  assert.equal(status, 200);
  assert.deepEqual(pages, [{ staffId: ME, before: null, limit: 21, unreadOnly: false }]);
  assert.deepEqual(body, {
    unreadCount: 2,
    messages: [{ studentId: 7, studentName: "Hsu", lastAt: "2026-12-10T04:00:00.000Z" }],
    items: [
      { ...row(3), createdAt: "2026-12-10T03:12:00.000Z" },
      { ...row(2, true), createdAt: "2026-12-10T03:12:00.000Z" },
    ],
    nextBefore: null,
  });
});

test("GET with ?before (a later page): count and message rows are null and never read", async () => {
  let counted = 0;
  let read = 0;
  const d = deps();
  const res = await mod.notificationsResponse(new URLSearchParams("before=40"), {
    ...d,
    store: { ...d.store, unread: async () => (counted++, unread) },
    messages: async () => (read++, messages()),
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.unreadCount, null);
  assert.equal(body.messages, null);
  assert.equal(body.items.length, 2);
  assert.deepEqual([counted, read], [0, 0]);
});

test("GET: 21 rows read means a next page from the 20th row's id", async () => {
  rows = Array.from({ length: 21 }, (_, i) => row(100 - i));
  const { body } = await get();
  assert.equal(body.items.length, 20);
  assert.equal(body.nextBefore, "81");
});

test("GET: Stream down → messages and unreadCount null, stored rows still load", async () => {
  messages = async () => {
    throw new Error("stream down");
  };
  const { status, body } = await get();
  assert.equal(status, 200);
  assert.equal(body.unreadCount, null);
  assert.equal(body.messages, null);
  assert.equal(body.items.length, 2);
});

test("markNotificationsRead: staff from the session only; no session → FORBIDDEN, nothing written", async () => {
  const actions = mod.createNotificationActions(deps());
  staff = null;
  assert.deepEqual(await actions.markNotificationsRead({ ids: ["3"] }), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(marked, []);
  staff = { userId: ME };
  assert.deepEqual(await actions.markNotificationsRead({ ids: ["3", "2"] }), { ok: true });
  assert.deepEqual(marked, [{ staffId: ME, ids: ["3", "2"] }]);
});

test("markNotificationsRead: 1..100 numeric ids, nothing else", async () => {
  const actions = mod.createNotificationActions(deps());
  const bad = [{ ids: [] }, { ids: Array.from({ length: 101 }, (_, i) => String(i + 1)) }, { ids: ["x"] }, { ids: [3] }, { ids: ["3"], userId: 1 }, null];
  for (const input of bad) assert.deepEqual(await actions.markNotificationsRead(input), { ok: false, code: "INVALID" });
  assert.deepEqual(marked, []);
});

test("markAllNotificationsRead: up to the given id, for the session staff; bad id → INVALID", async () => {
  const actions = mod.createNotificationActions(deps());
  assert.deepEqual(await actions.markAllNotificationsRead({ upToId: "0" }), { ok: false, code: "INVALID" });
  assert.deepEqual(await actions.markAllNotificationsRead({ upToId: "41" }), { ok: true });
  assert.deepEqual(marked, [{ staffId: ME, upToId: "41" }]);
});

test("a failed write is FAILED and logged without ids or names", async () => {
  const failing = { ...deps(), store: { ...store(), markRead: async () => Promise.reject(new Error("reader is not active staff")) } };
  assert.deepEqual(await mod.createNotificationActions(failing).markNotificationsRead({ ids: ["3"] }), { ok: false, code: "FAILED" });
  assert.match(logged.at(-1) ?? "", /^notifications\.mark_failed by=5/);
});

// Every statement reads and writes only the session staff member's recipient set.
test("SQL: list, count and both mark reads carry the one recipients fragment and audience = 'staff'", async () => {
  const seen: PrismaNs.Sql[] = [];
  const sqlStore = mod.sqlNotificationStore(async (q) => {
    seen.push(q);
    return [{ count: 0 }];
  });
  await sqlStore.page(ME, null, 21, false);
  await sqlStore.page(ME, "40", 21, true);
  await sqlStore.unread(ME);
  await sqlStore.markRead(ME, ["3"]);
  await sqlStore.markAll(ME, "41");
  const fragment = mod.forStaff(Prisma.raw("n.student_id"), ME).sql;
  assert.equal(seen.length, 5);
  assert.match(seen[1].sql, /AND NOT EXISTS \(SELECT 1 FROM notification_reads/);
  assert.doesNotMatch(seen[0].sql, /AND NOT EXISTS \(SELECT 1 FROM notification_reads/);
  for (const q of seen) {
    assert.ok(q.sql.includes(fragment), q.sql);
    assert.match(q.sql, /n\.audience = 'staff'/);
    assert.ok(q.values.includes(ME));
  }
  assert.match(seen[3].sql, /ON CONFLICT DO NOTHING/);
  assert.match(seen[4].sql, /n\.id <= /);
});

test("review notification: the title is clipped to 200 per language (the SQL CHECK), nothing else changes", async () => {
  const { sqlDecideTx } = await import("./evidence-review-tx");
  const seen: PrismaNs.Sql[] = [];
  const long = { en: "e".repeat(250), mm: "m".repeat(201) };
  await sqlDecideTx(async (q) => (seen.push(q), [])).notify({
    attemptId: "00000000-0000-0000-0000-000000000001",
    eventCode: "review_approved",
    actorId: ME,
    notified: true,
    dedupeKey: "review-R1",
    payload: { title: long, attempt: 2, reviewId: "r1" },
  });
  const payload = seen[0].values.find((v) => typeof v === "string" && v.includes('"attempt"'));
  assert.deepEqual(JSON.parse(String(payload)), { title: { en: "e".repeat(200), mm: "m".repeat(200) }, attempt: 2, reviewId: "r1" });
});

// 19.1 push rule: a student's Messages toggle off (chat_level "mentions") must stay quiet for staff
// messages, so the admin composer never mentions anyone; only the server's event lines do.
test("the admin composer never sets mentioned_users", async () => {
  const { createOutboxStore, sendOutboxEntry } = await import("@/features/inbox/lib/outbox-store");
  const sent: unknown[] = [];
  const channel = { sendMessage: async (body: unknown) => (sent.push(body), { message: {} }) };
  const store = createOutboxStore();
  const entry = { id: "m1", text: "Hi @Hsu, see you at 3", at: new Date(0), failed: false, quotedId: "q1" };
  store.set("student-7", [entry]);
  await sendOutboxEntry(channel as unknown as Parameters<typeof sendOutboxEntry>[0], store, "student-7", entry);
  assert.deepEqual(sent, [{ message: { id: "m1", text: "Hi @Hsu, see you at 3", quoted_message_id: "q1" } }]);

  // And no browser-side code names it: only src/lib/server (event lines) may.
  const { readdir, readFile } = await import("node:fs/promises");
  const root = new URL("../../", import.meta.url);
  const files = (await readdir(root, { recursive: true }))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.startsWith("lib/server") && !f.endsWith(".test.ts"));
  assert.ok(files.length > 50, "the scan sees the app's source");
  for (const file of files) assert.doesNotMatch(await readFile(new URL(file, root), "utf8"), /mentioned_users/, file);
});

// 19.3: the one read of a booking's stored completed / no-show row (a replay's original actor and tick).
test("storedBookingNotification: reads the student row by its dedupe key on the booking's student; null without one", async () => {
  const BOOKING = "7330B90E-A655-4607-A528-403EE4E66C63";
  const seen: PrismaNs.Sql[] = [];
  let answer: unknown[] = [{ id: "55", actorId: 7, notified: true }];
  const run = async (query: PrismaNs.Sql) => {
    seen.push(query);
    return answer;
  };
  assert.deepEqual(await mod.storedBookingNotification(run, BOOKING, "booking_no_show"), { id: "55", actorId: 7, notified: true });
  const text = seen[0].sql.replace(/\s+/g, " ");
  assert.match(text, /FROM notifications n/);
  assert.match(text, /n\.audience = 'student'/);
  assert.match(text, /b\.purpose = 'consultation'/);
  assert.ok(seen[0].values.includes("booking-7330b90e-a655-4607-a528-403ee4e66c63-no_show"));
  answer = [];
  assert.equal(await mod.storedBookingNotification(run, BOOKING, "booking_completed"), null);
  // A row whose actor is gone (NULL) can't be anyone's replay.
  answer = [{ id: "55", actorId: null, notified: true }];
  assert.equal(await mod.storedBookingNotification(run, BOOKING, "booking_completed"), null);
  // 27.1: Book a call's row and a move's row (keyed by the moved outcome row) for their replays.
  answer = [{ id: "56", actorId: 7, notified: true }];
  await mod.storedBookingNotification(run, BOOKING, "booking_staff_booked");
  await mod.storedBookingNotification(run, BOOKING, "booking_staff_moved", "AB12CD34-0000-4000-8000-000000000001");
  assert.ok(seen.at(-2)!.values.includes("booking-7330b90e-a655-4607-a528-403ee4e66c63-booked"));
  assert.ok(seen.at(-1)!.values.includes("move-ab12cd34-0000-4000-8000-000000000001"));
});

// 27.1: the writer takes the inserted row's id inside its transaction (none on a dedupe conflict).
test("bookingNotification returns the inserted row's id", () => {
  const q = mod.bookingNotification(Prisma.sql`'x'::uuid`, { event: "booking_completed", actorId: 7, notified: true });
  assert.match(q.sql.replace(/\s+/g, " "), /ON CONFLICT DO NOTHING RETURNING id::text AS id$/);
});

// 36.5: the two staff events cover both purposes (a practice targets its step); the other four stay consultation-only.
test("bookingNotification: booking_staff_cancelled / booking_staff_practice drop the purpose filter and pick the target by purpose", () => {
  const flat = (q: PrismaNs.Sql) => q.sql.replace(/\s+/g, " ");
  for (const event of ["booking_staff_cancelled", "booking_staff_practice"] as const) {
    const q = mod.bookingNotification(Prisma.sql`'x'::uuid`, { event, actorId: 7, notified: true });
    assert.doesNotMatch(flat(q), /purpose = 'consultation' ON CONFLICT/);
    assert.match(flat(q), /CASE WHEN nb\.purpose = 'consultation' THEN jsonb_build_object\('kind', 'booking'/);
    assert.match(flat(q), /ns\.step_key = 'school-interview'/);
    assert.match(flat(q), /jsonb_build_object\('kind', 'plan', 'id', nj\.id\)/);
    assert.ok(q.values.includes(`-${event === "booking_staff_cancelled" ? "staff_cancelled" : "staff_practice"}`));
  }
  for (const event of ["booking_staff_booked", "booking_completed", "booking_no_show"] as const) {
    const q = mod.bookingNotification(Prisma.sql`'x'::uuid`, { event, actorId: 7, notified: true });
    assert.match(flat(q), /AND nb\.purpose = 'consultation' ON CONFLICT/);
    assert.doesNotMatch(flat(q), /school-interview/);
  }
  const moved = mod.bookingNotification(Prisma.sql`'x'::uuid`, {
    event: "booking_staff_practice", actorId: 7, notified: true, fromStartsAt: "2026-12-18T04:30:00.000Z",
  });
  assert.match(flat(moved), /\|\| jsonb_build_object\('fromStartsAt'/);
  assert.ok(moved.values.includes("2026-12-18T04:30:00.000Z"));
});

test("storedBookingNotification: the 36.5 events read any purpose by their booking dedupe key", async () => {
  const seen: PrismaNs.Sql[] = [];
  const run = async (query: PrismaNs.Sql) => {
    seen.push(query);
    return [{ id: "57", actorId: 7, notified: true }];
  };
  const BOOKING = "7330B90E-A655-4607-A528-403EE4E66C63";
  assert.deepEqual(await mod.storedBookingNotification(run, BOOKING, "booking_staff_practice"), { id: "57", actorId: 7, notified: true });
  await mod.storedBookingNotification(run, BOOKING, "booking_staff_cancelled");
  for (const q of seen) assert.doesNotMatch(q.sql, /purpose = 'consultation'/);
  assert.ok(seen[0].values.includes("booking-7330b90e-a655-4607-a528-403ee4e66c63-staff_practice"));
  assert.ok(seen[1].values.includes("booking-7330b90e-a655-4607-a528-403ee4e66c63-staff_cancelled"));
});

// 13.6: a message row needs the thread Waiting and unread student messages for this staff member.
test("showsMessage: Waiting with unread for me; reading the thread or a staff reply clears it", () => {
  const t = (waiting: boolean, unread: number, last = true) => ({
    waiting,
    unread,
    lastMessage: last ? { text: "x", at: "2026-12-10T04:00:00.000Z", fromStudent: waiting, attachments: { images: 0, files: 0, firstFileName: null } } : null,
  });
  assert.equal(mod.showsMessage(t(true, 2)), true);
  assert.equal(mod.showsMessage(t(true, 0)), false);
  assert.equal(mod.showsMessage(t(false, 3)), false);
  assert.equal(mod.showsMessage(t(true, 1, false)), false);
});
