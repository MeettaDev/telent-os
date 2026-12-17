import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { testEnv } from "./auth-test-utils";
import type { BookingState, BookingStore, BookingTx, OpenBooking, PendingRequest, StaffBooking } from "./staff-bookings";
import type { StudentPush } from "./student-push";
import { StudentDeactivatedError } from "./student-deactivated";

// 36.5 Staff bookings and plan (feature doc 36 "36.5"): the four actions on a fake transaction. The real
// SQL, the indexes, the notification rows and the held-lock races: staff-bookings.db.test.ts.

let mod: typeof import("./staff-bookings");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./staff-bookings");
});

const STUDENT = 1286;
const STAFF = 200;
const OTHER = 201;
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const JOURNEY = "j-1";
const OLD = u(1);
// Tomorrow 11:00 Yangon from NOW (on the grid, in the window).
const NOW = Date.parse("2026-12-17T03:00:00.000Z");
const DATE = "2026-12-18";
const AT = "2026-12-18T04:30:00.000Z";
const OLD_AT = "2026-12-18T03:30:00.000Z";

type Booking = BookingState & { id: string };
type World = {
  journey: { journeyId: string; checklistId: string | null } | null;
  deactivated: boolean;
  bookings: Booking[];
  step: { id: string; status: string } | null;
  practiceDone: boolean;
  /** booking id → notification rows (actor, fromStartsAt) */
  notes: { id: string; bookingId: string; actor: number; event: string; fromStartsAt: string | null }[];
  takenSlots: Set<string>;
  insertRefused: boolean;
  pending: PendingRequest | null;
  plan: { status: string | null; version: number | null };
  backups: string[];
  requests: { id: string; loggedBy: number; requestedBy: number }[];
  lockError: unknown;
  uniqueOnInsert: boolean;
};
let w: World;
let pushes: StudentPush[];
let events: [number, ChatEvent][];
let logs: string[];
let seq: number;

function reset() {
  seq = 100;
  w = {
    journey: { journeyId: JOURNEY, checklistId: "c-1" },
    deactivated: false,
    bookings: [],
    step: { id: "s-1", status: "current" },
    practiceDone: false,
    notes: [],
    takenSlots: new Set(),
    insertRefused: false,
    pending: null,
    plan: { status: "confirmed", version: 2 },
    backups: ["bk-1"],
    requests: [],
    lockError: null,
    uniqueOnInsert: false,
  };
  pushes = [];
  events = [];
  logs = [];
}
beforeEach(reset);

const isOpen = (s: string) => s === "scheduled" || s === "delayed";
const clone = <T>(v: T): T => structuredClone(v);

/** A fake transaction over a copy of the world; a throw discards the copy (rollback). */
const store: BookingStore = {
  async transact(fn) {
    const draft = clone(w);
    const tx: BookingTx = {
      async lockStudent() {
        if (w.lockError) throw w.lockError;
        if (draft.deactivated) throw new StudentDeactivatedError();
        return draft.journey;
      },
      async cancel(journeyId, bookingId, expected, staffId) {
        const b = draft.bookings.find((x) => x.id === bookingId);
        if (!b || !isOpen(b.status) || b.startsAt !== expected || journeyId !== JOURNEY) return null;
        b.status = "cancelled";
        const id = String(++seq);
        draft.notes.push({ id, bookingId, actor: staffId, event: "booking_staff_cancelled", fromStartsAt: null });
        return { booking: { id: b.id, startsAt: b.startsAt, mode: b.mode, status: "cancelled", purpose: b.purpose }, notificationId: id };
      },
      async booking(_j, bookingId) {
        const b = draft.bookings.find((x) => x.id === bookingId);
        return b ? { status: b.status, startsAt: b.startsAt, mode: b.mode, purpose: b.purpose } : null;
      },
      interviewStep: async () => draft.step,
      practiceDone: async () => draft.practiceDone,
      async openBooking() {
        const b = draft.bookings.find((x) => isOpen(x.status));
        return b ? ({ ...b, status: b.status } as OpenBooking) : null;
      },
      async bookedBefore(_j, bookingId) {
        const i = draft.bookings.findIndex((x) => x.id === bookingId);
        return i > 0 ? draft.bookings[i - 1].id : null;
      },
      async staffPracticeRow(bookingId, staffId) {
        const n = draft.notes.find((x) => x.bookingId === bookingId && x.actor === staffId && x.event === "booking_staff_practice");
        return n ? { id: n.id, fromStartsAt: n.fromStartsAt } : null;
      },
      async insertPractice(_j, mode, startsAt) {
        const at = startsAt.toISOString();
        if (draft.insertRefused || draft.takenSlots.has(at) || draft.bookings.some((x) => isOpen(x.status))) return null;
        const b: Booking = { id: u(++seq), startsAt: at, mode, status: "scheduled", purpose: "interview_practice" };
        draft.bookings.push(b);
        return { ...b, status: "scheduled" } as StaffBooking;
      },
      slotTaken: async (startsAt) => draft.takenSlots.has(startsAt.toISOString()),
      async cancelForMove(_j, bookingId, expected) {
        const b = draft.bookings.find((x) => x.id === bookingId);
        if (!b || !isOpen(b.status) || b.startsAt !== expected) return false;
        b.status = "cancelled";
        return true;
      },
      async notifyPractice(bookingId, staffId, fromStartsAt) {
        const id = String(++seq);
        draft.notes.push({ id, bookingId, actor: staffId, event: "booking_staff_practice", fromStartsAt: fromStartsAt ?? null });
        return id;
      },
      pendingRequest: async () => draft.pending,
      async insertChangeRequest(_j, sid, staffId, input) {
        if (draft.uniqueOnInsert) throw Object.assign(new Error("dup"), { code: "23505" });
        const okPlan = draft.plan.status === "sent" || draft.plan.status === "confirmed";
        const okBackup = !input.backupOptionKey || draft.backups.includes(input.backupOptionKey);
        if (!okPlan || draft.plan.version !== input.expectedPlanVersion || !okBackup)
          return { planStatus: draft.plan.status, planVersion: draft.plan.version, requestId: null };
        const id = u(++seq);
        draft.requests.push({ id, loggedBy: staffId, requestedBy: sid });
        return { planStatus: draft.plan.status, planVersion: draft.plan.version, requestId: id };
      },
    };
    const out = await fn(tx);
    w = draft;
    return out;
  },
};

const deps = (staffId: number | null = STAFF) => ({
  getStaff: async () => (staffId === null ? null : { userId: staffId }),
  store,
  push: (p: StudentPush) => void pushes.push(p),
  postEvent: async (sid: number, e: ChatEvent) => {
    events.push([sid, e]);
    return "sent" as const;
  },
  log: (l: string) => void logs.push(l),
  now: () => NOW,
});
const open = (over: Partial<Booking> = {}): Booking => ({
  id: OLD, startsAt: OLD_AT, mode: "online", status: "scheduled", purpose: "interview_practice", ...over,
});

// --- Cancel ---

test("cancel: a consultation is cancelled, one row, chat consultation_cancelled after the commit, its row pushed, ids-only log", async () => {
  w.bookings = [open({ purpose: "consultation" })];
  const r = await mod.cancelBookingForStudent({ studentId: STUDENT, bookingId: OLD.toUpperCase(), expectedStartsAt: OLD_AT }, deps());
  assert.deepEqual(r, { ok: true, booking: { id: OLD, startsAt: OLD_AT, mode: "online", status: "cancelled", purpose: "consultation" } });
  assert.equal(w.notes.length, 1);
  assert.deepEqual(events, [[STUDENT, { kind: "consultation_cancelled", bookingId: OLD, startsAt: OLD_AT, mode: "online", actorId: STAFF }]]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: w.notes[0].id, actorId: STAFF }]);
  assert.deepEqual(logs, [`cancel_booking_for_student actor=${STAFF} student=${STUDENT} journey=${JOURNEY} booking=${OLD}`]);
});

test("cancel: a practice (also delayed) posts no chat event but pushes; a retry after success is NOT_CANCELLABLE", async () => {
  w.bookings = [open({ status: "delayed" })];
  const input = { studentId: STUDENT, bookingId: OLD, expectedStartsAt: OLD_AT };
  assert.equal((await mod.cancelBookingForStudent(input, deps())).ok, true);
  assert.deepEqual(events, []);
  assert.equal(pushes.length, 1);
  assert.deepEqual(await mod.cancelBookingForStudent(input, deps()), { ok: false, code: "NOT_CANCELLABLE" });
  assert.equal(w.notes.length, 1);
  assert.equal(pushes.length, 1);
});

test("cancel refusals: completed / no-show / cancelled NOT_CANCELLABLE, moved BOOKING_CHANGED, unknown NOT_FOUND, none writes", async () => {
  for (const status of ["completed", "no_show", "cancelled"] as const) {
    reset();
    w.bookings = [open({ status })];
    assert.deepEqual(await mod.cancelBookingForStudent({ studentId: STUDENT, bookingId: OLD, expectedStartsAt: OLD_AT }, deps()), { ok: false, code: "NOT_CANCELLABLE" });
  }
  reset();
  w.bookings = [open({ startsAt: AT })];
  assert.deepEqual(await mod.cancelBookingForStudent({ studentId: STUDENT, bookingId: OLD, expectedStartsAt: OLD_AT }, deps()), { ok: false, code: "BOOKING_CHANGED" });
  assert.deepEqual(await mod.cancelBookingForStudent({ studentId: STUDENT, bookingId: u(9), expectedStartsAt: OLD_AT }, deps()), { ok: false, code: "NOT_FOUND" });
  w.journey = null;
  assert.deepEqual(await mod.cancelBookingForStudent({ studentId: STUDENT, bookingId: OLD, expectedStartsAt: AT }, deps()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual([w.notes, pushes, events, logs], [[], [], [], []]);
});

test("every action: UNAUTHORIZED first, INVALID input, STUDENT_DEACTIVATED and BUSY (lock timeout, deadlock) write nothing", async () => {
  const inputs = {
    cancel: { studentId: STUDENT, bookingId: OLD, expectedStartsAt: OLD_AT },
    book: { studentId: STUDENT, mode: "online", date: DATE, time: "11:00" },
    move: { studentId: STUDENT, bookingId: OLD, expectedStartsAt: OLD_AT, mode: "online", date: DATE, time: "11:00" },
    log: { studentId: STUDENT, category: "school", message: "m", expectedPlanVersion: 2 },
  };
  const run = (k: keyof typeof inputs, input: unknown, d = deps()) =>
    ({
      cancel: mod.cancelBookingForStudent,
      book: mod.bookPracticeForStudent,
      move: mod.movePracticeForStudent,
      log: mod.logPlanChangeForStudent,
    })[k](input, d);
  w.bookings = [open()];
  for (const k of Object.keys(inputs) as (keyof typeof inputs)[]) {
    assert.deepEqual(await run(k, null, deps(null)), { ok: false, code: "UNAUTHORIZED" }, k);
    for (const bad of [null, { ...inputs[k], extra: 1 }, { ...inputs[k], studentId: "1286" }, { ...inputs[k], studentId: 0 }])
      assert.deepEqual(await run(k, bad), { ok: false, code: "INVALID" }, k);
    w.deactivated = true;
    assert.deepEqual(await run(k, inputs[k]), { ok: false, code: "STUDENT_DEACTIVATED" }, k);
    w.deactivated = false;
    for (const code of ["55P03", "40P01"]) {
      w.lockError = Object.assign(new Error("lock"), { code });
      assert.deepEqual(await run(k, inputs[k]), { ok: false, code: "BUSY" }, k);
    }
    w.lockError = null;
  }
  for (const bad of [{ bookingId: "nope" }, { expectedStartsAt: "yesterday" }])
    assert.deepEqual(await run("cancel", { ...inputs.cancel, ...bad }), { ok: false, code: "INVALID" });
  for (const bad of [{ mode: "zoom" }, { date: "18-12-2026" }, { time: "11" }])
    assert.deepEqual(await run("book", { ...inputs.book, ...bad }), { ok: false, code: "INVALID" });
  for (const bad of [{ message: "   " }, { message: "x".repeat(2001) }, { message: "a\u0000" }, { category: "visa" }, { backupOptionKey: "" }, { expectedPlanVersion: 0 }])
    assert.deepEqual(await run("log", { ...inputs.log, ...bad }), { ok: false, code: "INVALID" });
  assert.deepEqual([w.notes, w.requests, pushes, events, logs], [[], [], [], [], []]);
  assert.equal(w.bookings[0].status, "scheduled");
});

// --- Book practice ---

const bookInput = (over: Record<string, unknown> = {}) => ({ studentId: STUDENT, mode: "online", date: DATE, time: "11:00", ...over });

test("book: inserts the practice and its booking_staff_practice row, pushes it, logs ids", async () => {
  const r = await mod.bookPracticeForStudent(bookInput(), deps());
  assert.ok(r.ok);
  assert.deepEqual(r.booking, { id: w.bookings[0].id, startsAt: AT, mode: "online", status: "scheduled", purpose: "interview_practice" });
  assert.equal(r.replayed, false);
  assert.deepEqual(w.notes.map((n) => [n.bookingId, n.actor, n.fromStartsAt]), [[r.booking.id, STAFF, null]]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: w.notes[0].id, actorId: STAFF }]);
  assert.deepEqual(events, []);
  assert.equal(logs.length, 1);
});

test("book replay: the same staff member's retry is ok replayed (its row pushed again, no second row); others get BOOKING_EXISTS", async () => {
  const first = await mod.bookPracticeForStudent(bookInput(), deps());
  assert.ok(first.ok);
  const again = await mod.bookPracticeForStudent(bookInput(), deps());
  assert.deepEqual(again, { ...first, replayed: true });
  assert.equal(w.bookings.length, 1);
  assert.equal(w.notes.length, 1);
  assert.deepEqual(pushes.map((p) => p.notificationId), [w.notes[0].id, w.notes[0].id]);
  assert.equal(logs.length, 1);
  const other = await mod.bookPracticeForStudent(bookInput(), deps(OTHER));
  assert.equal(other.ok, false);
  assert.equal(!other.ok && other.code, "BOOKING_EXISTS");
});

test("book: the student's own practice at that slot is never replayed (BOOKING_EXISTS with it), nor any other open booking", async () => {
  w.bookings = [open({ startsAt: AT, mode: "online" })];
  assert.deepEqual(await mod.bookPracticeForStudent(bookInput(), deps()), {
    ok: false, code: "BOOKING_EXISTS",
    openBooking: { id: OLD, startsAt: AT, mode: "online", status: "scheduled", purpose: "interview_practice" },
  });
  w.bookings = [open({ purpose: "consultation" })];
  const r = await mod.bookPracticeForStudent(bookInput(), deps());
  assert.equal(!r.ok && r.code === "BOOKING_EXISTS" && r.openBooking.purpose, "consultation");
  assert.deepEqual([w.notes, pushes], [[], []]);
});

test("book refusals: NOT_FOUND (no checklist, no step), STEP_NOT_OPEN, PRACTICE_DONE, SLOT_UNAVAILABLE, SLOT_TAKEN", async () => {
  const code = async () => {
    const r = await mod.bookPracticeForStudent(bookInput(), deps());
    return r.ok ? "ok" : r.code;
  };
  w.journey = { journeyId: JOURNEY, checklistId: null };
  assert.equal(await code(), "NOT_FOUND");
  reset();
  w.step = null;
  assert.equal(await code(), "NOT_FOUND");
  for (const status of ["locked", "completed", "submitted"]) {
    reset();
    w.step = { id: "s-1", status };
    assert.equal(await code(), "STEP_NOT_OPEN");
  }
  reset();
  w.practiceDone = true;
  assert.equal(await code(), "PRACTICE_DONE");
  reset();
  assert.equal((await mod.bookPracticeForStudent(bookInput({ time: "21:00" }), deps())).ok, false);
  assert.deepEqual(await mod.bookPracticeForStudent(bookInput({ date: "2026-12-30" }), deps()), { ok: false, code: "SLOT_UNAVAILABLE" });
  // Inside the 2-hour lead.
  assert.deepEqual(await mod.bookPracticeForStudent(bookInput({ date: "2026-12-17", time: "10:00" }), deps()), { ok: false, code: "SLOT_UNAVAILABLE" });
  w.takenSlots.add(AT);
  assert.equal(await code(), "SLOT_TAKEN");
  w.takenSlots.clear();
  w.insertRefused = true;
  assert.equal(await code(), "SLOT_UNAVAILABLE");
  assert.deepEqual([w.bookings, w.notes, pushes], [[], [], []]);
});

// --- Move practice ---

const moveInput = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, bookingId: OLD, expectedStartsAt: OLD_AT, mode: "online", date: DATE, time: "11:00", ...over,
});

test("move: cancels the old practice, inserts the new one, one row for the new booking with fromStartsAt, pushed", async () => {
  w.bookings = [open()];
  const r = await mod.movePracticeForStudent(moveInput(), deps());
  assert.ok(r.ok);
  assert.equal(r.replayed, false);
  assert.equal(w.bookings[0].status, "cancelled");
  assert.deepEqual(r.booking, { id: w.bookings[1].id, startsAt: AT, mode: "online", status: "scheduled", purpose: "interview_practice" });
  assert.deepEqual(w.notes.map((n) => [n.bookingId, n.event, n.fromStartsAt]), [[r.booking.id, "booking_staff_practice", OLD_AT]]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: w.notes[0].id, actorId: STAFF }]);
  assert.match(logs[0], new RegExp(`^move_practice_for_student actor=${STAFF} student=${STUDENT} journey=${JOURNEY} from=${OLD} booking=`));
});

test("move replay: a retried move is ok replayed (no second write, row pushed again); another staff member's retry is NOT_FOUND", async () => {
  w.bookings = [open()];
  const first = await mod.movePracticeForStudent(moveInput(), deps());
  assert.ok(first.ok);
  assert.deepEqual(await mod.movePracticeForStudent(moveInput(), deps()), { ...first, replayed: true });
  assert.equal(w.bookings.length, 2);
  assert.equal(w.notes.length, 1);
  assert.equal(pushes.length, 2);
  assert.deepEqual(await mod.movePracticeForStudent(moveInput(), deps(OTHER)), { ok: false, code: "NOT_FOUND" });
});

// Security #1: the replay is bound to the booking the move replaced, not any cancelled practice from that start.
test("move replay: a retry naming another cancelled practice from the same start is NOT_FOUND, never a replay", async () => {
  const EARLIER = u(2);
  w.bookings = [open({ id: EARLIER, status: "cancelled" }), open()];
  const first = await mod.movePracticeForStudent(moveInput(), deps());
  assert.ok(first.ok);
  assert.deepEqual(await mod.movePracticeForStudent(moveInput({ bookingId: EARLIER }), deps()), { ok: false, code: "NOT_FOUND" });
  assert.equal(pushes.length, 1);
  assert.deepEqual(await mod.movePracticeForStudent(moveInput(), deps()), { ...first, replayed: true });
});

test("move: the new slot refused rolls the cancel back whole (SLOT_TAKEN / SLOT_UNAVAILABLE); nothing written", async () => {
  w.bookings = [open()];
  w.takenSlots.add(AT);
  assert.deepEqual(await mod.movePracticeForStudent(moveInput(), deps()), { ok: false, code: "SLOT_TAKEN" });
  w.takenSlots.clear();
  w.insertRefused = true;
  assert.deepEqual(await mod.movePracticeForStudent(moveInput(), deps()), { ok: false, code: "SLOT_UNAVAILABLE" });
  assert.deepEqual(w.bookings, [open()]);
  assert.deepEqual([w.notes, pushes, logs], [[], [], []]);
});

test("move refusals: NOT_PRACTICE, NOT_FOUND (closed or unknown), BOOKING_CHANGED, STEP_NOT_OPEN, PRACTICE_DONE, same slot INVALID", async () => {
  const code = async (over: Record<string, unknown> = {}) => {
    const r = await mod.movePracticeForStudent(moveInput(over), deps());
    return r.ok ? "ok" : r.code;
  };
  w.bookings = [open({ purpose: "consultation" })];
  assert.equal(await code(), "NOT_PRACTICE");
  for (const status of ["completed", "no_show", "cancelled"] as const) {
    w.bookings = [open({ status })];
    assert.equal(await code(), "NOT_FOUND");
  }
  w.bookings = [];
  assert.equal(await code(), "NOT_FOUND");
  w.bookings = [open({ startsAt: "2026-12-18T05:30:00.000Z" })];
  assert.equal(await code(), "BOOKING_CHANGED");
  w.bookings = [open()];
  w.step = { id: "s-1", status: "completed" };
  assert.equal(await code(), "STEP_NOT_OPEN");
  w.step = { id: "s-1", status: "current" };
  w.practiceDone = true;
  assert.equal(await code(), "PRACTICE_DONE");
  w.practiceDone = false;
  assert.equal(await code({ date: DATE, time: "10:00", mode: "online" }), "INVALID");
  assert.deepEqual([w.bookings, w.notes], [[open()], []]);
  // A different mode at the same start is a move.
  assert.equal(await code({ date: DATE, time: "10:00", mode: "office" }), "ok");
});

// --- Log a plan change request ---

const logInput = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, category: "school", message: "  Busan is closer  ", expectedPlanVersion: 2, ...over,
});

test("log: inserts the request as the student's with logged_by staff; no chat event, no push; ids-only log", async () => {
  const r = await mod.logPlanChangeForStudent(logInput({ backupOptionKey: "bk-1" }), deps());
  assert.deepEqual(r, { ok: true, requestId: w.requests[0].id, replayed: false });
  assert.deepEqual(w.requests.map((q) => [q.requestedBy, q.loggedBy]), [[STUDENT, STAFF]]);
  assert.deepEqual([events, pushes], [[], []]);
  assert.deepEqual(logs, [`log_plan_change_for_student actor=${STAFF} student=${STUDENT} journey=${JOURNEY} request=${w.requests[0].id}`]);
});

test("log replay: this staff member's pending row with the same content is ok replayed; anything else CHANGE_PENDING", async () => {
  const pending: PendingRequest = {
    id: u(50), loggedBy: STAFF, sourcePlanVersion: 2, category: "school", message: "Busan is closer", backupOptionKey: null,
  };
  w.pending = pending;
  assert.deepEqual(await mod.logPlanChangeForStudent(logInput(), deps()), { ok: true, requestId: u(50), replayed: true });
  assert.deepEqual(logs, []);
  for (const p of [{ ...pending, loggedBy: null }, { ...pending, loggedBy: OTHER }, { ...pending, message: "other" }, { ...pending, sourcePlanVersion: 1 }, { ...pending, backupOptionKey: "bk-1" }]) {
    w.pending = p;
    assert.deepEqual(await mod.logPlanChangeForStudent(logInput(), deps()), { ok: false, code: "CHANGE_PENDING" });
  }
  assert.deepEqual(w.requests, []);
});

test("log refusals: NOT_FOUND, PLAN_NOT_SENT, STALE_PLAN, UNKNOWN_BACKUP, a racing student request CHANGE_PENDING", async () => {
  const code = async (over: Record<string, unknown> = {}) => {
    const r = await mod.logPlanChangeForStudent(logInput(over), deps());
    return r.ok ? "ok" : r.code;
  };
  w.journey = null;
  assert.equal(await code(), "NOT_FOUND");
  reset();
  for (const status of [null, "draft"]) {
    w.plan = { status, version: status ? 2 : null };
    assert.equal(await code(), "PLAN_NOT_SENT");
  }
  w.plan = { status: "sent", version: 3 };
  assert.equal(await code(), "STALE_PLAN");
  w.plan = { status: "sent", version: 2 };
  assert.equal(await code({ backupOptionKey: "nope" }), "UNKNOWN_BACKUP");
  w.uniqueOnInsert = true;
  assert.equal(await code(), "CHANGE_PENDING");
  assert.deepEqual([w.requests, logs], [[], []]);
});
