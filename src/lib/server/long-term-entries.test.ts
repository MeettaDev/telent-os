import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { Checklist, ChecklistStep, ChecklistTask, Stage, WorkflowStatus } from "./checklist-status";
import type { LongTermEntriesTx, LongTermEntryResult } from "./long-term-entries";
import type { RecordRow } from "./step-records";

let mod: typeof import("./long-term-entries");
let deactivated: typeof import("./student-deactivated");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./long-term-entries");
  deactivated = await import("./student-deactivated");
});

// 28.2 staff entries on TOPIK and Bank balance, on an in-memory transaction that rolls back on a
// throw like the database; the record core (recordInTx) and the status rules are the real ones.

const STAFF = 7;
const OTHER_STAFF = 8;
const STUDENT = 1868;
const TODAY = "2027-05-01";
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KEYS = [
  "topik:study", "topik:register", "topik:test", "topik:score", "topik:upload",
  "bank-balance:plan", "bank-balance:save", "bank-balance:hold", "bank-balance:upload",
] as const;
type Key = (typeof KEYS)[number];
const ID = Object.fromEntries(KEYS.map((k, i) => [k, u(i + 1)])) as Record<Key, string>;
const KEY_OF = Object.fromEntries(KEYS.map((k) => [ID[k], k])) as Record<string, Key>;
const PAST = u(201); // test date 04-01
const SOON = u(202); // test date 05-10
const sessions: Record<string, { id: string; label: string | null; testDate: string; scoreReleaseOn: string; retired: boolean }> = {
  [PAST]: { id: PAST, label: "TOPIK 104", testDate: "2027-04-01", scoreReleaseOn: "2027-04-20", retired: false },
  [SOON]: { id: SOON, label: "TOPIK 105", testDate: "2027-05-10", scoreReleaseOn: "2027-06-01", retired: false },
};

const needs = (key: string, outcome?: string) => [{ key, state: "completed", ...(outcome ? { outcome } : {}) }];
const task = (key: string): ChecklistTask => ({
  id: key, key, stage: "documents", required: true, completion: "children", prerequisites: [], status: "current",
});
const step = (key: Key, taskId: string, over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id: ID[key], key, taskId, parentId: null, required: true, completion: "manual", prerequisites: [], status: "locked", ...over,
});
const fresh = (): Checklist => ({
  tasks: [task("topik"), task("bank-balance")],
  steps: [
    step("topik:study", "topik", { status: "current" }),
    step("topik:register", "topik", { completion: "submission", prerequisites: needs("topik:study") }),
    step("topik:test", "topik", { prerequisites: needs("topik:register") }),
    step("topik:score", "topik", { prerequisites: needs("topik:test") }),
    step("topik:upload", "topik", { completion: "review", prerequisites: needs("topik:score", "target_level_reached") }),
    step("bank-balance:plan", "bank-balance", { status: "current" }),
    step("bank-balance:save", "bank-balance", { prerequisites: needs("bank-balance:plan") }),
    step("bank-balance:hold", "bank-balance", { prerequisites: needs("bank-balance:save") }),
    step("bank-balance:upload", "bank-balance", { completion: "review", prerequisites: needs("bank-balance:hold") }),
  ],
});

type Report = { id: string; journeyId: string; amountMmk: number; owner: string; reportedBy: number; requestId: string; removedBy: number | null };
let list: Checklist;
let recs: RecordRow[];
let reports: Report[];
let clock: number;
let hasJourney: boolean;
let studentOff: boolean;
let stage: Stage;
let attempts: Record<string, number>;
let target: number | null;
let staff: { userId: number } | null;
let logged: string[];

beforeEach(() => {
  list = fresh();
  recs = [];
  reports = [];
  clock = 0;
  hasJourney = true;
  studentOff = false;
  stage = "documents";
  attempts = {};
  target = 2;
  staff = { userId: STAFF };
  logged = [];
});

const statusOf = (key: string) => [...list.tasks, ...list.steps].find((r) => r.key === key)?.status;
const set = (key: string, status: WorkflowStatus) => {
  const row = [...list.tasks, ...list.steps].find((r) => r.key === key);
  if (!row) throw new Error(key);
  row.status = status;
};
const kinds = () => recs.map((r) => `${KEY_OF[r.stepId]} ${r.kind}`);
function seed(key: Key, kind: string, details: Record<string, unknown> = {}, outcome: string | null = null, by = STUDENT, requestId = u(900 + recs.length)) {
  const row: RecordRow = {
    id: u(500 + recs.length), stepId: ID[key], kind, outcome, details, staffNote: null, recordedBy: by,
    recordedAt: new Date(Date.UTC(2027, 0, 1, 0, clock++)).toISOString(), requestId,
  };
  recs.push(row);
  return row;
}
function report(over: Partial<Report> = {}): Report {
  const r: Report = {
    id: u(700 + reports.length), journeyId: "j-1", amountMmk: 1_000_000, owner: "father", reportedBy: STUDENT,
    requestId: u(800 + reports.length), removedBy: null, ...over,
  };
  reports.push(r);
  return r;
}

const tx: LongTermEntriesTx = {
  async lockStudentJourney(studentId) {
    if (!hasJourney || studentId !== STUDENT) return null;
    if (studentOff) throw new deactivated.StudentDeactivatedError();
    return { journeyId: "j-1", activeChecklistId: "c-1", currentStage: stage, currentStageKey: null };
  },
  async topikSteps() {
    return list.steps.filter((s) => s.taskId === "topik").map(({ id, key, status }) => ({ id, key, status }));
  },
  async requestRecords(_j, requestId) {
    return recs
      .filter((r) => r.requestId === requestId)
      .map(({ stepId, kind, details, recordedBy }) => ({ stepKey: KEY_OF[stepId], kind, details, recordedBy }));
  },
  async sessionForShare(id) {
    return sessions[id] ? { ...sessions[id] } : null;
  },
  async lockJourneyOfStep(stepId, studentId) {
    if (!hasJourney || !KEY_OF[stepId] || studentId !== STUDENT) return null;
    if (studentOff) throw new deactivated.StudentDeactivatedError();
    return { journeyId: "j-1", activeChecklistId: "c-1", currentStage: stage, currentStageKey: null };
  },
  async step(_j, stepId) {
    const s = list.steps.find((x) => x.id === stepId);
    return s ? { id: s.id, key: s.key, kind: "task", taskId: s.taskId, taskKey: s.taskId, status: s.status, active: true } : null;
  },
  async recordByRequest(stepId, requestId) {
    const row = recs.find((r) => r.stepId === stepId && r.requestId === requestId);
    return row ? { ...row, fileIds: [] } : null;
  },
  async latestRecord(_j, stepKey, kind) {
    return recs.filter((r) => KEY_OF[r.stepId] === stepKey && r.kind === kind).at(-1) ?? null;
  },
  async checklist() {
    return structuredClone(list);
  },
  attemptCount: async (_c, key) => attempts[key] ?? 0,
  taskActivity: async () => false,
  staffFileCount: async () => 0,
  topikTarget: async () => (target === null ? null : { level: target, source: "plan" }),
  visaPapersStatus: async () => null,
  visaPaperCodes: async () => [],
  async insert(r) {
    if (recs.some((x) => x.stepId === r.stepId && x.requestId === r.requestId)) throw new Error("unique (task_step_id, request_id)");
    const row: RecordRow = {
      id: u(500 + recs.length), stepId: r.stepId, kind: r.kind, outcome: r.outcome, details: r.details, staffNote: r.staffNote,
      recordedBy: r.recordedBy, recordedAt: new Date(Date.UTC(2027, 0, 1, 0, clock++)).toISOString(), requestId: r.requestId,
    };
    recs.push(row);
    return row;
  },
  async apply(change) {
    for (const r of [...change.tasks, ...change.steps]) {
      const row = [...list.tasks, ...list.steps].find((x) => x.id === r.id);
      if (row) row.status = r.status;
    }
    if (change.currentStage) stage = change.currentStage.stage;
  },
  async bankTarget() {
    return { source: "program", krw: 10_000_000, mmk: 30_000_000 };
  },
  async reportByRequest(journeyId, requestId) {
    const r = reports.find((x) => x.journeyId === journeyId && x.requestId === requestId);
    return r ? { amountMmk: r.amountMmk, owner: r.owner, reportedBy: r.reportedBy } : null;
  },
  async insertReport(r) {
    report({ journeyId: r.journeyId, amountMmk: r.amountMmk, owner: r.owner, reportedBy: r.reportedBy, requestId: r.requestId });
  },
  async lockReport(journeyId, reportId) {
    const r = reports.find((x) => x.id === reportId && x.journeyId === journeyId);
    if (!r) return null;
    return {
      byStaff: r.reportedBy === STAFF || r.reportedBy === OTHER_STAFF,
      removedBy: r.removedBy,
      othersLeft: reports.filter((x) => x.journeyId === journeyId && x.id !== reportId && x.removedBy === null).length,
    };
  },
  async removeReport(reportId, staffId) {
    const r = reports.find((x) => x.id === reportId);
    if (r) r.removedBy = staffId;
  },
};

const deps = () => ({
  getStaff: async () => staff,
  store: {
    async transact<T>(fn: (t: LongTermEntriesTx) => Promise<T>): Promise<T> {
      const saved = structuredClone({ list, recs, reports, clock, stage });
      try {
        return await fn(tx);
      } catch (error) {
        ({ list, recs, reports, clock, stage } = saved);
        throw error;
      }
    },
  },
  log: (line: string) => void logged.push(line),
  today: () => TODAY,
});

let n = 0;
const rid = () => u(3000 + ++n);
type Action = "confirmTopikStudy" | "recordTopikHeld" | "confirmTopikTest" | "retakeTopik" | "confirmBankStep" | "addBankReport" | "removeBankReport";
const call = (action: Action, input: Record<string, unknown>): Promise<LongTermEntryResult> =>
  mod[action]({ studentId: STUDENT, ...input }, deps());
const ok = { ok: true };

/** Study done, registered for `session` by the student; Test current. */
function registered(session = PAST) {
  set("topik:study", "completed");
  seed("topik:study", "topik_study", { state: "done" });
  set("topik:register", "completed");
  seed("topik:register", "topik_registration", { sessionId: session });
  set("topik:test", "current");
}

// --- every action: permission, input, not found, deactivated ----------------------------------------

const valid: Record<Action, () => Record<string, unknown>> = {
  confirmTopikStudy: () => ({ requestId: rid() }),
  recordTopikHeld: () => ({ level: 3, requestId: rid() }),
  confirmTopikTest: () => ({ requestId: rid() }),
  retakeTopik: () => ({ stepKey: "topik:test", requestId: rid() }),
  confirmBankStep: () => ({ stepKey: "bank-balance:plan", requestId: rid() }),
  addBankReport: () => ({ amountMmk: 40_000_000, owner: "father", requestId: rid() }),
  removeBankReport: () => ({ reportId: report({ reportedBy: STAFF }).id }),
};

test("every action: no staff → UNAUTHORIZED, bad input → INVALID, no active checklist → NOT_FOUND, deactivated → READ_ONLY; nothing written", async () => {
  for (const action of Object.keys(valid) as Action[]) {
    staff = null;
    assert.deepEqual(await call(action, valid[action]()), { ok: false, error: "UNAUTHORIZED" }, action);
    staff = { userId: STAFF };
    assert.deepEqual(await call(action, { ...valid[action](), extra: 1 }), { ok: false, error: "INVALID" }, action);
    assert.deepEqual(await call(action, { ...valid[action](), studentId: 0 }), { ok: false, error: "INVALID" }, action);
    hasJourney = false;
    assert.deepEqual(await call(action, valid[action]()), { ok: false, error: "NOT_FOUND" }, action);
    assert.deepEqual(await call(action, { ...valid[action](), studentId: 99 }), { ok: false, error: "NOT_FOUND" }, `${action} another student`);
    hasJourney = true;
    studentOff = true;
    assert.deepEqual(await call(action, valid[action]()), { ok: false, error: "READ_ONLY" }, action);
    studentOff = false;
  }
  assert.equal(recs.length, 0);
  assert.ok(reports.every((r) => r.removedBy === null));
});

// --- confirmTopikStudy ---------------------------------------------------------------------------------

test("confirmTopikStudy: staff topik_study done; Study completed, Register opens; logged by ids", async () => {
  assert.deepEqual(await call("confirmTopikStudy", { requestId: rid() }), ok);
  assert.deepEqual(kinds(), ["topik:study topik_study"]);
  assert.deepEqual(recs[0].details, { state: "done" });
  assert.equal(recs[0].recordedBy, STAFF);
  assert.deepEqual([statusOf("topik:study"), statusOf("topik:register")], ["completed", "current"]);
  assert.deepEqual(logged, [`long_term.confirm_topik_study actor=${STAFF} student=${STUDENT} journey=j-1`]);
});

test("confirmTopikStudy: already done → STALE; a locked task → STEP_NOT_OPEN; nothing written", async () => {
  set("topik:study", "completed");
  assert.deepEqual(await call("confirmTopikStudy", { requestId: rid() }), { ok: false, error: "STALE" });
  list = fresh();
  set("topik", "locked");
  assert.deepEqual(await call("confirmTopikStudy", { requestId: rid() }), { ok: false, error: "STEP_NOT_OPEN" });
  assert.equal(recs.length, 0);
});

test("replay: the same staff and request → ok, nothing more; another staff, or a student's row with that requestId → REQUEST_REUSED", async () => {
  const requestId = rid();
  assert.deepEqual(await call("confirmTopikStudy", { requestId }), ok);
  assert.deepEqual(await call("confirmTopikStudy", { requestId }), ok);
  assert.equal(recs.length, 1);
  staff = { userId: OTHER_STAFF };
  assert.deepEqual(await call("confirmTopikStudy", { requestId }), { ok: false, error: "REQUEST_REUSED" });
  staff = { userId: STAFF };
  // The student's own row under the same requestId is never returned as ours.
  list = fresh();
  recs = [];
  const theirs = u(4444);
  seed("topik:study", "topik_study", { state: "started" }, null, STUDENT, theirs);
  assert.deepEqual(await call("confirmTopikStudy", { requestId: theirs }), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(recs.length, 1);
});

// --- recordTopikHeld -----------------------------------------------------------------------------------

test("recordTopikHeld: held on Study, Register, Test plus the score; Study…Score completed, Upload current", async () => {
  assert.deepEqual(await call("recordTopikHeld", { level: 3, totalScore: 180, requestId: rid() }), ok);
  assert.deepEqual(kinds(), [
    "topik:study topik_certificate_held", "topik:register topik_certificate_held", "topik:test topik_certificate_held",
    "topik:score topik_score",
  ]);
  assert.deepEqual(recs[3].details, { level: 3, totalScore: 180 });
  assert.equal(recs[3].outcome, "target_level_reached");
  assert.ok(recs.every((r) => r.recordedBy === STAFF));
  assert.deepEqual(list.steps.filter((s) => s.taskId === "topik").map((s) => s.status), ["completed", "completed", "completed", "completed", "current"]);
});

test("recordTopikHeld: below target → BELOW_TARGET; a register attempt or a current-cycle registration → STEP_NOT_OPEN; Study done → STALE", async () => {
  assert.deepEqual(await call("recordTopikHeld", { level: 1, requestId: rid() }), { ok: false, error: "BELOW_TARGET" });
  attempts = { "topik:register": 1 };
  assert.deepEqual(await call("recordTopikHeld", { level: 3, requestId: rid() }), { ok: false, error: "STEP_NOT_OPEN" });
  attempts = {};
  seed("topik:register", "topik_registration", { sessionId: PAST });
  assert.deepEqual(await call("recordTopikHeld", { level: 3, requestId: rid() }), { ok: false, error: "STEP_NOT_OPEN" });
  recs = [];
  set("topik:study", "completed");
  assert.deepEqual(await call("recordTopikHeld", { level: 3, requestId: rid() }), { ok: false, error: "STALE" });
  assert.deepEqual(await call("recordTopikHeld", { level: 7, requestId: rid() }), { ok: false, error: "INVALID" });
  assert.equal(recs.length, 0);
});

test("recordTopikHeld replay: same level → ok; another level on the same requestId → REQUEST_REUSED", async () => {
  const requestId = rid();
  assert.deepEqual(await call("recordTopikHeld", { level: 3, requestId }), ok);
  assert.deepEqual(await call("recordTopikHeld", { level: 3, requestId }), ok);
  assert.deepEqual(await call("recordTopikHeld", { level: 4, requestId }), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(recs.length, 4);
});

// --- confirmTopikTest ----------------------------------------------------------------------------------

test("confirmTopikTest: from the test date; Test completed, Score current", async () => {
  registered(PAST);
  assert.deepEqual(await call("confirmTopikTest", { requestId: rid() }), ok);
  assert.equal(recs.at(-1)?.kind, "topik_test");
  assert.deepEqual([statusOf("topik:test"), statusOf("topik:score")], ["completed", "current"]);
});

test("confirmTopikTest: before the test date → NOT_YET_OPEN; taken → STALE; not registered → STEP_NOT_OPEN", async () => {
  registered(SOON);
  assert.deepEqual(await call("confirmTopikTest", { requestId: rid() }), { ok: false, error: "NOT_YET_OPEN", opensOn: "2027-05-10" });
  set("topik:test", "completed");
  assert.deepEqual(await call("confirmTopikTest", { requestId: rid() }), { ok: false, error: "STALE" });
  list = fresh();
  recs = [];
  assert.deepEqual(await call("confirmTopikTest", { requestId: rid() }), { ok: false, error: "STEP_NOT_OPEN" });
  assert.equal(recs.length, 0);
});

// --- retakeTopik ---------------------------------------------------------------------------------------

test("retakeTopik from Test current: topik_retake on Test; Register current, Test locked", async () => {
  registered(PAST);
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:test", requestId: rid() }), ok);
  assert.equal(kinds().at(-1), "topik:test topik_retake");
  assert.deepEqual([statusOf("topik:register"), statusOf("topik:test"), statusOf("topik:score")], ["current", "locked", "locked"]);
  // A second tab's retake: the step moved.
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:test", requestId: rid() }), { ok: false, error: "STALE" });
});

test("retakeTopik from Score: only with a below-target score", async () => {
  registered(PAST);
  set("topik:test", "completed");
  set("topik:score", "current");
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:score", requestId: rid() }), { ok: false, error: "STALE" });
  seed("topik:score", "topik_score", { level: 1 }, "below_target");
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:score", requestId: rid() }), ok);
  assert.deepEqual([statusOf("topik:register"), statusOf("topik:score")], ["current", "locked"]);
  // B1: after the retake she registers and takes the test again; the old below-target score is history.
  seed("topik:register", "topik_registration", { sessionId: PAST });
  seed("topik:test", "topik_test");
  set("topik:register", "completed");
  set("topik:test", "completed");
  set("topik:score", "current");
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:score", requestId: rid() }), { ok: false, error: "STALE" });
});

test("retakeTopik from Upload: current with no attempt or Fix needed; sent or approved → LATER_STEP_STARTED", async () => {
  registered(PAST);
  set("topik:test", "completed");
  set("topik:score", "completed");
  seed("topik:score", "topik_score", { level: 3 }, "target_level_reached");
  set("topik:upload", "current");
  attempts = { "topik:upload": 1 };
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:upload", requestId: rid() }), { ok: false, error: "STALE" });
  for (const s of ["submitted", "completed"] as const) {
    set("topik:upload", s);
    assert.deepEqual(await call("retakeTopik", { stepKey: "topik:upload", requestId: rid() }), { ok: false, error: "LATER_STEP_STARTED" });
  }
  set("topik:upload", "changes_requested");
  assert.deepEqual(await call("retakeTopik", { stepKey: "topik:upload", requestId: rid() }), ok);
  assert.deepEqual([statusOf("topik:register"), statusOf("topik:upload")], ["current", "locked"]);
});

// --- confirmBankStep -----------------------------------------------------------------------------------

test("confirmBankStep: Plan → completed, Save opens; twice → STALE; Hold before it opens → STEP_NOT_OPEN; Save → INVALID", async () => {
  assert.deepEqual(await call("confirmBankStep", { stepKey: "bank-balance:plan", requestId: rid() }), ok);
  assert.deepEqual(kinds(), ["bank-balance:plan step_confirmed"]);
  assert.deepEqual([statusOf("bank-balance:plan"), statusOf("bank-balance:save")], ["completed", "current"]);
  assert.deepEqual(await call("confirmBankStep", { stepKey: "bank-balance:plan", requestId: rid() }), { ok: false, error: "STALE" });
  assert.deepEqual(await call("confirmBankStep", { stepKey: "bank-balance:hold", requestId: rid() }), { ok: false, error: "STEP_NOT_OPEN" });
  assert.deepEqual(await call("confirmBankStep", { stepKey: "bank-balance:save", requestId: rid() }), { ok: false, error: "INVALID" });
  assert.equal(recs.length, 1);
});

test("replay compares the step: one requestId on Plan then on Hold → REQUEST_REUSED", async () => {
  const requestId = rid();
  assert.deepEqual(await call("confirmBankStep", { stepKey: "bank-balance:plan", requestId }), ok);
  set("bank-balance:save", "completed");
  set("bank-balance:hold", "current");
  assert.deepEqual(await call("confirmBankStep", { stepKey: "bank-balance:hold", requestId }), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(statusOf("bank-balance:hold"), "current");
});

// --- addBankReport -------------------------------------------------------------------------------------

test("addBankReport: Plan open only → STEP_NOT_OPEN; under target keeps Save current; at target completes Save, Hold opens", async () => {
  assert.deepEqual(await call("addBankReport", { amountMmk: 40_000_000, owner: "father", requestId: rid() }), { ok: false, error: "STEP_NOT_OPEN" });
  set("bank-balance:plan", "completed");
  set("bank-balance:save", "current");
  assert.deepEqual(await call("addBankReport", { amountMmk: 1_000_000, owner: "mine", requestId: rid() }), ok);
  assert.equal(statusOf("bank-balance:save"), "current");
  assert.deepEqual(await call("addBankReport", { amountMmk: 30_000_000, owner: "father", requestId: rid() }), ok);
  assert.deepEqual([statusOf("bank-balance:save"), statusOf("bank-balance:hold")], ["completed", "current"]);
  assert.deepEqual(reports.map((r) => [r.amountMmk, r.owner, r.reportedBy]), [[1_000_000, "mine", STAFF], [30_000_000, "father", STAFF]]);
  assert.match(logged.at(-1) ?? "", /^long_term\.add_bank_report actor=7 student=1868 journey=j-1$/);
});

test("addBankReport: task completed → STALE; replay matches writer, amount and owner (a student's report → REQUEST_REUSED)", async () => {
  set("bank-balance:plan", "completed");
  set("bank-balance:save", "current");
  const requestId = rid();
  assert.deepEqual(await call("addBankReport", { amountMmk: 5, owner: "father", requestId }), ok);
  assert.deepEqual(await call("addBankReport", { amountMmk: 5, owner: "father", requestId }), ok);
  assert.deepEqual(await call("addBankReport", { amountMmk: 6, owner: "father", requestId }), { ok: false, error: "REQUEST_REUSED" });
  const theirs = report({ reportedBy: STUDENT, amountMmk: 5, owner: "father" });
  assert.deepEqual(await call("addBankReport", { amountMmk: 5, owner: "father", requestId: theirs.requestId }), { ok: false, error: "REQUEST_REUSED" });
  assert.equal(reports.length, 2);
  set("bank-balance", "completed");
  assert.deepEqual(await call("addBankReport", { amountMmk: 5, owner: "father", requestId: rid() }), { ok: false, error: "STALE" });
  assert.deepEqual(await call("addBankReport", { amountMmk: 0, owner: "father", requestId: rid() }), { ok: false, error: "INVALID" });
});

// --- removeBankReport ----------------------------------------------------------------------------------

test("removeBankReport: a staff report goes (Save stays); twice → STALE; a student's or the last one → NOT_REMOVABLE; another journey's → NOT_FOUND", async () => {
  set("bank-balance:save", "completed");
  const student = report({ reportedBy: STUDENT });
  const mine = report({ reportedBy: OTHER_STAFF });
  const elsewhere = report({ reportedBy: STAFF, journeyId: "j-2" });
  assert.deepEqual(await call("removeBankReport", { reportId: mine.id }), ok);
  assert.equal(mine.removedBy === null, false);
  assert.equal(reports.find((r) => r.id === mine.id)?.removedBy, STAFF);
  assert.equal(statusOf("bank-balance:save"), "completed");
  assert.deepEqual(await call("removeBankReport", { reportId: mine.id }), ok, "a retry by the same staff");
  staff = { userId: OTHER_STAFF };
  assert.deepEqual(await call("removeBankReport", { reportId: mine.id }), { ok: false, error: "STALE" }, "someone else removed it");
  staff = { userId: STAFF };
  assert.deepEqual(await call("removeBankReport", { reportId: student.id }), { ok: false, error: "NOT_REMOVABLE" });
  assert.deepEqual(await call("removeBankReport", { reportId: elsewhere.id }), { ok: false, error: "NOT_FOUND" });

  reports = [];
  const only = report({ reportedBy: STAFF });
  report({ reportedBy: STAFF, removedBy: STAFF });
  assert.deepEqual(await call("removeBankReport", { reportId: only.id }), { ok: false, error: "NOT_REMOVABLE" });
  assert.equal(only.removedBy, null);
});

test("removeBankReport after Hold is confirmed → NOT_REMOVABLE (Hold and parent support stay as judged)", async () => {
  set("bank-balance:hold", "completed");
  report({ reportedBy: STUDENT });
  const staffs = report({ reportedBy: STAFF });
  assert.deepEqual(await call("removeBankReport", { reportId: staffs.id }), { ok: false, error: "NOT_REMOVABLE" });
  assert.equal(staffs.removedBy, null);
});
