import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { Checklist, ChecklistStep, ChecklistTask, Stage, WorkflowStatus } from "./checklist-status";
import type { LongTermSkipStore, LongTermSkipTx, SkipEvent } from "./long-term-skip";
import type { StatusChange } from "./step-records";

let mod: typeof import("./long-term-skip");
let deactivated: typeof import("./student-deactivated");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./long-term-skip");
  deactivated = await import("./student-deactivated");
});

// 28.1 Skip for now / Undo skip on an in-memory transaction; the status rules are the real shared ones.

const STAFF = 7;
const OTHER_STAFF = 8;
const STUDENT = 1868;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TOPIK = uuid(1);
const BANK = uuid(2);
const PASSPORT = uuid(3);
const APP = uuid(4);
const needs = (...keys: string[]) => keys.map((key) => ({ key, state: "completed" }));

const task = (id: string, key: string, over: Partial<ChecklistTask> = {}): ChecklistTask => ({
  id, key, stage: "documents", required: true, completion: "children", prerequisites: [], status: "current", ...over,
});
const step = (id: string, key: string, taskId: string, over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id, key, taskId, parentId: null, required: true, completion: "manual", prerequisites: [], status: "current", ...over,
});

/** Aye Aye: Passport done, TOPIK and Bank open, University application waiting on both. */
const ayeAye = (): Checklist => ({
  tasks: [
    task(PASSPORT, "passport", { status: "completed" }),
    task(TOPIK, "topik"),
    task(BANK, "bank-balance"),
    task(APP, "university-application", { stage: "application", status: "locked", prerequisites: needs("topik", "bank-balance") }),
  ],
  steps: [
    step("s-pass", "passport:upload", PASSPORT, { status: "completed" }),
    step("s-score", "topik:score", TOPIK),
    step("s-plan", "bank-balance:plan", BANK),
    step("s-submit", "application-submit", APP, { status: "locked" }),
  ],
});

let list: Checklist;
let events: (SkipEvent & { taskId: string; taskKey: string; requestId: string })[];
let applied: StatusChange[];
let stage: Stage;
let studentOff: boolean;
let activeChecklist: string | null;
let insertError: unknown;
let staff: { userId: number } | null;
let logged: string[];

const statusOf = (id: string) => [...list.tasks, ...list.steps].find((r) => r.id === id)?.status;
const keyOf = (taskId: string) => list.tasks.find((t) => t.id === taskId)?.key;
const newest = (key: string) => events.filter((e) => e.taskKey === key).at(-1) ?? null;

beforeEach(() => {
  list = ayeAye();
  events = [];
  applied = [];
  stage = "documents";
  studentOff = false;
  activeChecklist = "c-1";
  insertError = undefined;
  staff = { userId: STAFF };
  logged = [];
});

const tx: LongTermSkipTx = {
  async lockTask(studentId, taskId) {
    const t = list.tasks.find((x) => x.id === taskId);
    if (!t || studentId !== STUDENT) return null;
    if (studentOff) throw new deactivated.StudentDeactivatedError();
    return {
      journeyId: "j-1", activeChecklistId: activeChecklist, currentStage: stage, currentStageKey: null,
      taskKey: t.key, taskStatus: t.status, onActive: activeChecklist !== null,
    };
  },
  async lastEvent(_journeyId, taskKey) {
    const e = newest(taskKey);
    return e ? { id: e.id, action: e.action, actedBy: e.actedBy } : null;
  },
  async eventByRequest(taskId, requestId) {
    const e = events.find((x) => x.taskId === taskId && x.requestId === requestId);
    return e ? { id: e.id, action: e.action, actedBy: e.actedBy } : null;
  },
  async insertEvent(e) {
    if (insertError) throw insertError;
    events.push({ id: uuid(100 + events.length), action: e.action, actedBy: e.actedBy, taskId: e.taskId, taskKey: e.taskKey, requestId: e.requestId });
  },
  async checklist() {
    const skipped = ["topik", "bank-balance"].filter((k) => newest(k)?.action === "skip");
    return { ...structuredClone(list), skipped };
  },
  async latestRecord() {
    return null;
  },
  async topikTarget() {
    return null;
  },
  async apply(change) {
    applied.push(change);
    for (const r of [...change.tasks, ...change.steps]) {
      const row = [...list.tasks, ...list.steps].find((x) => x.id === r.id);
      if (row) row.status = r.status as WorkflowStatus;
    }
    if (change.currentStage) stage = change.currentStage.stage;
  },
};
const store: LongTermSkipStore = { transact: (fn) => fn(tx) };
const deps = () => ({ getStaff: async () => staff, store, log: (line: string) => logged.push(line) });

let request = 1;
const input = (taskId: string, over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, taskId, expectedEventId: newest(keyOf(taskId) ?? "")?.id ?? null, requestId: uuid(500 + request++), ...over,
});
const skip = (taskId: string, over: Record<string, unknown> = {}) => mod.skipLongTermTask(input(taskId, over), deps());
const undo = (taskId: string, over: Record<string, unknown> = {}) => mod.undoLongTermSkip(input(taskId, over), deps());
const fail = (error: string) => ({ ok: false, error });

test("no staff session → UNAUTHORIZED before any read; a bad input → INVALID", async () => {
  staff = null;
  assert.deepEqual(await skip(TOPIK), fail("UNAUTHORIZED"));
  assert.deepEqual(await undo(TOPIK), fail("UNAUTHORIZED"));
  staff = { userId: STAFF };
  assert.deepEqual(await skip("not-a-uuid"), fail("INVALID"));
  assert.deepEqual(await skip(TOPIK, { studentId: 0 }), fail("INVALID"));
  assert.deepEqual(await skip(TOPIK, { extra: 1 }), fail("INVALID"));
  assert.deepEqual(await mod.skipLongTermTask(null, deps()), fail("INVALID"));
  assert.equal(events.length, 0);
});

test("another student's task, an unknown task, or no active checklist → NOT_FOUND", async () => {
  assert.deepEqual(await skip(TOPIK, { studentId: 1111 }), fail("NOT_FOUND"));
  assert.deepEqual(await skip(uuid(99)), fail("NOT_FOUND"));
  activeChecklist = null;
  assert.deepEqual(await skip(TOPIK), fail("NOT_FOUND"));
  assert.equal(events.length, 0);
});

test("a task other than TOPIK or Bank balance → NOT_LONG_TERM", async () => {
  assert.deepEqual(await skip(PASSPORT), fail("NOT_LONG_TERM"));
  assert.deepEqual(await undo(APP), fail("NOT_LONG_TERM"));
  assert.equal(events.length, 0);
});

test("a completed task: Skip and Undo → COMPLETED", async () => {
  assert.deepEqual(await skip(TOPIK), { ok: true });
  list.tasks[1].status = "completed";
  assert.deepEqual(await undo(TOPIK), fail("COMPLETED"));
  list.tasks[2].status = "completed";
  assert.deepEqual(await skip(BANK), fail("COMPLETED"));
  assert.equal(events.length, 1);
});

test("skip twice → ALREADY_SKIPPED; undo without a skip → NOT_SKIPPED; undo twice → NOT_SKIPPED", async () => {
  assert.deepEqual(await undo(TOPIK), fail("NOT_SKIPPED"));
  assert.deepEqual(await skip(TOPIK), { ok: true });
  assert.deepEqual(await skip(TOPIK), fail("ALREADY_SKIPPED"));
  // A second tab that still shows "not skipped" (expected null) gets the same answer.
  assert.deepEqual(await skip(TOPIK, { expectedEventId: null }), fail("ALREADY_SKIPPED"));
  assert.deepEqual(await undo(TOPIK), { ok: true });
  assert.deepEqual(await undo(TOPIK), fail("NOT_SKIPPED"));
  assert.deepEqual(events.map((e) => e.action), ["skip", "undo"]);
});

test("STALE: a tab's Undo after skip → undo → skip elsewhere", async () => {
  assert.deepEqual(await skip(TOPIK), { ok: true });
  const shown = newest("topik")?.id;
  assert.deepEqual(await undo(TOPIK), { ok: true });
  assert.deepEqual(await skip(TOPIK), { ok: true });
  assert.deepEqual(await undo(TOPIK, { expectedEventId: shown }), fail("STALE"));
  assert.equal(events.length, 3);
});

test("replay: the same requestId, action and staff → ok without a second row; another action or staff → REQUEST_REUSED", async () => {
  const first = input(TOPIK);
  assert.deepEqual(await mod.skipLongTermTask(first, deps()), { ok: true });
  assert.deepEqual(await mod.skipLongTermTask(first, deps()), { ok: true });
  assert.equal(events.length, 1);
  assert.deepEqual(await mod.undoLongTermSkip(first, deps()), fail("REQUEST_REUSED"));
  staff = { userId: OTHER_STAFF };
  assert.deepEqual(await mod.skipLongTermTask(first, deps()), fail("REQUEST_REUSED"));
  assert.equal(events.length, 1);
});

test("a deactivated student → READ_ONLY, nothing written", async () => {
  studentOff = true;
  assert.deepEqual(await skip(TOPIK), fail("READ_ONLY"));
  assert.equal(events.length, 0);
});

test("worked example: skip TOPIK opens nothing while Bank is open; skip Bank opens University application and moves the stage", async () => {
  assert.deepEqual(await skip(TOPIK), { ok: true });
  assert.equal(statusOf(APP), "locked");
  assert.equal(stage, "documents");
  assert.deepEqual(applied, []);
  assert.deepEqual(await skip(BANK), { ok: true });
  assert.equal(statusOf(APP), "current");
  assert.equal(statusOf("s-submit"), "current");
  assert.equal(stage, "application");
  assert.equal(applied.length, 1);
  // TOPIK and Bank themselves stay open.
  assert.equal(statusOf(TOPIK), "current");
  assert.equal(statusOf(BANK), "current");
});

test("Undo after both skips: nothing locks again and the stage never moves back", async () => {
  await skip(TOPIK);
  await skip(BANK);
  assert.deepEqual(await undo(TOPIK), { ok: true });
  assert.deepEqual(await undo(BANK), { ok: true });
  assert.equal(statusOf(APP), "current");
  assert.equal(stage, "application");
});

test("trigger refusals map defensively: a raised error → STALE, a duplicate request id → REQUEST_REUSED; others rethrow", async () => {
  insertError = Object.assign(new Error("task_skip_events: skip twice in a row"), {
    meta: { driverAdapterError: { cause: { originalCode: "P0001" } } },
  });
  assert.deepEqual(await skip(TOPIK), fail("STALE"));
  insertError = Object.assign(new Error("dup"), { code: "P2002" });
  assert.deepEqual(await skip(TOPIK), fail("REQUEST_REUSED"));
  insertError = new Error("connection lost");
  await assert.rejects(skip(TOPIK), /connection lost/);
});

test("a lock timeout (55P03) or a deadlock (40P01) on skip → STALE (one conflict mapper)", async () => {
  insertError = Object.assign(new Error("lock"), { meta: { driverAdapterError: { cause: { originalCode: "55P03" } } } });
  assert.deepEqual(await skip(TOPIK), fail("STALE"));
  insertError = Object.assign(new Error("deadlock"), { code: "40P01" });
  assert.deepEqual(await skip(TOPIK), fail("STALE"));
});

test("a write logs one line (actor, student, task ids only); a replay or a refusal logs nothing", async () => {
  const first = input(TOPIK);
  assert.deepEqual(await mod.skipLongTermTask(first, deps()), { ok: true });
  assert.deepEqual(logged, [`long_term.skip actor=${STAFF} student=${STUDENT} task=${TOPIK}`]);
  assert.deepEqual(await mod.skipLongTermTask(first, deps()), { ok: true });
  assert.deepEqual(await skip(TOPIK), fail("ALREADY_SKIPPED"));
  assert.equal(logged.length, 1);
  assert.deepEqual(await undo(TOPIK), { ok: true });
  assert.deepEqual(logged.at(-1), `long_term.undo actor=${STAFF} student=${STUDENT} task=${TOPIK}`);
});
