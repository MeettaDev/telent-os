import assert from "node:assert/strict";
import { StudentDeactivatedError } from "./student-deactivated";
import { before, beforeEach, test } from "node:test";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { testEnv } from "./auth-test-utils";
import type {
  LockedBooking,
  LockedJourney,
  OutcomeRow,
  OutcomeStore,
  OutcomeTx,
  WalkInState,
} from "./consultation-outcome";
import type { StudentPush } from "./student-push";

let mod: typeof import("./consultation-outcome");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./consultation-outcome");
});

const BOOKING = "7330b90e-a655-4607-a528-403ee4e66c63";
const STARTS = "2026-10-05T03:30:00.000Z"; // Oct 5 10:00 Yangon
const NOW = Date.parse("2026-10-05T06:00:00.000Z"); // Oct 5 12:30 Yangon
const STAFF = 7;

let staff: { userId: number } | null;
let booking: LockedBooking | null;
let journey: LockedJourney | null;
let walkIn: WalkInState;
let routeActive: boolean;
let slot: { taken: boolean; blocked: boolean };
let failMove: unknown;
let events: string[];
let outcomes: OutcomeRow[];
let nextActions: unknown[];
let journeyActive: boolean;
let logged: string[];
let posted: [number, ChatEvent][];
let postResult: "sent" | "failed";
/** 19.1: student rows written in the transaction; 27.1: the pushes scheduled after the commit. */
let notes: Parameters<OutcomeTx["notify"]>[0][];
let pushed: StudentPush[];
/** 27.1: the row's key already exists (another entry point wrote it): notify inserts nothing. */
let noteExists: boolean;
/** 16.1: the student carries the deactivated marker. */
let closed: boolean;
/** 19.3: the stored student rows by `${bookingId}:${event}` (a move: `move:${moveId}`): id, who wrote it, its notified. */
let stored: Map<string, { id: string; actorId: number; notified: boolean }>;
let nowAt: number;

const store: OutcomeStore = {
  async transact(fn) {
    events.push("begin");
    const result = await fn({
      async guardStudent(studentId) {
        events.push(`guard:${studentId}`);
        if (closed) throw new StudentDeactivatedError();
      },
      async lockBooking(studentId, bookingId) {
        events.push(`lock:${studentId}:${bookingId}`);
        return booking;
      },
      async lockJourney(studentId) {
        events.push(`lockJourney:${studentId}`);
        return journey;
      },
      async walkInState(journeyId, startsAt) {
        events.push(`walkInState:${journeyId}:${startsAt}`);
        return walkIn;
      },
      async routeActive(routeId) {
        events.push(`route:${routeId}`);
        return routeActive;
      },
      async slot(startsAt, bookingId) {
        events.push(`slot:${startsAt}:${bookingId}`);
        return slot;
      },
      async setBooking(bookingId, change) {
        if ("startsAt" in change && failMove) throw failMove;
        events.push(`setBooking:${bookingId}:${JSON.stringify(change)}`);
      },
      async insertWalkIn(row) {
        events.push(`insertWalkIn:${JSON.stringify(row)}`);
        return "b-new";
      },
      async insertOutcome(row) {
        outcomes.push(row);
        return `o-${outcomes.length}`;
      },
      async notify(row) {
        // Inside the transaction (the fake logs "commit" after fn returns).
        assert.notEqual(events.at(-1), "commit");
        notes.push(row);
        return noteExists ? null : `n-${notes.length}`;
      },
      async setNextAction(journeyId, staffId, next) {
        nextActions.push({ journeyId, staffId, next });
        return journeyActive;
      },
      async studentClosed() {
        return closed;
      },
      async notification(bookingId, event, moveId) {
        return stored.get(moveId ? `move:${moveId}` : `${bookingId}:${event}`) ?? null;
      },
    });
    events.push("commit");
    return result;
  },
};

beforeEach(() => {
  staff = { userId: STAFF };
  booking = {
    bookingId: BOOKING,
    journeyId: "j-1",
    status: "scheduled",
    startsAt: STARTS,
    started: true,
    planSent: false,
    latest: null,
    purpose: "consultation",
    mode: "online",
  };
  journey = { journeyId: "j-1", planSent: false };
  walkIn = { future: false, open: false, recorded: null, done: false };
  routeActive = true;
  slot = { taken: false, blocked: false };
  failMove = null;
  events = [];
  outcomes = [];
  nextActions = [];
  journeyActive = true;
  logged = [];
  posted = [];
  postResult = "sent";
  closed = false;
  notes = [];
  pushed = [];
  noteExists = false;
  stored = new Map();
  nowAt = NOW;
});

const actions = () =>
  mod.createOutcomeActions({
    getStaff: async () => staff,
    store,
    log: (line) => logged.push(line),
    now: () => nowAt,
    postEvent: async (studentId, event) => {
      // Never inside the transaction: the fake store has already logged "commit".
      assert.equal(events.at(-1), "commit");
      posted.push([studentId, event]);
      return postResult;
    },
    push: (p) => {
      assert.equal(events.at(-1), "commit");
      pushed.push(p);
    },
  });
const pushOf = (notificationId: string): StudentPush => ({ studentId: 21, notificationId, actorId: STAFF });

const completed = (over: Record<string, unknown> = {}) => ({
  studentId: 21,
  bookingId: BOOKING,
  expectedStartsAt: STARTS,
  result: "completed",
  outcome: "ready_for_plan",
  routeId: "d2",
  notes: "  Wants D-2 caregiver.  ",
  ...over,
});
const noShow = (over: Record<string, unknown> = {}) => ({
  studentId: 21,
  bookingId: BOOKING,
  expectedStartsAt: STARTS,
  result: "no_show",
  ...over,
});
const move = (over: Record<string, unknown> = {}) => ({
  studentId: 21,
  bookingId: BOOKING,
  expectedStartsAt: STARTS,
  date: "2026-10-06",
  hour: 14,
  ...over,
});
const walk = (over: Record<string, unknown> = {}) => ({
  studentId: 21,
  date: "2026-10-05",
  hour: 10,
  mode: "office",
  outcome: "not_now",
  ...over,
});
const walkInRow = (over: Partial<NonNullable<WalkInState["recorded"]>> = {}) => ({
  result: "completed" as const,
  outcome: "not_now" as const,
  routeId: null,
  notes: null,
  recordedBy: STAFF,
  fresh: true,
  id: "o-1",
  previousStartsAt: null,
  newStartsAt: null,
  ...over,
});
const fresh = (over: Partial<NonNullable<LockedBooking["latest"]>> = {}) => ({
  result: "completed" as const,
  outcome: "ready_for_plan" as const,
  routeId: "d2",
  notes: "Wants D-2 caregiver.",
  recordedBy: STAFF,
  fresh: true,
  id: "o-1",
  previousStartsAt: null,
  newStartsAt: null,
  ...over,
});

// --- access and input ---

test("no staff session is FORBIDDEN before validation or any read", async () => {
  staff = null;
  const a = actions();
  for (const call of [
    a.recordOutcome({ junk: 1 }),
    a.changeOutcome({}),
    a.rescheduleBooking({}),
    a.recordWalkIn({}),
  ])
    assert.deepEqual(await call, { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(events, []);
});

test("bad input is INVALID without opening a transaction", async () => {
  const bad = [
    completed({ outcome: undefined }),
    completed({ outcome: "maybe" }),
    completed({ routeId: null }), // Ready for a plan needs a route
    completed({ routeId: "  " }),
    completed({ notes: "x".repeat(2001) }),
    completed({ bookingId: "b-1" }),
    completed({ expectedStartsAt: "yesterday" }),
    completed({ studentId: 0 }),
    completed({ recordedBy: 1 }),
    completed({ result: "cancelled" }),
    noShow({ outcome: "not_now" }),
    noShow({ routeId: "d2" }),
  ];
  for (const value of bad)
    assert.deepEqual(await actions().recordOutcome(value), { ok: false, code: "INVALID" }, JSON.stringify(value));
  assert.deepEqual(events, []);
});

test("notes are trimmed, blank is null, and 2000 characters after trimming pass", async () => {
  await actions().recordOutcome(completed({ notes: `  ${"x".repeat(2000)}  ` }));
  assert.equal(outcomes[0].notes, "x".repeat(2000));
  booking = { ...booking!, status: "scheduled" };
  await actions().recordOutcome(completed({ outcome: "not_now", routeId: undefined, notes: "   " }));
  assert.equal(outcomes[1].notes, null);
  assert.equal(outcomes[1].routeId, null);
});

// --- record outcome on a booked call ---

test("Completed: completes the booking, adds the row and sets Write your plan +2 days", async () => {
  const result = await actions().recordOutcome(completed());
  assert.deepEqual(result, { ok: true, next: { key: "writePlan", due: "2026-10-07" }, kept: false });
  assert.deepEqual(events, [
    "begin",
    `lock:21:${BOOKING}`,
    "route:d2",
    `setBooking:${BOOKING}:${JSON.stringify({ status: "completed", staffId: STAFF })}`,
    "commit",
  ]);
  assert.deepEqual(outcomes, [
    {
      bookingId: BOOKING,
      journeyId: "j-1",
      result: "completed",
      outcome: "ready_for_plan",
      routeId: "d2",
      notes: "Wants D-2 caregiver.",
      previousStartsAt: null,
      newStartsAt: null,
      recordedBy: STAFF,
    },
  ]);
  assert.deepEqual(nextActions, [
    { journeyId: "j-1", staffId: STAFF, next: { text: "Write your plan", due: "2026-10-07" } },
  ]);
  assert.deepEqual(logged, [
    `consultation.outcome_recorded student=21 booking=${BOOKING} result=completed by=${STAFF}`,
  ]);
});

test("each outcome sets the next action in the table; Not eligible clears it", async () => {
  const cases: Array<[string, unknown]> = [
    ["needs_help_choosing", { text: "Follow-up call", due: "2026-10-08" }],
    ["not_now", { text: "Check back", due: "2026-11-04" }],
    ["not_eligible", null],
  ];
  for (const [outcome, next] of cases) {
    nextActions = [];
    booking = { ...booking!, status: "scheduled" };
    const result = await actions().recordOutcome(completed({ outcome, routeId: null }));
    assert.equal(result.ok, true, outcome);
    assert.deepEqual(nextActions, [{ journeyId: "j-1", staffId: STAFF, next }], outcome);
  }
});

test("Completed before the start time is allowed; a changed start is BOOKING_CHANGED", async () => {
  booking = { ...booking!, started: false };
  assert.equal((await actions().recordOutcome(completed())).ok, true);
  outcomes.length = 0;
  nextActions.length = 0;
  booking = { ...booking!, startsAt: "2026-10-06T07:30:00.000Z", started: true };
  assert.deepEqual(await actions().recordOutcome(completed()), { ok: false, code: "BOOKING_CHANGED" });
  assert.deepEqual(outcomes, []);
  assert.deepEqual(nextActions, []);
});

test("Completed on a booking cancelled or no-show elsewhere is BOOKING_CHANGED", async () => {
  for (const status of ["cancelled", "no_show"] as const) {
    booking = { ...booking!, status };
    assert.deepEqual(await actions().recordOutcome(completed()), { ok: false, code: "BOOKING_CHANGED" }, status);
  }
  assert.deepEqual(outcomes, []);
});

test("Completed on a booking already completed elsewhere still adds the row (latest wins)", async () => {
  booking = { ...booking!, status: "completed" };
  const result = await actions().recordOutcome(completed());
  assert.equal(result.ok, true);
  assert.equal(outcomes.length, 1);
  assert.ok(!events.some((e) => e.startsWith("setBooking")));
});

test("a booking of another student or a staff id is NOT_FOUND", async () => {
  booking = null;
  assert.deepEqual(await actions().recordOutcome(completed({ studentId: 3 })), { ok: false, code: "NOT_FOUND" });
});

test("an inactive route is ROUTE_UNAVAILABLE and writes nothing", async () => {
  routeActive = false;
  assert.deepEqual(await actions().recordOutcome(completed()), { ok: false, code: "ROUTE_UNAVAILABLE" });
  assert.deepEqual(outcomes, []);
  assert.ok(!events.some((e) => e.startsWith("setBooking")));
});

test("a double tap is a no-op success: same row by the same staff under 60 s", async () => {
  booking = { ...booking!, status: "completed", latest: fresh() };
  const result = await actions().recordOutcome(completed());
  assert.deepEqual(result, { ok: true, next: { key: "writePlan", due: "2026-10-07" }, kept: false });
  assert.deepEqual(outcomes, []);
  assert.deepEqual(nextActions, []);
  assert.deepEqual(logged, []);
});

test("not a retry: older than 60 s, other staff, or other notes add a row", async () => {
  for (const latest of [fresh({ fresh: false }), fresh({ recordedBy: 9 }), fresh({ notes: null }), fresh({ routeId: "e7" })]) {
    outcomes = [];
    booking = { ...booking!, status: "completed", latest };
    await actions().recordOutcome(completed());
    assert.equal(outcomes.length, 1, JSON.stringify(latest));
  }
});

test("two staff save at once: both rows stored (the second sees the first, by other staff)", async () => {
  booking = { ...booking!, status: "completed", latest: fresh({ recordedBy: 9 }) };
  assert.equal((await actions().recordOutcome(completed())).ok, true);
  assert.equal(outcomes.length, 1);
});

test("after a plan was sent the row is added and the next action stays", async () => {
  booking = { ...booking!, status: "completed", planSent: true };
  const result = await actions().recordOutcome(completed());
  assert.deepEqual(result, { ok: true, next: null, kept: true });
  assert.equal(outcomes.length, 1);
  assert.deepEqual(nextActions, []);
});

// --- no-show ---

test("No-show marks the booking, adds the row and sets Rebook consultation +1 day", async () => {
  const result = await actions().recordOutcome(noShow({ notes: " No answer " }));
  assert.deepEqual(result, { ok: true, next: { key: "rebook", due: "2026-10-06" }, kept: false });
  assert.ok(events.includes(`setBooking:${BOOKING}:${JSON.stringify({ status: "no_show" })}`));
  assert.equal(outcomes[0].result, "no_show");
  assert.equal(outcomes[0].outcome, null);
  assert.equal(outcomes[0].notes, "No answer");
  assert.deepEqual(nextActions, [
    { journeyId: "j-1", staffId: STAFF, next: { text: "Rebook consultation", due: "2026-10-06" } },
  ]);
});

test("No-show before the start is NOT_STARTED", async () => {
  booking = { ...booking!, started: false };
  assert.deepEqual(await actions().recordOutcome(noShow()), { ok: false, code: "NOT_STARTED" });
});

test("No-show on a booking marked no-show on the Consultations page adds the row and next action", async () => {
  booking = { ...booking!, status: "no_show" };
  assert.equal((await actions().recordOutcome(noShow())).ok, true);
  assert.equal(outcomes.length, 1);
  assert.equal(nextActions.length, 1);
  assert.ok(!events.some((e) => e.startsWith("setBooking")));
});

test("No-show on a booking completed or cancelled elsewhere is BOOKING_CHANGED", async () => {
  for (const status of ["completed", "cancelled"] as const) {
    booking = { ...booking!, status };
    assert.deepEqual(await actions().recordOutcome(noShow()), { ok: false, code: "BOOKING_CHANGED" }, status);
  }
  booking = { ...booking!, status: "no_show", latest: fresh({ result: "no_show", outcome: null, routeId: null, recordedBy: 9, notes: null }) };
  assert.deepEqual(await actions().recordOutcome(noShow()), { ok: false, code: "BOOKING_CHANGED" });
  assert.deepEqual(outcomes, []);
});

test("No-show retry is a no-op success", async () => {
  booking = {
    ...booking!,
    status: "no_show",
    latest: fresh({ result: "no_show", outcome: null, routeId: null, notes: null }),
  };
  assert.deepEqual(await actions().recordOutcome(noShow()), {
    ok: true,
    next: { key: "rebook", due: "2026-10-06" },
    kept: false,
  });
  assert.deepEqual(outcomes, []);
});

// --- change outcome ---

test("Change outcome adds a new row on the completed booking and resets the next action", async () => {
  booking = { ...booking!, status: "completed", latest: fresh({ fresh: false }) };
  const result = await actions().changeOutcome({
    studentId: 21,
    bookingId: BOOKING,
    outcome: "needs_help_choosing",
  });
  assert.deepEqual(result, { ok: true, next: { key: "followUpCall", due: "2026-10-08" }, kept: false });
  assert.equal(outcomes[0].outcome, "needs_help_choosing");
});

test("Change outcome on a booking that is not completed is BOOKING_CHANGED", async () => {
  assert.deepEqual(
    await actions().changeOutcome({ studentId: 21, bookingId: BOOKING, outcome: "not_now" }),
    { ok: false, code: "BOOKING_CHANGED" },
  );
});

// --- reschedule / moved ---

const NEW = "2026-10-06T07:30:00.000Z"; // Oct 6 14:00 Yangon

test("reschedule moves the same booking and records moved with old and new times", async () => {
  booking = { ...booking!, status: "delayed", started: false };
  const result = await actions().rescheduleBooking(move());
  assert.deepEqual(result, { ok: true, next: null, kept: true });
  assert.deepEqual(events, [
    "begin",
    "guard:21",
    `lock:21:${BOOKING}`,
    `slot:${NEW}:${BOOKING}`,
    `setBooking:${BOOKING}:${JSON.stringify({ startsAt: NEW })}`,
    "commit",
  ]);
  assert.deepEqual(outcomes[0], {
    bookingId: BOOKING,
    journeyId: "j-1",
    result: "moved",
    outcome: null,
    routeId: null,
    notes: null,
    previousStartsAt: STARTS,
    newStartsAt: NEW,
    recordedBy: STAFF,
  });
  assert.deepEqual(nextActions, []);
  assert.deepEqual(logged, [
    `consultation.rescheduled student=21 booking=${BOOKING} by=${STAFF}`,
  ]);
});

test("Moved in the Record outcome sheet is the same reschedule", async () => {
  assert.deepEqual(await actions().recordOutcome({ ...move(), result: "moved" }), {
    ok: true,
    next: null,
    kept: true,
  });
  assert.equal(outcomes[0].result, "moved");
});

test("reschedule input: same time, past time, off-grid hour or bad date is INVALID", async () => {
  // 19.3: a past time reads the booking (a landed move's retry is ok) but writes nothing.
  assert.deepEqual(await actions().rescheduleBooking(move({ date: "2026-10-05", hour: 12 })), { ok: false, code: "INVALID" });
  assert.deepEqual(events, ["begin", `lock:21:${BOOKING}`, "commit"]);
  events = [];
  for (const value of [
    move({ date: "2026-10-05", hour: 10 }), // same as the current start
    move({ hour: 8 }),
    move({ hour: 21 }),
    move({ hour: 14.5 }),
    move({ date: "2026-02-30" }),
  ])
    assert.deepEqual(await actions().rescheduleBooking(value), { ok: false, code: "INVALID" }, JSON.stringify(value));
  assert.deepEqual(events, []);
});

test("reschedule retry: the booking already starts at the new time is a no-op success", async () => {
  booking = { ...booking!, startsAt: NEW };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: true, next: null, kept: true });
  assert.deepEqual(outcomes, []);
});

test("reschedule a booking completed, cancelled or moved elsewhere is BOOKING_CHANGED", async () => {
  const changed: LockedBooking[] = [
    { ...booking!, status: "completed" },
    { ...booking!, status: "cancelled" },
    { ...booking!, status: "no_show" },
    { ...booking!, startsAt: "2026-10-07T03:30:00.000Z" },
  ];
  for (const b of changed) {
    booking = b;
    assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "BOOKING_CHANGED" }, JSON.stringify(b));
  }
  // The student cancelled and rebooked: the old booking is cancelled, the new one is never touched.
  assert.ok(!events.some((e) => e.startsWith("setBooking")));
});

test("reschedule into a blocked or taken slot is refused", async () => {
  slot = { taken: false, blocked: true };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "BLOCKED" });
  slot = { taken: true, blocked: false };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "SLOT_TAKEN" });
  assert.deepEqual(outcomes, []);
});

test("reschedule: a slot taken between the check and the write (unique violation) is SLOT_TAKEN", async () => {
  failMove = { code: "P2002" };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "SLOT_TAKEN" });
});

test("reschedule: other errors reject (the transaction rolls back)", async () => {
  failMove = new Error("boom");
  await assert.rejects(actions().rescheduleBooking(move()), /boom/);
});

// --- walk-in ---

test("walk-in creates the completed booking and the outcome together", async () => {
  const result = await actions().recordWalkIn(walk({ notes: " walked in " }));
  assert.deepEqual(result, { ok: true, next: { key: "checkBack", due: "2026-11-04" }, kept: false });
  assert.deepEqual(events, [
    "begin",
    "guard:21",
    "lockJourney:21",
    `walkInState:j-1:${STARTS}`,
    `insertWalkIn:${JSON.stringify({ journeyId: "j-1", mode: "office", startsAt: STARTS, staffId: STAFF })}`,
    "commit",
  ]);
  assert.deepEqual(outcomes[0], {
    bookingId: "b-new",
    journeyId: "j-1",
    result: "completed",
    outcome: "not_now",
    routeId: null,
    notes: "walked in",
    previousStartsAt: null,
    newStartsAt: null,
    recordedBy: STAFF,
  });
  assert.equal(nextActions.length, 1);
  assert.deepEqual(logged, [
    `consultation.outcome_recorded student=21 booking=b-new result=completed by=${STAFF} walk_in=1`,
  ]);
});

test("walk-in input: future time, off-grid hour, bad mode or missing outcome is INVALID", async () => {
  for (const value of [
    walk({ hour: 13 }), // 13:00 Yangon is after now (12:30)
    walk({ hour: 8 }),
    walk({ mode: "phone" }),
    walk({ outcome: undefined }),
    walk({ outcome: "ready_for_plan" }),
  ])
    assert.deepEqual(await actions().recordWalkIn(value), { ok: false, code: "INVALID" }, JSON.stringify(value));
  assert.deepEqual(events, []);
});

test("walk-in keeps the 04.1 rules: no journey, open booking, recorded retry, already done", async () => {
  journey = null;
  assert.deepEqual(await actions().recordWalkIn(walk()), { ok: false, code: "NO_JOURNEY" });
  journey = { journeyId: "j-1", planSent: false };
  const cases: Array<[WalkInState, unknown]> = [
    [{ future: true, open: false, recorded: null, done: false }, { ok: false, code: "INVALID" }],
    [{ future: false, open: true, recorded: null, done: false }, { ok: false, code: "OPEN_BOOKING" }],
    [
      { future: false, open: false, recorded: walkInRow(), done: true },
      { ok: true, next: { key: "checkBack", due: "2026-11-04" }, kept: false },
    ],
    [{ future: false, open: false, recorded: null, done: true }, { ok: false, code: "ALREADY_DONE" }],
  ];
  for (const [state, expected] of cases) {
    walkIn = state;
    assert.deepEqual(await actions().recordWalkIn(walk()), expected, JSON.stringify(state));
  }
  assert.deepEqual(outcomes, []);
  assert.deepEqual(nextActions, []);
});

test("walk-in with an inactive route is ROUTE_UNAVAILABLE", async () => {
  routeActive = false;
  assert.deepEqual(await actions().recordWalkIn(walk({ outcome: "ready_for_plan", routeId: "d2" })), {
    ok: false,
    code: "ROUTE_UNAVAILABLE",
  });
  assert.ok(!events.some((e) => e.startsWith("insertWalkIn")));
});

test("a journey closed under the save (next action updates no row) rolls back as BOOKING_CHANGED", async () => {
  journeyActive = false;
  assert.deepEqual(await actions().recordOutcome(completed()), { ok: false, code: "BOOKING_CHANGED" });
  assert.ok(!events.includes("commit"), "the transaction threw, so the store rolls it back");
  assert.deepEqual(await actions().recordWalkIn(walk()), { ok: false, code: "BOOKING_CHANGED" });
  assert.deepEqual(logged, []);
});

test("walk-in at a completed booking's time is a retry only when its latest completed row matches", async () => {
  const notRetries = [
    null, // no outcome row on that booking
    walkInRow({ fresh: false }),
    walkInRow({ recordedBy: 9 }),
    walkInRow({ outcome: "needs_help_choosing" }),
    walkInRow({ notes: "other" }),
  ];
  for (const recorded of notRetries) {
    walkIn = { future: false, open: false, recorded, done: true };
    assert.deepEqual(await actions().recordWalkIn(walk()), { ok: false, code: "ALREADY_DONE" }, JSON.stringify(recorded));
  }
  assert.deepEqual(outcomes, []);
});

test("No-show on a moved booking marked no-show on the Consultations page still gets its row and Rebook", async () => {
  booking = {
    ...booking!,
    status: "no_show",
    latest: fresh({ result: "moved", outcome: null, routeId: null, notes: null, fresh: false }),
  };
  assert.deepEqual(await actions().recordOutcome(noShow()), {
    ok: true,
    next: { key: "rebook", due: "2026-10-06" },
    kept: false,
  });
  assert.equal(outcomes[0].result, "no_show");
  assert.equal(nextActions.length, 1);
});

// A deactivated recorder never becomes the owner: the COALESCE fallback takes only an active
// staff member, locked so a racing deactivation waits (its owner clear then sees this row).
test("sqlOutcomeTx: setNextAction makes only an active staff recorder the owner", async () => {
  const sql: string[] = [];
  const tx = mod.sqlOutcomeTx(async (query) => {
    sql.push(query.sql.replace(/\s+/g, " "));
    return [{ id: "j-1" }];
  });
  await tx.setNextAction("j-1", 3, null);
  assert.match(
    sql[0],
    /owner_id = COALESCE\(owner_id, \(SELECT id FROM users WHERE id = \?::int AND role IN \('admin', 'super_admin'\) AND "deactivatedAt" IS NULL FOR SHARE\)\)/,
  );
});

test("09.0 practice booking: no outcome (NOT_FOUND) and no reschedule (PRACTICE_NOT_RESCHEDULABLE); nothing written", async () => {
  booking = { ...booking!, purpose: "interview_practice" };
  assert.deepEqual(await actions().recordOutcome(completed()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "PRACTICE_NOT_RESCHEDULABLE" });
  assert.deepEqual(outcomes, []);
  assert.ok(!events.some((e) => e.startsWith("setBooking")));
});

// --- 13.3 chat events ---

test("13.3 Completed posts consultation_completed once, after commit, with the staff id", async () => {
  await actions().recordOutcome(completed());
  assert.deepEqual(posted, [[21, { kind: "consultation_completed", bookingId: BOOKING, startsAt: STARTS, mode: "online", actorId: STAFF }]]);
});

test("13.3 No-show posts consultation_no_show; a correction posts the new kind", async () => {
  await actions().recordOutcome(noShow());
  booking = { ...booking!, status: "completed" };
  await actions().changeOutcome({ studentId: 21, bookingId: BOOKING, outcome: "not_now", routeId: null, notes: null });
  assert.deepEqual(posted.map(([id, e]) => [id, e.kind]), [[21, "consultation_no_show"], [21, "consultation_completed"]]);
  assert.equal(posted[0][1].kind === "consultation_no_show" && posted[0][1].actorId, STAFF);
});

test("13.3 reschedule posts consultation_rescheduled with the new and previous start", async () => {
  await actions().rescheduleBooking(move());
  assert.deepEqual(posted, [
    [21, { kind: "consultation_rescheduled", bookingId: BOOKING, startsAt: NEW, previousStartsAt: STARTS, mode: "online", moveId: "o-1", actorId: STAFF }],
  ]);
});

test("13.3 walk-in posts consultation_completed for the new booking", async () => {
  await actions().recordWalkIn(walk());
  assert.deepEqual(posted, [[21, { kind: "consultation_completed", bookingId: "b-new", startsAt: STARTS, mode: "office", actorId: STAFF }]]);
});

test("13.3 a chat failure never changes the result", async () => {
  postResult = "failed";
  const result = await actions().recordOutcome(completed());
  assert.equal(result.ok, true);
  assert.equal(posted.length, 1);
});

test("13.3 refused, retried, rolled-back or forbidden saves post nothing", async () => {
  booking = { ...booking!, started: false };
  await actions().recordOutcome(noShow()); // NOT_STARTED
  booking = { ...booking!, started: true, latest: fresh() };
  await actions().recordOutcome(completed()); // a booking not completed under a matching row: no re-post
  booking = { ...booking!, latest: null, startsAt: NEW };
  await actions().rescheduleBooking(move()); // at the new time with no move row: no re-post
  booking = { ...booking!, startsAt: STARTS };
  slot = { taken: true, blocked: false };
  await actions().rescheduleBooking(move()); // SLOT_TAKEN
  journeyActive = false;
  await actions().recordOutcome(noShow()); // rolled back
  staff = null;
  await actions().recordOutcome(completed()); // FORBIDDEN
  assert.deepEqual(posted, []);
});

// --- 19.1 student rows and push ---

test("19.1 Completed / No-show: the row is written in the transaction with the tick; the line pushes only when ticked", async () => {
  await actions().recordOutcome(completed({ notifyStudent: true }));
  booking = { ...booking!, status: "scheduled" };
  await actions().recordOutcome(noShow());
  assert.deepEqual(notes, [
    { bookingId: BOOKING, event: "booking_completed", actorId: STAFF, notified: true },
    { bookingId: BOOKING, event: "booking_no_show", actorId: STAFF, notified: false },
  ]);
  // 27.1: each row this call inserted goes to the sender, which pushes only the notified one.
  assert.deepEqual(pushed, [pushOf("n-1"), pushOf("n-2")]);
});

test("27.1 a second entry point that finds the row already written (Complete on the Consultations page, then record) pushes nothing", async () => {
  noteExists = true;
  booking = { ...booking!, status: "no_show", latest: null };
  await actions().recordOutcome(noShow({ notifyStudent: true }));
  assert.equal(notes.length, 1);
  assert.equal(posted.length, 1);
  assert.deepEqual(pushed, []);
});

test("19.1 Move always pushes; its row and line are keyed on the moved outcome row", async () => {
  await actions().rescheduleBooking(move());
  assert.deepEqual(notes, [
    { bookingId: BOOKING, event: "booking_staff_moved", actorId: STAFF, notified: true, move: { id: "o-1", fromStartsAt: STARTS } },
  ]);
  assert.deepEqual(pushed, [pushOf("n-1")]);
});

test("19.1 Change outcome and walk-in write no row, never push and take no tickbox; a bad tickbox is INVALID", async () => {
  booking = { ...booking!, status: "completed" };
  await actions().changeOutcome({ studentId: 21, bookingId: BOOKING, outcome: "not_now", routeId: null, notes: null });
  await actions().recordWalkIn(walk());
  assert.deepEqual(notes, []);
  assert.equal(posted.length, 2);
  assert.deepEqual(pushed, []);
  assert.deepEqual(
    await actions().changeOutcome({ studentId: 21, bookingId: BOOKING, outcome: "not_now", routeId: null, notes: null, notifyStudent: true }),
    { ok: false, code: "INVALID" },
  );
  assert.deepEqual(await actions().recordOutcome(completed({ notifyStudent: 1 })), { ok: false, code: "INVALID" });
  assert.deepEqual(await actions().recordWalkIn(walk({ notifyStudent: true })), { ok: false, code: "INVALID" });
});

test("19.1 a retry or refusal writes no row", async () => {
  booking = { ...booking!, latest: fresh() };
  await actions().recordOutcome(completed({ notifyStudent: true })); // a double tap
  booking = { ...booking!, latest: null, started: false };
  await actions().recordOutcome(noShow({ notifyStudent: true })); // NOT_STARTED
  booking = { ...booking!, startsAt: NEW, started: true };
  await actions().rescheduleBooking(move()); // already moved
  assert.deepEqual(notes, []);
});

// 16.1 (user decision): a past booking's outcome still records on a deactivated student; moving a
// booking or a walk-in is refused after the journey and student locks, before the booking lock.
test("16.1: a past booking's outcome, no-show and change of outcome still record on a deactivated student", async () => {
  closed = true;
  const kept = { ok: true, next: null, kept: true };
  assert.deepEqual(await actions().recordOutcome(completed()), kept);
  assert.equal(outcomes.length, 1);
  booking = { ...booking!, status: "no_show", latest: null };
  assert.deepEqual(await actions().recordOutcome(noShow()), kept);
  booking = { ...booking!, status: "completed" };
  assert.deepEqual(await actions().changeOutcome({ studentId: 21, bookingId: BOOKING, outcome: "not_now" }), kept);
  assert.equal(outcomes.length, 3);
  assert.ok(!events.some((e) => e.startsWith("guard:")), "record never asks");
  // Security review: only the outcome is saved; no next action and no owner fill.
  assert.deepEqual(nextActions, []);
});

test("sqlOutcomeTx: studentClosed locks the journey as the next-action UPDATE would, then reads the student", async () => {
  const seen: string[] = [];
  const answers: unknown[][] = [[{ id: "j-1" }], [{ deactivated: true }]];
  const tx = mod.sqlOutcomeTx(async (query) => {
    seen.push(query.sql);
    return answers.shift() ?? [];
  });
  assert.equal(await tx.studentClosed("j-1"), true);
  assert.match(seen[0], /FROM student_journeys/);
  assert.match(seen[0], /FOR NO KEY UPDATE/);
  assert.match(seen[1], /JOIN users u/);
});

test("16.1: reschedule and walk-in on a deactivated student are STUDENT_DEACTIVATED, nothing written or posted", async () => {
  closed = true;
  const refused = { ok: false, code: "STUDENT_DEACTIVATED" };
  assert.deepEqual(await actions().rescheduleBooking(move()), refused);
  assert.deepEqual(await actions().recordOutcome(move({ result: "moved" })), refused);
  assert.deepEqual(await actions().recordWalkIn(walk()), refused);
  assert.deepEqual(events, ["begin", "guard:21", "begin", "guard:21", "begin", "guard:21"]);
  assert.deepEqual(outcomes, []);
  assert.deepEqual(posted, []);
  assert.deepEqual(logged, []);
});

test("Completed with a date and hour saves that Yangon time on the booking", async () => {
  const result = await actions().recordOutcome(completed({ date: "2026-10-07", hour: 15 }));
  assert.equal(result.ok, true);
  const change = JSON.stringify({ status: "completed", staffId: STAFF, startsAt: "2026-10-07T08:30:00.000Z" });
  assert.ok(events.includes(`setBooking:${BOOKING}:${change}`));
});

// --- 19.3 replays re-post with the stored flag ---

test("19.3 a double tap of Completed re-posts its line once with the stored tick, not the retry's", async () => {
  booking = { ...booking!, status: "completed", latest: fresh() };
  stored.set(`${BOOKING}:booking_completed`, { id: "s-1", actorId: STAFF, notified: true });
  await actions().recordOutcome(completed({ notifyStudent: false }));
  assert.deepEqual(posted, [[21, { kind: "consultation_completed", bookingId: BOOKING, startsAt: STARTS, mode: "online", actorId: STAFF }]]);
  // 27.1: an own replay pushes its stored row again.
  assert.deepEqual(pushed, [pushOf("s-1")]);
  assert.deepEqual(outcomes, []);
  assert.deepEqual(notes, []);
});

test("19.3 a No-show retry hands the original row to the sender (not the retry's tick)", async () => {
  booking = { ...booking!, status: "no_show", latest: fresh({ result: "no_show", outcome: null, routeId: null, notes: null }) };
  stored.set(`${BOOKING}:booking_no_show`, { id: "s-2", actorId: STAFF, notified: false });
  await actions().recordOutcome(noShow({ notifyStudent: true }));
  assert.deepEqual(posted.map(([, e]) => e.kind), ["consultation_no_show"]);
  assert.deepEqual(notes, []);
  // The sender skips s-2: it is not notified.
  assert.deepEqual(pushed, [pushOf("s-2")]);
});

test("19.3 a Change outcome retry re-posts silent (a change never pushes)", async () => {
  booking = { ...booking!, status: "completed", latest: fresh({ outcome: "not_now", routeId: null, notes: null }) };
  stored.set(`${BOOKING}:booking_completed`, { id: "s-1", actorId: STAFF, notified: true });
  await actions().changeOutcome({ studentId: 21, bookingId: BOOKING, outcome: "not_now", routeId: null, notes: null });
  assert.deepEqual(pushed, []);
  assert.equal(posted.length, 1);
});

test("19.3 another staff member's save or a stale one is not a replay: nothing re-posted", async () => {
  booking = { ...booking!, status: "completed", latest: fresh({ recordedBy: 9 }) };
  stored.set(`${BOOKING}:booking_completed`, { id: "s-1", actorId: STAFF, notified: true });
  // Another staff member completed it: this is a new row (Change outcome rules), posted with this tick.
  await actions().recordOutcome(completed({ notifyStudent: false }));
  assert.equal(outcomes.length, 1);
  // The new row, unticked, goes to the sender (which won't push it); never the stored s-1.
  assert.equal(notes[0].notified, false);
  assert.deepEqual(pushed, [pushOf("n-1")]);
  posted = [];
  booking = { ...booking!, status: "cancelled", latest: fresh({ result: "no_show", outcome: null, routeId: null, notes: null }) };
  await actions().recordOutcome(noShow());
  assert.deepEqual(posted, []);
});

const moved = (over: Partial<NonNullable<LockedBooking["latest"]>> = {}) =>
  fresh({ result: "moved", outcome: null, routeId: null, notes: null, id: "o-9", previousStartsAt: STARTS, newStartsAt: NEW, ...over });

test("19.3 a reschedule retry re-posts the move's line (its own move id) and always pushes", async () => {
  booking = { ...booking!, startsAt: NEW, latest: moved() };
  stored.set("move:o-9", { id: "s-9", actorId: STAFF, notified: true });
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: true, next: null, kept: true });
  assert.deepEqual(posted, [
    [21, { kind: "consultation_rescheduled", bookingId: BOOKING, startsAt: NEW, previousStartsAt: STARTS, mode: "online", moveId: "o-9", actorId: STAFF }],
  ]);
  // 27.1: the move's stored row pushes again.
  assert.deepEqual(pushed, [pushOf("s-9")]);
  assert.deepEqual(outcomes, []);
  assert.deepEqual(notes, []);
});

test("19.3 the booking at the new time by another staff member's move, or from another start, re-posts nothing", async () => {
  for (const latest of [moved({ recordedBy: 9 }), moved({ previousStartsAt: "2026-10-04T03:30:00.000Z" }), null]) {
    booking = { ...booking!, startsAt: NEW, latest };
    assert.deepEqual(await actions().rescheduleBooking(move()), { ok: true, next: null, kept: true });
  }
  assert.deepEqual(posted, []);
});

test("19.3 a move retry after the new time has passed is still ok and re-posts; any other past slot is INVALID", async () => {
  nowAt = Date.parse(NEW) + 60_000;
  booking = { ...booking!, startsAt: NEW, latest: moved() };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: true, next: null, kept: true });
  assert.equal(posted.length, 1);
  // Not this staff member's landed move: the past slot is refused as before, nothing written or posted.
  booking = { ...booking!, startsAt: STARTS, latest: null };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "INVALID" });
  booking = { ...booking!, startsAt: NEW, latest: moved({ recordedBy: 9 }) };
  assert.deepEqual(await actions().rescheduleBooking(move()), { ok: false, code: "INVALID" });
  assert.equal(posted.length, 1);
  assert.deepEqual(outcomes, []);
  // Off-grid or a move to the same time never opens a transaction.
  const before = events.length;
  assert.deepEqual(await actions().rescheduleBooking(move({ hour: 3 })), { ok: false, code: "INVALID" });
  assert.equal(events.length, before);
});

test("19.3 security: a stored row written by another staff member never pushes this staff member's replay", async () => {
  booking = { ...booking!, status: "completed", latest: fresh() };
  stored.set(`${BOOKING}:booking_completed`, { id: "s-1", actorId: 9, notified: true });
  await actions().recordOutcome(completed());
  assert.equal(posted.length, 1);
  assert.deepEqual(pushed, []);
});

test("27.1 a failing stored-row lookup on a Completed retry or a move retry keeps the replay ok and skips the push", async () => {
  const failing: OutcomeStore = {
    transact: (fn) =>
      store.transact((tx) => fn({ ...tx, notification: async () => Promise.reject(Object.assign(new Error("db down"), { code: "P1001" })) })),
  };
  const run = () =>
    mod.createOutcomeActions({
      getStaff: async () => staff,
      store: failing,
      log: (line) => logged.push(line),
      now: () => nowAt,
      postEvent: async (studentId, event) => (posted.push([studentId, event]), "sent" as const),
      push: (p) => void pushed.push(p),
    });
  booking = { ...booking!, status: "completed", latest: fresh() };
  assert.equal((await run().recordOutcome(completed())).ok, true);
  booking = { ...booking!, status: "scheduled", startsAt: NEW, latest: moved() };
  assert.deepEqual(await run().rescheduleBooking(move()), { ok: true, next: null, kept: true });
  assert.equal(posted.length, 2);
  assert.deepEqual(pushed, []);
});
