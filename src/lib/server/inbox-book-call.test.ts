import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import type { BookCallStore, BookedCall, StudentBooking } from "./inbox-book-call";

// Book a call (13.4): the slots read and bookCallForStudent, same rules as the student booking
// (meetta-v3 server/consultation). The SQL store is a fake; its SQL is checked against Neon.
let mod: typeof import("./inbox-book-call");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-book-call");
});

const at = (local: string) => Date.parse(`${local}+06:30`);
const NOW = at("2050-08-12T15:30:00");
const BOOKING = "3f1c2a4e-1b2c-4d5e-8f90-1234567890ab";
const requestId = "0b7c2f2e-8d1a-4c3e-9f00-1234567890ab";

let staff: { userId: number } | null;
let students: Map<number, StudentBooking>;
let held: Set<number>;
let inserts: { studentId: number; mode: string; startsAt: string }[];
let bookResult: (studentId: number, startsAt: string, mode: "online" | "office") => BookedCall | "CONFLICT" | null;
let events: { studentId: number; event: ChatEvent }[];
/** 19.1: the actor each insert got (its row's actor), and each post's push. */
let actors: (number | undefined)[];
let pushes: (boolean | undefined)[];

const fresh = (): StudentBooking => ({ active: true, journeyId: "j-7", openBooking: null, completed: false });

beforeEach(() => {
  staff = { userId: 12 };
  students = new Map([[7, fresh()]]);
  held = new Set([at("2050-08-12T19:00:00")]);
  inserts = [];
  events = [];
  actors = [];
  pushes = [];
  bookResult = (studentId, startsAt, mode) => {
    const booking: BookedCall = { id: BOOKING, startsAt, mode, status: "scheduled" };
    students.set(studentId, { ...students.get(studentId)!, openBooking: { ...booking, purpose: "consultation" } });
    return booking;
  };
});

const store: BookCallStore = {
  student: async (id) => students.get(id) ?? null,
  unavailable: async (starts) => starts.map((d) => d.getTime()).filter((ms) => held.has(ms)),
  book: async (studentId, mode, startsAt, actorId) => {
    inserts.push({ studentId, mode, startsAt: startsAt.toISOString() });
    actors.push(actorId);
    return bookResult(studentId, startsAt.toISOString(), mode);
  },
};
const deps = () => ({
  getStaff: async () => staff,
  store,
  now: () => NOW,
  postChatEvent: async (studentId: number, event: ChatEvent, options?: { push?: boolean }) => {
    events.push({ studentId, event });
    pushes.push(options?.push);
    return "sent" as const;
  },
});

test("GET booking-slots: 401 without staff, 404 bad id or non-student, else 5 days × 12 times", async () => {
  staff = null;
  assert.equal((await mod.bookingSlotsResponse("7", deps())).status, 401);
  staff = { userId: 12 };
  assert.equal((await mod.bookingSlotsResponse("abc", deps())).status, 404);
  assert.equal((await mod.bookingSlotsResponse("8", deps())).status, 404);
  const res = await mod.bookingSlotsResponse("7", deps());
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const body = (await res.json()) as import("./inbox-book-call").BookingSlotsPage;
  assert.equal(body.hasJourney, true);
  assert.equal(body.today, "2050-08-12");
  assert.equal(body.openBooking, null);
  assert.equal(body.consultationCompleted, false);
  assert.deepEqual(body.days.map((d) => d.date), ["2050-08-12", "2050-08-13", "2050-08-14", "2050-08-15", "2050-08-16"]);
  const today = body.days[0].times;
  assert.equal(today.length, 12);
  // 15:30 now: 18:00 is the first bookable; 19:00 is held.
  assert.deepEqual(today.filter((t) => t.open).map((t) => t.time), ["18:00", "20:00"]);
  assert.equal(body.days[4].times.every((t) => t.open), true);
});

test("GET booking-slots without a journey: hasJourney false, no days", async () => {
  students.set(7, { ...fresh(), journeyId: null });
  const body = (await (await mod.bookingSlotsResponse("7", deps())).json()) as { hasJourney: boolean; days: unknown[] };
  assert.equal(body.hasJourney, false);
  assert.deepEqual(body.days, []);
});

const book = (over: Record<string, unknown> = {}) => ({ studentId: 7, mode: "online", date: "2050-08-13", time: "10:00", requestId, ...over });

test("booking inserts, then posts consultation_booked with the staff actorId", async () => {
  const result = await mod.createBookCallForStudent(deps())(book());
  const startsAt = "2050-08-13T03:30:00.000Z";
  assert.deepEqual(result, { ok: true, booking: { id: BOOKING, startsAt, mode: "online", status: "scheduled" } });
  assert.deepEqual(inserts, [{ studentId: 7, mode: "online", startsAt }]);
  assert.deepEqual(events, [{ studentId: 7, event: { kind: "consultation_booked", bookingId: BOOKING, startsAt, mode: "online", actorId: 12 } }]);
});

test("refusals: no staff, invalid input, off-window slot, no journey, deactivated student", async () => {
  staff = null;
  assert.deepEqual(await mod.createBookCallForStudent(deps())(book()), { ok: false, code: "FORBIDDEN" });
  staff = { userId: 12 };
  const run = mod.createBookCallForStudent(deps());
  for (const bad of [{ mode: "phone" }, { date: "13-08-2050" }, { time: "10:30:00" }, { requestId: "x" }, { studentId: -1 }]) {
    assert.deepEqual(await run(book(bad)), { ok: false, code: "INVALID" }, JSON.stringify(bad));
  }
  for (const slot of [{ date: "2050-08-12", time: "17:00" }, { time: "10:30" }, { time: "21:00" }, { date: "2050-08-17" }]) {
    assert.deepEqual(await run(book(slot)), { ok: false, code: "SLOT_UNAVAILABLE" }, JSON.stringify(slot));
  }
  assert.deepEqual(await run(book({ studentId: 8 })), { ok: false, code: "NO_JOURNEY" });
  students.set(7, { ...fresh(), journeyId: null });
  assert.deepEqual(await run(book()), { ok: false, code: "NO_JOURNEY" });
  students.set(7, { ...fresh(), active: false });
  assert.deepEqual(await run(book()), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.deepEqual(inserts, []);
  assert.deepEqual(events, []);
});

test("a double click returns the same open booking and re-posts the event (fixed id)", async () => {
  const run = mod.createBookCallForStudent(deps());
  const first = await run(book());
  bookResult = () => "CONFLICT";
  assert.deepEqual(await run(book()), first);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], events[1]);
});

test("another open booking is BOOKING_EXISTS with it; a taken slot is SLOT_TAKEN", async () => {
  const run = mod.createBookCallForStudent(deps());
  const practice = { id: BOOKING, startsAt: "2050-08-14T03:30:00.000Z", mode: "office" as const, status: "scheduled" as const, purpose: "interview_practice" as const };
  students.set(7, { ...fresh(), openBooking: practice });
  bookResult = () => "CONFLICT";
  assert.deepEqual(await run(book()), { ok: false, code: "BOOKING_EXISTS", openBooking: practice });
  students.set(7, fresh());
  assert.deepEqual(await run(book()), { ok: false, code: "SLOT_TAKEN" });
  assert.deepEqual(events, []);
});

test("the guarded insert finding nothing: completed consultation, else SLOT_UNAVAILABLE (block or lead time)", async () => {
  const run = mod.createBookCallForStudent(deps());
  bookResult = () => null;
  assert.deepEqual(await run(book()), { ok: false, code: "SLOT_UNAVAILABLE" });
  students.set(7, { ...fresh(), completed: true });
  assert.deepEqual(await run(book()), { ok: false, code: "CONSULTATION_COMPLETED" });
  assert.deepEqual(events, []);
});

// 16.1: the insert runs behind the student's journey lock and users FOR SHARE, in one transaction.
test("16.1: sqlBookCallStore.book locks the journeys, then refuses a deactivated student before the insert", async () => {
  const seen: string[] = [];
  const answers: unknown[][] = [[{ id: "j-7" }], [{ deactivated: true }]];
  const run = async (query: { sql: string }) => {
    seen.push(query.sql.replace(/\s+/g, " "));
    return answers.shift() ?? [];
  };
  let transactions = 0;
  const store = mod.sqlBookCallStore(run, async (fn) => {
    transactions++;
    return fn(run);
  });
  assert.equal(await store.book(7, "online", new Date(NOW + 86_400_000), 12), null);
  assert.equal(transactions, 1);
  assert.equal(seen.length, 2);
  assert.match(seen[0], /FROM student_journeys .* ORDER BY id FOR UPDATE/);
  assert.match(seen[1], /FROM users WHERE id = \?::int FOR SHARE/);
});

test("19.1 Book a call: the row is written with the booking by the session staff, and the line always pushes", async () => {
  await mod.createBookCallForStudent(deps())(book());
  assert.deepEqual(actors, [12]);
  assert.deepEqual(pushes, [true]);
});

test("19.1 sqlBookCallStore.book with an actor writes the booked row in the booking's transaction, after the insert", async () => {
  const seen: string[] = [];
  const inserted = { id: BOOKING, startsAt: new Date(NOW + 86_400_000), mode: "online", status: "scheduled" };
  const answers: unknown[][] = [[{ id: "j-7" }], [{ deactivated: false }], [inserted], []];
  const run = async (query: { sql: string; values: unknown[] }) => {
    seen.push(`${query.sql.replace(/\s+/g, " ")} ${query.values.join(" ")}`);
    return answers.shift() ?? [];
  };
  let transactions = 0;
  const store = mod.sqlBookCallStore(run, async (fn) => {
    transactions++;
    return fn(run);
  });
  assert.equal((await store.book(7, "online", new Date(NOW + 86_400_000), 12)) !== null, true);
  assert.equal(transactions, 1);
  assert.match(seen[2], /INSERT INTO booking/);
  assert.match(seen[3], /INSERT INTO notifications .*booking_staff_booked/);
  assert.match(seen[3], /"deactivatedAt" IS NULL/);
});
