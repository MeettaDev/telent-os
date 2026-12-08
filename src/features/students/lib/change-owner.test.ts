import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { StudentDeactivatedError } from "@/lib/server/student-deactivated";
import { changeOwnerWith, type ChangeOwnerRow } from "./change-owner";

// The Change owner rules (feature doc 15.3) with fake collaborators; the SQL, its history row and
// the races run against Neon in src/lib/server/staff-accounts.db.test.ts.
let staff: { userId: number } | null;
let written: { from: number | null; to: number | null } | null | Error;
let current: { revision: number; ownerId: number | null } | null;
let calls: unknown[][];
let logged: string[];

beforeEach(() => {
  staff = { userId: 3 };
  written = { from: 7, to: 9 };
  current = { revision: 4, ownerId: 7 };
  calls = [];
  logged = [];
});

const changeOwner = changeOwnerWith({
  getStaff: async () => staff,
  changeOwner: async (row: ChangeOwnerRow, staffId: number) => {
    calls.push(["changeOwner", row, staffId]);
    if (written instanceof Error) throw written;
    return written;
  },
  journeyOwner: async (journeyId: string, studentId: number) => {
    calls.push(["journeyOwner", journeyId, studentId]);
    return current;
  },
  log: (line: string) => void logged.push(line),
});

const input = (overrides: Record<string, unknown> = {}) => ({
  studentId: 21,
  journeyId: "j-1",
  expectedRevision: 4,
  ownerId: 9,
  ...overrides,
});

test("no staff session is FORBIDDEN before anything is read or written", async () => {
  staff = null;
  assert.deepEqual(await changeOwner(input()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await changeOwner(null), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("invalid input is INVALID without a read or write", async () => {
  for (const bad of [
    input({ ownerId: 0 }),
    input({ ownerId: 2_147_483_648 }),
    input({ ownerId: 1.5 }),
    input({ ownerId: "9" }),
    input({ ownerId: undefined }),
    input({ studentId: 0 }),
    input({ studentId: "21" }),
    input({ journeyId: "" }),
    input({ journeyId: "x".repeat(65) }),
    input({ expectedRevision: -1 }),
    input({ expectedRevision: undefined }),
    null,
  ]) {
    assert.deepEqual(await changeOwner(bad), { ok: false, code: "INVALID" }, JSON.stringify(bad));
  }
  assert.deepEqual(calls, []);
});

test("a change writes once with the caller's id and logs ids only", async () => {
  assert.deepEqual(await changeOwner(input()), { ok: true });
  assert.deepEqual(calls, [["changeOwner", { studentId: 21, journeyId: "j-1", expectedRevision: 4, ownerId: 9 }, 3]]);
  assert.deepEqual(logged, ["student.owner_change student=21 journey=j-1 by=3 from=7 to=9"]);
});

test("unassign sends ownerId null and logs to=none", async () => {
  written = { from: 7, to: null };
  assert.deepEqual(await changeOwner(input({ ownerId: null })), { ok: true });
  assert.deepEqual(calls[0][1], { studentId: 21, journeyId: "j-1", expectedRevision: 4, ownerId: null });
  assert.deepEqual(logged, ["student.owner_change student=21 journey=j-1 by=3 from=7 to=none"]);
});

test("nothing written and no such active journey for this student is NOT_FOUND", async () => {
  written = null;
  current = null;
  assert.deepEqual(await changeOwner(input()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(calls.at(-1), ["journeyOwner", "j-1", 21]);
  assert.deepEqual(logged, []);
});

test("the requested owner already owns it: ok with no log, whatever the revision", async () => {
  written = null;
  for (const [ownerId, revision] of [
    [9, 4],
    [9, 12],
    [null, 12],
  ] as const) {
    current = { revision, ownerId };
    assert.deepEqual(await changeOwner(input({ ownerId })), { ok: true }, `${ownerId} at ${revision}`);
  }
  assert.deepEqual(logged, []);
});

test("NOT_FOUND comes before same owner", async () => {
  written = null;
  current = null;
  assert.deepEqual(await changeOwner(input({ ownerId: 7 })), { ok: false, code: "NOT_FOUND" });
});

test("a different owner at a moved revision is STALE, before OWNER_UNAVAILABLE", async () => {
  written = null;
  current = { revision: 5, ownerId: 8 };
  assert.deepEqual(await changeOwner(input()), { ok: false, code: "STALE" });
  assert.deepEqual(logged, []);
});

test("same revision, different owner, nothing written: the new owner isn't active staff", async () => {
  written = null;
  current = { revision: 4, ownerId: 7 };
  assert.deepEqual(await changeOwner(input()), { ok: false, code: "OWNER_UNAVAILABLE" });
  assert.deepEqual(logged, []);
});

test("16.1: a deactivated student is STUDENT_DEACTIVATED, with no further read and no log", async () => {
  written = new StudentDeactivatedError();
  assert.deepEqual(await changeOwner(input()), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.deepEqual(calls.map(([name]) => name), ["changeOwner"]);
  assert.deepEqual(logged, []);
});

test("16.1: any other store error still throws", async () => {
  written = new Error("boom");
  await assert.rejects(changeOwner(input()), { message: "boom" });
});
