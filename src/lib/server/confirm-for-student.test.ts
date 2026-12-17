import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { WorkflowStatus } from "@/shared/checklist/status";
import type { Checklist } from "./checklist-status";
import type { ConfirmStore, ConfirmTx } from "./confirm-for-student";
import type { RecordRow } from "./step-records";
import { testEnv } from "./auth-test-utils";
import { StudentDeactivatedError } from "./student-deactivated";

before(() => {
  Object.assign(process.env, testEnv);
});

// 36.4 Staff confirms and choices (feature doc 36 "36.4"): the three dedicated actions on a fake
// transaction. Real SQL, the trigger and the notification row: confirm-for-student.db.test.ts.

const STUDENT = 1868;
const STAFF = 200;
const OTHER_STAFF = 201;
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TASK = { visa: u(1), arrival: u(2), item: u(3) };
const STEP = { tb: u(11), papers: u(12), before: u(21), arrival: u(22), item: u(31), itemStaff: u(32), passport: u(41) };
const TODAY = "2026-12-17";

type StepFact = { id: string; key: string; kind: string; taskId: string; taskKey: string; actor: string; completion: string };
const facts: StepFact[] = [
  { id: STEP.tb, key: "tb-test", kind: "upload", taskId: TASK.visa, taskKey: "visa-application", actor: "student", completion: "review" },
  { id: STEP.papers, key: "visa-papers", kind: "upload", taskId: TASK.visa, taskKey: "visa-application", actor: "student", completion: "review" },
  { id: STEP.before, key: "before-flight", kind: "confirmation", taskId: TASK.arrival, taskKey: "arrival", actor: "student", completion: "manual" },
  { id: STEP.arrival, key: "confirm-arrival", kind: "confirmation", taskId: TASK.arrival, taskKey: "arrival", actor: "student", completion: "manual" },
  { id: STEP.item, key: "uat36-confirm", kind: "confirmation", taskId: TASK.item, taskKey: "uat36-t", actor: "student", completion: "manual" },
  { id: STEP.itemStaff, key: "uat36-staff", kind: "confirmation", taskId: TASK.item, taskKey: "uat36-t", actor: "meetta", completion: "manual" },
  { id: STEP.passport, key: "passport-copy:upload", kind: "upload", taskId: TASK.item, taskKey: "uat36-t", actor: "student", completion: "review" },
];

type World = {
  status: Record<string, WorkflowStatus>;
  records: RecordRow[];
  open: Set<string>;
  papersApproved: boolean;
  hospitals: string[];
  active: boolean;
  deactivated: boolean;
  notifications: { recordId: string; id: string }[];
};
let w: World;
let seq = 0;
function reset() {
  seq = 0;
  w = {
    status: { [STEP.tb]: "current", [STEP.papers]: "current", [STEP.before]: "current", [STEP.arrival]: "current", [STEP.item]: "current", [STEP.itemStaff]: "current", [STEP.passport]: "current" },
    records: [],
    open: new Set(),
    papersApproved: true,
    hospitals: ["nine-star", "bawga"],
    active: true,
    deactivated: false,
    notifications: [],
  };
}

const list = (): Checklist => ({
  tasks: Object.values(TASK).map((id) => ({ id, key: id, stage: "visa", required: true, completion: "children", prerequisites: [], status: "current" })),
  steps: facts.map((f) => ({ id: f.id, key: f.key, taskId: f.taskId, parentId: null, required: true, completion: f.completion, prerequisites: [], status: w.status[f.id] })),
  skipped: [],
});

const fact = (id: string) => facts.find((f) => f.id === id);
const unused = () => {
  throw new Error("not used by these actions");
};

function fakeTx(): ConfirmTx {
  const newest = (key: string, kind: string | null) =>
    [...w.records].reverse().find((r) => fact(r.stepId)?.key === key && (kind === null || r.kind === kind)) ?? null;
  return {
    async lockJourneyOfStep(stepId, studentId) {
      if (!fact(stepId) || studentId !== STUDENT) return null;
      if (w.deactivated) throw new StudentDeactivatedError();
      return { journeyId: "j1", activeChecklistId: "c1", currentStage: "visa", currentStageKey: null };
    },
    async step(_j, stepId) {
      const f = fact(stepId);
      return f ? { ...f, status: w.status[stepId], active: w.active } : null;
    },
    async recordByRequest(stepId, requestId) {
      const r = w.records.find((x) => x.stepId === stepId && x.requestId === requestId);
      return r ? { ...r, fileIds: [] } : null;
    },
    latestRecord: async (_j, key, kind) => newest(key, kind),
    checklist: async () => list(),
    attemptCount: async () => 0,
    taskActivity: async () => false,
    staffFileCount: unused,
    topikTarget: async () => null,
    visaPapersStatus: unused,
    visaPaperCodes: unused,
    async insert(r) {
      const row: RecordRow = {
        id: u(1000 + ++seq), stepId: r.stepId, kind: r.kind, outcome: r.outcome, details: r.details, staffNote: r.staffNote,
        recordedBy: r.recordedBy, recordedAt: new Date(Date.UTC(2026, 11, 17, 0, seq)).toISOString(), requestId: r.requestId,
      };
      w.records.push(row);
      return row;
    },
    async apply(change) {
      for (const s of change.steps) w.status[s.id] = s.status;
    },
    openAttempt: async (stepId) => w.open.has(stepId),
    requiredPapersApproved: async () => w.papersApproved,
    stepConfig: async (stepId) => (stepId === STEP.tb ? { acceptedHospitals: w.hospitals } : {}),
    async notifyConfirmed(recordId) {
      if (w.notifications.some((n) => n.recordId === recordId)) return null;
      const id = String(500 + w.notifications.length);
      w.notifications.push({ recordId, id });
      return id;
    },
    async confirmedNotification(recordId) {
      const n = w.notifications.find((x) => x.recordId === recordId);
      return n ? { studentId: STUDENT, notificationId: n.id } : null;
    },
  };
}

const store: ConfirmStore = { transact: (fn) => fn(fakeTx()) };
let pushes: unknown[];
let logs: string[];
const deps = (userId: number | null = STAFF) => ({
  getStaff: async () => (userId === null ? null : { userId }),
  store,
  push: (p: unknown) => void pushes.push(p),
  log: (l: string) => void logs.push(l),
  today: () => TODAY,
});
const mod = () => import("./confirm-for-student");
const base = (stepId: string, expectedLatestId: string | null = null, requestId = u(9000 + seq++)) => ({
  studentId: STUDENT, stepId, requestId, expectedLatestId,
});

function start() {
  reset();
  pushes = [];
  logs = [];
}

test("UNAUTHORIZED before anything is parsed or read", async () => {
  start();
  const { confirmForStudent, chooseHospitalForStudent, markItemDoneForStudent } = await mod();
  const throwing: ConfirmStore = { transact: () => Promise.reject(new Error("read before the staff check")) };
  const d = { ...deps(null), store: throwing };
  assert.deepEqual(await confirmForStudent({}, d), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(await chooseHospitalForStudent({}, d), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(await markItemDoneForStudent({}, d), { ok: false, code: "UNAUTHORIZED" });
});

test("strict input: studentId required, a staffNote, fileIds, kind or bad ids are INVALID", async () => {
  start();
  const { confirmForStudent, chooseHospitalForStudent, markItemDoneForStudent } = await mod();
  const ok = base(STEP.before);
  const { studentId: _s, ...noStudent } = ok;
  for (const bad of [noStudent, { ...ok, staffNote: "x" }, { ...ok, fileIds: [] }, { ...ok, kind: "step_confirmed" }, { ...ok, stepId: "x" }, { ...ok, expectedLatestId: undefined }])
    assert.deepEqual(await confirmForStudent(bad, deps()), { ok: false, code: "INVALID" }, JSON.stringify(bad));
  assert.deepEqual(await chooseHospitalForStudent({ ...base(STEP.tb), hospitalId: " " }, deps()), { ok: false, code: "INVALID" });
  assert.deepEqual(await chooseHospitalForStudent(base(STEP.tb), deps()), { ok: false, code: "INVALID" });
  assert.deepEqual(await markItemDoneForStudent({ ...base(STEP.item), doneOn: TODAY }, deps()), { ok: false, code: "INVALID" });
  assert.equal(w.records.length, 0);
});

test("confirm Before flight: step_confirmed by staff, step completed, one notification pushed after, ids-only log", async () => {
  start();
  const { confirmForStudent } = await mod();
  const input = base(STEP.before);
  const r = await confirmForStudent(input, deps());
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r, { ok: true, recordId: w.records[0].id, replayed: false, unchanged: false });
  assert.deepEqual(w.records.map((x) => [x.kind, x.outcome, x.details, x.staffNote, x.recordedBy]), [["step_confirmed", null, {}, null, STAFF]]);
  assert.equal(w.status[STEP.before], "completed");
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: "500", actorId: STAFF }]);
  assert.deepEqual(logs, [`confirm_for_student actor=${STAFF} student=${STUDENT} journey=j1 step=${STEP.before} record=${r.recordId}`]);

  // Replay: the first result, no second row or notification, the stored row pushed again.
  assert.deepEqual(await confirmForStudent(input, deps()), { ok: true, recordId: r.recordId, replayed: true, unchanged: false });
  assert.equal(w.records.length, 1);
  assert.equal(w.notifications.length, 1);
  assert.deepEqual(pushes[1], pushes[0]);
  // The same requestId from another staff member is another request.
  assert.deepEqual(await confirmForStudent(input, deps(OTHER_STAFF)), { ok: false, code: "REQUEST_REUSED" });
});

test("confirm: the step key decides; any other step is INVALID", async () => {
  start();
  const { confirmForStudent } = await mod();
  for (const id of [STEP.tb, STEP.item, STEP.passport])
    assert.deepEqual(await confirmForStudent(base(id), deps()), { ok: false, code: "INVALID" });
  assert.equal(w.records.length, 0);
});

test("STALE first: someone confirmed while the dialog was open (before the status gate); a re-confirmed plan", async () => {
  start();
  const { confirmForStudent } = await mod();
  w.records.push({ id: u(77), stepId: STEP.arrival, kind: "step_confirmed", outcome: null, details: {}, staffNote: null, recordedBy: STUDENT, recordedAt: "2026-12-16T00:00:00.000Z", requestId: u(78) });
  w.status[STEP.arrival] = "completed";
  assert.deepEqual(await confirmForStudent(base(STEP.arrival, null), deps()), { ok: false, code: "STALE" });
  w.active = false;
  assert.deepEqual(await confirmForStudent(base(STEP.before), deps()), { ok: false, code: "STALE" });
  assert.equal(w.records.length, 1);
  assert.equal(pushes.length, 0);
});

test("STEP_NOT_OPEN: a completed or locked confirm step, a submitted Visa papers / TB, a waiting send", async () => {
  start();
  const { confirmForStudent, chooseHospitalForStudent } = await mod();
  w.status[STEP.before] = "completed";
  assert.deepEqual(await confirmForStudent(base(STEP.before), deps()), { ok: false, code: "STEP_NOT_OPEN" });
  w.status[STEP.arrival] = "changes_requested";
  assert.deepEqual(await confirmForStudent(base(STEP.arrival), deps()), { ok: false, code: "STEP_NOT_OPEN" });
  w.status[STEP.papers] = "completed";
  assert.deepEqual(await confirmForStudent(base(STEP.papers), deps()), { ok: false, code: "STEP_NOT_OPEN" });
  w.status[STEP.papers] = "changes_requested";
  w.open.add(STEP.papers);
  assert.deepEqual(await confirmForStudent(base(STEP.papers), deps()), { ok: false, code: "STEP_NOT_OPEN" });
  w.open.add(STEP.tb);
  assert.deepEqual(await chooseHospitalForStudent({ ...base(STEP.tb), hospitalId: "bawga" }, deps()), { ok: false, code: "STEP_NOT_OPEN" });
  w.open.clear();
  w.status[STEP.tb] = "locked";
  assert.deepEqual(await chooseHospitalForStudent({ ...base(STEP.tb), hospitalId: "bawga" }, deps()), { ok: false, code: "STEP_NOT_OPEN" });
  assert.equal(w.records.length, 0);
  assert.equal(w.notifications.length, 0);
});

test("Visa papers: REQUIRED_PAPERS_MISSING until every required paper is Approved; then finished from changes_requested", async () => {
  start();
  const { confirmForStudent } = await mod();
  w.papersApproved = false;
  assert.deepEqual(await confirmForStudent(base(STEP.papers), deps()), { ok: false, code: "REQUIRED_PAPERS_MISSING" });
  w.papersApproved = true;
  w.status[STEP.papers] = "changes_requested";
  const r = await confirmForStudent(base(STEP.papers), deps());
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(w.status[STEP.papers], "completed");
  assert.equal(w.records[0].kind, "step_confirmed");
});

test("TB hospital: in acceptedHospitals else INVALID; no status change; same hospital as the latest: no write, no notification", async () => {
  start();
  const { chooseHospitalForStudent } = await mod();
  assert.deepEqual(await chooseHospitalForStudent({ ...base(STEP.tb), hospitalId: "mandalar" }, deps()), { ok: false, code: "INVALID" });
  const r = await chooseHospitalForStudent({ ...base(STEP.tb), hospitalId: "bawga" }, deps());
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(w.records.map((x) => [x.kind, x.details]), [["tb_hospital", { hospitalId: "bawga" }]]);
  assert.equal(w.status[STEP.tb], "current");
  assert.equal(w.notifications.length, 1);
  const same = await chooseHospitalForStudent({ ...base(STEP.tb, r.recordId), hospitalId: "bawga" }, deps());
  assert.deepEqual(same, { ok: true, recordId: r.recordId, replayed: false, unchanged: true });
  assert.equal(w.records.length, 1);
  assert.equal(w.notifications.length, 1);
  assert.equal(pushes.length, 1);
  // The student chose meanwhile (expectedLatestId differs): STALE.
  assert.deepEqual(await chooseHospitalForStudent({ ...base(STEP.tb, null), hospitalId: "nine-star" }, deps()), { ok: false, code: "STALE" });
  // Changed from changes_requested.
  w.status[STEP.tb] = "changes_requested";
  const changed = await chooseHospitalForStudent({ ...base(STEP.tb, r.recordId), hospitalId: "nine-star" }, deps());
  assert.ok(changed.ok, JSON.stringify(changed));
  assert.equal(w.records.length, 2);
  // Only on tb-test.
  assert.deepEqual(await chooseHospitalForStudent({ ...base(STEP.before), hospitalId: "bawga" }, deps()), { ok: false, code: "INVALID" });
});

test("Mark done for student: a staff-added student/manual confirmation step; item_done done with Yangon today", async () => {
  start();
  const { markItemDoneForStudent } = await mod();
  assert.deepEqual(await markItemDoneForStudent(base(STEP.itemStaff), deps()), { ok: false, code: "INVALID" });
  assert.deepEqual(await markItemDoneForStudent(base(STEP.before), deps()), { ok: false, code: "INVALID" });
  const r = await markItemDoneForStudent(base(STEP.item), deps());
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(w.records.map((x) => [x.kind, x.outcome, x.details]), [["item_done", "done", { doneOn: TODAY }]]);
  assert.equal(w.status[STEP.item], "completed");
  assert.equal(w.notifications.length, 1);
  assert.match(logs[0], /^mark_done_for_student actor=200 student=1868 journey=j1 step=\S+ record=\S+$/);
  // Completed: the newest record is that done → with the right expectedLatestId it is STEP_NOT_OPEN.
  assert.deepEqual(await markItemDoneForStudent(base(STEP.item, r.recordId), deps()), { ok: false, code: "STEP_NOT_OPEN" });
});

test("a deactivated student is STUDENT_DEACTIVATED; another student's step is NOT_FOUND", async () => {
  start();
  const { confirmForStudent } = await mod();
  assert.deepEqual(await confirmForStudent({ ...base(STEP.before), studentId: 7 }, deps()), { ok: false, code: "NOT_FOUND" });
  w.deactivated = true;
  assert.deepEqual(await confirmForStudent(base(STEP.before), deps()), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.equal(w.records.length, 0);
});

test("a step with no title: the write stands, no notification or push", async () => {
  start();
  const { confirmForStudent } = await mod();
  const noTitle: ConfirmStore = { transact: (fn) => fn({ ...fakeTx(), notifyConfirmed: async () => null }) };
  const r = await confirmForStudent(base(STEP.before), { ...deps(), store: noTitle });
  assert.ok(r.ok);
  assert.equal(pushes.length, 0);
});
