import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { RecordState, RecordStore } from "./consultation-record";

let mod: typeof import("./consultation-record");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./consultation-record");
});

let calls: unknown[][];
let staff: { userId: number } | null;
let inserted: boolean;
let state: RecordState;
let logged: string[];

const store: RecordStore = {
  async insert(row) {
    calls.push(["insert", row]);
    return inserted;
  },
  async state(row) {
    calls.push(["state", row]);
    return state;
  },
};

beforeEach(() => {
  calls = [];
  staff = { userId: 3 };
  inserted = true;
  state = { journey: true, future: false, open: false, recorded: false, done: false };
  logged = [];
});

const input = (overrides: Record<string, unknown> = {}) => ({
  studentId: 21,
  date: "2026-12-01",
  hour: 10,
  mode: "office",
  ...overrides,
});

const record = (value: unknown) =>
  mod
    .createRecordActions({ getStaff: async () => staff, store, log: (line) => logged.push(line) })
    .recordConsultation(value);

test("no staff session is FORBIDDEN before validation or any read", async () => {
  staff = null;
  assert.deepEqual(await record({ junk: true }), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("bad input is INVALID without touching the store", async () => {
  const bad = [
    null,
    "21",
    input({ studentId: 0 }),
    input({ studentId: "21" }),
    input({ studentId: 2147483648 }),
    input({ date: "2026-02-30" }),
    input({ date: "01/12/2026" }),
    input({ hour: 24 }),
    // Outside the Consultations grid (09-20), so it would never show on the page.
    input({ hour: 8 }),
    input({ hour: 21 }),
    input({ hour: 0 }),
    input({ hour: -1 }),
    input({ hour: 9.5 }),
    input({ mode: "phone" }),
    input({ note: "walk-in" }),
    input({ completedBy: 1 }),
  ];
  for (const value of bad) assert.deepEqual(await record(value), { ok: false, code: "INVALID" }, JSON.stringify(value));
  assert.deepEqual(calls, []);
});

test("records with the session staff and logs without personal data", async () => {
  assert.deepEqual(await record(input({ hour: 20, mode: "online" })), { ok: true });
  assert.deepEqual(await record(input({ hour: 9 })), { ok: true });
  assert.deepEqual(calls[0], [
    "insert",
    { studentId: 21, date: "2026-12-01", hour: 20, mode: "online", staffId: 3 },
  ]);
  logged = logged.slice(0, 1);
  assert.deepEqual(logged, ["booking.recorded student=21 by=3 mode=online"]);
});

test("nothing inserted: the current state decides the code", async () => {
  inserted = false;
  const cases: Array<[RecordState, unknown]> = [
    [{ journey: false, future: false, open: false, recorded: false, done: false }, { ok: false, code: "NO_JOURNEY" }],
    [{ journey: false, future: true, open: false, recorded: false, done: false }, { ok: false, code: "NO_JOURNEY" }],
    [{ journey: true, future: true, open: false, recorded: false, done: false }, { ok: false, code: "INVALID" }],
    [{ journey: true, future: false, open: true, recorded: false, done: false }, { ok: false, code: "OPEN_BOOKING" }],
    // A retry of a submission that already landed: same journey and time, already completed.
    [{ journey: true, future: false, open: false, recorded: true, done: true }, { ok: true }],
    // A completed consultation is final (03): another time is refused.
    [{ journey: true, future: false, open: false, recorded: false, done: true }, { ok: false, code: "ALREADY_DONE" }],
    // Nothing explains it (the state changed in between): ask staff to retry.
    [{ journey: true, future: false, open: false, recorded: false, done: false }, { ok: false, code: "INVALID" }],
  ];
  for (const [current, expected] of cases) {
    state = current;
    calls = [];
    assert.deepEqual(await record(input()), expected, JSON.stringify(current));
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], ["state", { studentId: 21, date: "2026-12-01", hour: 10, mode: "office", staffId: 3 }]);
  }
  assert.deepEqual(logged, []);
});

// The store only finds active journeys of `role = 'student'` users (SQL, proven on Neon in a
// rolled-back transaction), so a staff id with a journey reads back as journey: false.
test("a non-student id with an active journey is NO_JOURNEY", async () => {
  inserted = false;
  state = { journey: false, future: false, open: false, recorded: false, done: false };
  assert.deepEqual(await record(input({ studentId: 3 })), { ok: false, code: "NO_JOURNEY" });
  assert.deepEqual(logged, []);
});
