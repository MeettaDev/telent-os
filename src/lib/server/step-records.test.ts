import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn, testEnv } from "./auth-test-utils";
import type { Checklist, ChecklistStep, ChecklistTask, Stage, WorkflowStatus } from "./checklist-status";
import type {
  NewRecord,
  RecordRow,
  StatusChange,
  StepRecordStore,
  StepRecordTx,
} from "./step-records";

let mod: typeof import("./step-records");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./step-records");
});
const recordInTx: typeof import("./step-records").recordInTx = (...a) => mod.recordInTx(...a);
const recordStepOutcome: typeof import("./step-records").recordStepOutcome = (...a) => mod.recordStepOutcome(...a);
const latestRecordSql: typeof import("./step-records").latestRecordSql = (...a) => mod.latestRecordSql(...a);
const items = () => ({ set: mod.setItemAppointment, done: mod.markItemDone, undo: mod.undoItemDone });

// 09.0 staff record core: replay, stale, open checks, guards and every per-kind effect, on an
// in-memory transaction. The SQL (latestRecord scope) is checked by its text.

const STAFF = 7;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const needs = (key: string, outcome?: string) => [{ key, state: "completed", ...(outcome ? { outcome } : {}) }];

const task = (key: string, over: Partial<ChecklistTask> = {}): ChecklistTask => ({
  id: key, key, stage: "application", required: true, completion: "children", prerequisites: [], status: "current", ...over,
});
const step = (key: string, taskId: string, over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id: key, key, taskId, parentId: null, required: true, completion: "manual", prerequisites: [], status: "locked", ...over,
});

/** University application + Visa + Arrival, in the shape revision 7 copies. */
function journeyList(): Checklist {
  return {
    tasks: [
      task("university-application"),
      task("visa-application", { stage: "visa", status: "locked", prerequisites: needs("acceptance-tuition", "admission_certificate_received") }),
      task("arrival", { stage: "arrival", status: "locked", prerequisites: needs("visa-result", "issued") }),
    ],
    steps: [
      step("application-submit", "university-application", { status: "current" }),
      step("school-interview", "university-application", { prerequisites: needs("application-submit") }),
      step("application-result", "university-application", { prerequisites: needs("school-interview") }),
      step("acceptance-tuition", "university-application", { prerequisites: needs("application-result", "accepted") }),
      step("tuition-receipt", "university-application", { completion: "submission", prerequisites: needs("application-result", "accepted") }),
      step("tuition-invoice", "university-application", { required: false, prerequisites: needs("application-result", "accepted") }),
      step("visa-number", "visa-application"),
      step("tb-test", "visa-application", { completion: "review", prerequisites: needs("visa-number") }),
      step("visa-papers", "visa-application", { completion: "review", prerequisites: needs("tb-test") }),
      step("embassy-submit", "visa-application", { completion: "submission", prerequisites: needs("visa-papers") }),
      step("visa-result", "visa-application", { prerequisites: needs("embassy-submit") }),
      step("arrival:land", "arrival"),
      step("book-flight", "arrival", { completion: "submission" }),
    ],
  };
}

/** 28.2: TOPIK and Bank balance, as the plan copies them. */
function longTermList(): Checklist {
  const t = (key: string) => task(key, { stage: "documents" });
  return {
    tasks: [t("topik"), t("bank-balance")],
    steps: [
      step("topik:study", "topik", { status: "current" }),
      step("topik:register", "topik", { completion: "submission", prerequisites: needs("topik:study") }),
      step("topik:test", "topik", { prerequisites: needs("topik:register") }),
      step("topik:score", "topik", { prerequisites: needs("topik:test") }),
      step("topik:upload", "topik", { completion: "review", prerequisites: needs("topik:score", "target_level_reached") }),
      step("bank-balance:plan", "bank-balance", { status: "current" }),
      step("bank-balance:save", "bank-balance", { prerequisites: needs("bank-balance:plan") }),
      step("bank-balance:hold", "bank-balance", { prerequisites: needs("bank-balance:save") }),
    ],
  };
}

/** 35.4: staff-added items, each its own Documents task, and a protected confirmation step. */
function itemList(): Checklist {
  const t = (key: string, status: WorkflowStatus = "current") => task(`${key}-t`, { stage: "documents", status });
  return {
    tasks: [t("uat35-appt"), t("uat35-ms"), t("uat35-confirm"), t("uat35-locked", "locked"), t("bank-balance")],
    steps: [
      step("uat35-appt", "uat35-appt-t", { completion: "recorded_outcome", status: "current" }),
      step("uat35-ms", "uat35-ms-t", { completion: "recorded_outcome", status: "current" }),
      step("uat35-confirm", "uat35-confirm-t", { status: "current" }),
      step("uat35-locked", "uat35-locked-t", { completion: "recorded_outcome" }),
      step("bank-balance:plan", "bank-balance-t", { status: "completed" }),
    ],
  };
}
/** Workflow kinds of the fake's steps (default task). */
const KINDS: Record<string, string> = {
  "uat35-appt": "appointment", "uat35-locked": "appointment", "uat35-ms": "external_milestone",
  "uat35-confirm": "confirmation", "bank-balance:plan": "confirmation", "visa-number": "appointment",
};

let list: Checklist;
let records: RecordRow[];
let applied: StatusChange[];
let inserted: NewRecord[];
/** step_record_files per record id, in sort_order. */
const recordFiles = new Map<string, string[]>();
let attempts: Record<string, number>;
let arrivalBusy: boolean;
let goodFiles: number;
let visaStatus: WorkflowStatus;
let active: boolean;
let stage: Stage;
let stageKey: string | null;

const set = (id: string, status: WorkflowStatus) => {
  const row = [...list.tasks, ...list.steps].find((r) => r.id === id);
  if (!row) throw new Error(id);
  row.status = status;
};
const statusOf = (id: string) => [...list.tasks, ...list.steps].find((r) => r.id === id)?.status;

beforeEach(() => {
  list = journeyList();
  records = [];
  applied = [];
  inserted = [];
  recordFiles.clear();
  attempts = {};
  arrivalBusy = false;
  goodFiles = 0;
  visaStatus = "current";
  active = true;
  stage = "application";
  stageKey = null;
});

const tx: StepRecordTx = {
  async lockJourneyOfStep(stepId, studentId) {
    // The fake journey belongs to student 1111 (the SQL filters j.student_id the same way).
    return list.steps.some((s) => s.id === stepId) && (studentId === undefined || studentId === 1111)
      ? { journeyId: "j-1", activeChecklistId: "c-1", currentStage: stage, currentStageKey: stageKey }
      : null;
  },
  async step(_journeyId, stepId) {
    const s = list.steps.find((x) => x.id === stepId);
    if (!s) return null;
    const t = list.tasks.find((x) => x.id === s.taskId);
    return { id: s.id, key: s.key, kind: KINDS[s.key] ?? "task", taskId: s.taskId, taskKey: t?.key ?? "", status: s.status, active };
  },
  async recordByRequest(stepId, requestId) {
    const row = records.find((r) => r.stepId === stepId && r.requestId === requestId);
    return row ? { ...row, fileIds: recordFiles.get(row.id) ?? [] } : null;
  },
  async latestRecord(_j, stepKey, kind) {
    return records.filter((r) => (r.stepId === stepKey || byUuid(r.stepId) === stepKey) && (kind === null || r.kind === kind)).at(-1) ?? null;
  },
  async checklist() {
    return structuredClone(list);
  },
  async attemptCount(_c, key) {
    return attempts[key] ?? 0;
  },
  async taskActivity() {
    return arrivalBusy;
  },
  async staffFileCount() {
    return goodFiles;
  },
  async topikTarget() {
    return null;
  },
  async visaPapersStatus() {
    return visaStatus;
  },
  async visaPaperCodes() {
    return ["form", "bank", "passport"];
  },
  async insert(r) {
    inserted.push(r);
    recordFiles.set(uuid(100 + records.length), [...r.fileIds]);
    const row: RecordRow = {
      id: uuid(100 + records.length), stepId: r.stepId, kind: r.kind, outcome: r.outcome, details: r.details,
      staffNote: r.staffNote, recordedBy: r.recordedBy, recordedAt: new Date(Date.UTC(2027, 0, 1, 0, records.length)).toISOString(),
      requestId: r.requestId,
    };
    records.push(row);
    return row;
  },
  async apply(change) {
    applied.push(change);
    for (const r of [...change.tasks, ...change.steps]) set(r.id, r.status);
    if (change.currentStage) ({ stage, stageKey } = change.currentStage);
  },
};
const store: StepRecordStore = { transact: (fn) => fn(tx) };

let request = 1;
const record = (input: Record<string, unknown>) =>
  recordInTx(tx, { requestId: uuid(request++), expectedLatestId: null, outcome: null, ...input }, STAFF);
const latestId = (stepId: string, kind: string) =>
  records.filter((r) => r.stepId === stepId && r.kind === kind).at(-1)?.id ?? null;

// step ids in this fake are the keys; the input schema wants uuids, so map them.
const ids = new Map<string, string>();
const realTx = { ...tx };
const byUuid = (id: string) => [...ids.entries()].find(([, u]) => u === id)?.[0] ?? id;
for (const key of [...journeyList().steps, ...longTermList().steps, ...itemList().steps].map((s) => s.key))
  if (!ids.has(key)) ids.set(key, uuid(ids.size + 1));
Object.assign(tx, {
  lockJourneyOfStep: (id: string, studentId?: number) => realTx.lockJourneyOfStep(byUuid(id), studentId),
  step: (j: string, id: string) => realTx.step(j, byUuid(id)),
  recordByRequest: (id: string, r: string) => realTx.recordByRequest(byUuid(id), r),
  staffFileCount: () => realTx.staffFileCount("", []),
});
const sid = (key: string) => ids.get(key) ?? key;

/** Opens the application up to `key` the way the earlier records would have. */
function openTo(...completed: string[]) {
  for (const k of completed) set(k, "completed");
}

test("recordStepOutcome: no staff session → UNAUTHORIZED; kinds other than area 11's → INVALID", async () => {
  assert.deepEqual(await recordStepOutcome({}, { getStaff: async () => null, store }), { ok: false, code: "UNAUTHORIZED" });
  const staff = async () => ({ userId: STAFF });
  set("visa-number", "current");
  const app = await recordStepOutcome(
    { stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" }, requestId: uuid(900), expectedLatestId: null },
    { getStaff: staff, store },
  );
  assert.deepEqual(app, { ok: false, code: "INVALID" });
  assert.equal(inserted.length, 0);
});

test("unknown step → NOT_FOUND; a step on an inactive checklist → STALE; wrong kind for the step → INVALID", async () => {
  assert.deepEqual(await record({ stepId: uuid(999), kind: "application_sent", details: { sentOn: "2027-01-10" } }), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await record({ stepId: sid("application-submit"), kind: "school_interview", details: { interviewOn: "2027-01-10" } }), { ok: false, code: "INVALID" });
  assert.deepEqual(await record({ stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10", extra: 1 } }), { ok: false, code: "INVALID" });
  active = false;
  assert.deepEqual(await record({ stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" } }), { ok: false, code: "STALE" });
});

test("a locked step → STEP_NOT_OPEN; nothing written", async () => {
  const r = await record({ stepId: sid("school-interview"), kind: "school_interview", details: { interviewOn: "2027-01-20" } });
  assert.deepEqual(r, { ok: false, code: "STEP_NOT_OPEN" });
  assert.equal(inserted.length, 0);
});

test("application_sent completes the step and opens school-interview; a retry replays; another writer or kind → REQUEST_REUSED", async () => {
  const input = { requestId: uuid(500), stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10", applicationNumber: " HY-2027-118 " } };
  const first = await recordInTx(tx, { ...input, expectedLatestId: null }, STAFF);
  assert.equal(first.ok, true);
  assert.equal(statusOf("application-submit"), "completed");
  assert.equal(statusOf("school-interview"), "current");
  assert.deepEqual(inserted[0].details, { sentOn: "2027-01-10", applicationNumber: "HY-2027-118" });
  const again = await recordInTx(tx, { ...input, expectedLatestId: null }, STAFF);
  assert.ok(again.ok && again.replayed && first.ok && again.record.id === first.record.id);
  assert.equal(inserted.length, 1);
  assert.deepEqual(await recordInTx(tx, { ...input, expectedLatestId: null }, STAFF + 1), { ok: false, code: "REQUEST_REUSED" });
  assert.ok(first.ok && !("requestId" in first.record));
});

test("N4: a replay must match writer, kind, outcome and details; Accepted then Not accepted on one requestId → REQUEST_REUSED", async () => {
  const input = {
    requestId: uuid(510), stepId: sid("application-result"), kind: "application_result",
    outcome: "accepted", details: { decidedOn: "2027-02-06" }, expectedLatestId: null,
  };
  openTo("application-submit", "school-interview");
  set("application-result", "current");
  assert.equal((await recordInTx(tx, input, STAFF)).ok, true);
  const again = await recordInTx(tx, input, STAFF);
  assert.ok(again.ok && again.replayed);
  assert.deepEqual(await recordInTx(tx, { ...input, outcome: "rejected" }, STAFF), { ok: false, code: "REQUEST_REUSED" });
  assert.deepEqual(
    await recordInTx(tx, { ...input, details: { decidedOn: "2027-02-07" } }, STAFF),
    { ok: false, code: "REQUEST_REUSED" },
  );
  assert.equal(inserted.length, 1);
});

test("a replay must also match the staff note and the file ids in order; else REQUEST_REUSED", async () => {
  openTo("application-submit", "school-interview", "application-result", "tuition-receipt");
  records.push({ id: uuid(80), stepId: "application-result", kind: "application_result", outcome: "accepted", details: {}, staffNote: null, recordedBy: STAFF, recordedAt: "2027-02-06T00:00:00.000Z", requestId: uuid(81) });
  set("acceptance-tuition", "current");
  goodFiles = 2;
  // Hex letters, so the case of the ids matters.
  const [fileA, fileB, fileC] = ["a", "b", "c"].map((x) => `${x.repeat(8)}-0000-4000-8000-0000000000ef`);
  const input = {
    requestId: uuid(520), stepId: sid("acceptance-tuition"), kind: "admission_certificate",
    outcome: "admission_certificate_received", details: { receivedOn: "2027-02-26" },
    staffNote: "Original seen", fileIds: [fileA, fileB], expectedLatestId: null,
  };
  const first = await recordInTx(tx, input, STAFF);
  assert.equal(first.ok, true);
  // Identical (the note normalized the same way) replays the stored row.
  const again = await recordInTx(tx, { ...input, staffNote: "  Original seen " }, STAFF);
  assert.ok(again.ok && again.replayed && first.ok && again.record.id === first.record.id);
  // uuids compare case-insensitively: an uppercase retry still replays.
  const upper = await recordInTx(tx, { ...input, fileIds: input.fileIds.map((id) => id.toUpperCase()) }, STAFF);
  assert.ok(upper.ok && upper.replayed);
  const reused = { ok: false, code: "REQUEST_REUSED" };
  assert.deepEqual(await recordInTx(tx, { ...input, staffNote: "Copy seen" }, STAFF), reused);
  assert.deepEqual(await recordInTx(tx, { ...input, staffNote: undefined }, STAFF), reused);
  assert.deepEqual(await recordInTx(tx, { ...input, fileIds: [fileB, fileA] }, STAFF), reused);
  assert.deepEqual(await recordInTx(tx, { ...input, fileIds: [fileA, fileC] }, STAFF), reused);
  assert.deepEqual(await recordInTx(tx, { ...input, fileIds: [fileA] }, STAFF), reused);
  assert.equal(inserted.length, 1);
});

test("a replay without a note matches an empty note", async () => {
  const input = { requestId: uuid(530), stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" }, expectedLatestId: null };
  assert.equal((await recordInTx(tx, input, STAFF)).ok, true);
  const again = await recordInTx(tx, { ...input, staffNote: "   " }, STAFF);
  assert.ok(again.ok && again.replayed);
  assert.deepEqual(await recordInTx(tx, { ...input, staffNote: "x" }, STAFF), { ok: false, code: "REQUEST_REUSED" });
});

test("expectedLatestId must equal the latest row of that kind (STALE otherwise)", async () => {
  const base = { stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" } };
  assert.equal((await record(base)).ok, true);
  assert.deepEqual(await record(base), { ok: false, code: "STALE" });
  const change = await record({ ...base, expectedLatestId: latestId("application-submit", "application_sent") });
  assert.equal(change.ok, true);
});

test("application_result: accepted completes and opens tuition; rejected stays current; Accepted → Not accepted re-locks tuition", async () => {
  openTo("application-submit", "school-interview");
  set("application-result", "current");
  const rejected = await record({ stepId: sid("application-result"), kind: "application_result", outcome: "rejected", details: { decidedOn: "2027-02-05" } });
  assert.equal(rejected.ok, true);
  assert.equal(statusOf("application-result"), "current");
  assert.equal(statusOf("acceptance-tuition"), "locked");

  const accepted = await record({
    stepId: sid("application-result"), kind: "application_result", outcome: "accepted", details: { decidedOn: "2027-02-06" },
    expectedLatestId: latestId("application-result", "application_result"),
  });
  assert.equal(accepted.ok, true);
  assert.equal(statusOf("application-result"), "completed");
  for (const k of ["acceptance-tuition", "tuition-receipt", "tuition-invoice"]) assert.equal(statusOf(k), "current", k);

  stage = "application";
  const back = await record({
    stepId: sid("application-result"), kind: "application_result", outcome: "rejected", details: { decidedOn: "2027-02-07" },
    expectedLatestId: latestId("application-result", "application_result"),
  });
  assert.equal(back.ok, true);
  assert.equal(statusOf("application-result"), "current");
  for (const k of ["acceptance-tuition", "tuition-receipt", "tuition-invoice"]) assert.equal(statusOf(k), "locked", k);
  assert.equal(applied.at(-1)?.currentStage, null);
});

test("an outcome the kind doesn't allow, or a hyphenated one, is INVALID", async () => {
  openTo("application-submit", "school-interview");
  set("application-result", "current");
  for (const outcome of ["admission-certificate-received", "maybe", null])
    assert.deepEqual(
      await record({ stepId: sid("application-result"), kind: "application_result", outcome, details: { decidedOn: "2027-02-05" } }),
      { ok: false, code: "INVALID" },
    );
});

test("tuition_invoice changes no status", async () => {
  openTo("application-submit", "school-interview", "application-result");
  records.push({ id: uuid(80), stepId: "application-result", kind: "application_result", outcome: "accepted", details: {}, staffNote: null, recordedBy: STAFF, recordedAt: "2027-02-06T00:00:00.000Z", requestId: uuid(81) });
  set("acceptance-tuition", "current");
  const r = await record({ stepId: sid("acceptance-tuition"), kind: "tuition_invoice", details: { amountMinor: 4500000, currency: "KRW", payBy: "2027-02-19" } });
  assert.equal(r.ok, true);
  assert.equal(applied.length, 0);
});

test("admission_certificate: RECEIPT_MISSING, FILE_REQUIRED, FILE_INVALID; with both it completes the task and opens Visa", async () => {
  openTo("application-submit", "school-interview", "application-result");
  records.push({ id: uuid(80), stepId: "application-result", kind: "application_result", outcome: "accepted", details: {}, staffNote: null, recordedBy: STAFF, recordedAt: "2027-02-06T00:00:00.000Z", requestId: uuid(81) });
  set("acceptance-tuition", "current");
  set("tuition-receipt", "current");
  const cert = (fileIds: string[]) =>
    record({ stepId: sid("acceptance-tuition"), kind: "admission_certificate", outcome: "admission_certificate_received", details: { receivedOn: "2027-02-26" }, fileIds });
  assert.deepEqual(await cert([uuid(70)]), { ok: false, code: "FILE_INVALID" });
  goodFiles = 1;
  assert.deepEqual(await cert([uuid(70)]), { ok: false, code: "RECEIPT_MISSING" });
  set("tuition-receipt", "completed");
  assert.deepEqual(await cert([]), { ok: false, code: "FILE_REQUIRED" });
  const ok = await cert([uuid(70)]);
  assert.equal(ok.ok, true);
  assert.deepEqual(inserted.at(-1)?.fileIds, [uuid(70)]);
  assert.equal(statusOf("acceptance-tuition"), "completed");
  assert.equal(statusOf("university-application"), "completed");
  assert.equal(statusOf("visa-application"), "current");
  assert.equal(statusOf("visa-number"), "current");
  assert.equal(stage, "visa");
});

/** Visa open up to visa-result current. */
function visaOpen() {
  for (const k of ["application-submit", "school-interview", "application-result", "acceptance-tuition", "tuition-receipt", "university-application"]) set(k, "completed");
  records.push({ id: uuid(82), stepId: "acceptance-tuition", kind: "admission_certificate", outcome: "admission_certificate_received", details: {}, staffNote: null, recordedBy: STAFF, recordedAt: "2027-02-26T00:00:00.000Z", requestId: uuid(83) });
  set("visa-application", "current");
  for (const k of ["visa-number", "tb-test", "visa-papers", "embassy-submit"]) set(k, "completed");
  set("visa-result", "current");
  stage = "visa";
}
const appointment = { applicationNumber: "V-1", embassyAt: "2027-02-08T10:00:00+06:30", location: { en: "Korean Embassy, Yangon" } };

test("visa_appointment: the first completes visa-number and opens tb-test; refused once embassy-submit has an attempt", async () => {
  for (const k of ["application-submit", "school-interview", "application-result", "acceptance-tuition", "tuition-receipt", "university-application"]) set(k, "completed");
  records.push({ id: uuid(82), stepId: "acceptance-tuition", kind: "admission_certificate", outcome: "admission_certificate_received", details: {}, staffNote: null, recordedBy: STAFF, recordedAt: "2027-02-26T00:00:00.000Z", requestId: uuid(83) });
  set("visa-application", "current");
  set("visa-number", "current");
  const first = await record({ stepId: sid("visa-number"), kind: "visa_appointment", details: appointment, staffNote: "Checked the portal" });
  assert.equal(first.ok, true);
  assert.equal(inserted[0].staffNote, "Checked the portal");
  assert.equal(statusOf("visa-number"), "completed");
  assert.equal(statusOf("tb-test"), "current");
  const count = applied.length;
  const change = await record({ stepId: sid("visa-number"), kind: "visa_appointment", details: appointment, expectedLatestId: latestId("visa-number", "visa_appointment") });
  assert.equal(change.ok, true);
  assert.equal(applied.length, count);
  attempts["embassy-submit"] = 1;
  assert.deepEqual(
    await record({ stepId: sid("visa-number"), kind: "visa_appointment", details: appointment, expectedLatestId: latestId("visa-number", "visa_appointment") }),
    { ok: false, code: "LOCKED_AFTER_HAND_IN" },
  );
});

const result = (outcome: string, details: Record<string, unknown>) =>
  record({ stepId: sid("visa-result"), kind: "visa_result", outcome, details, expectedLatestId: latestId("visa-result", "visa_result") });

test("visa_result issued completes the step and task and unlocks Arrival; away from Issued re-locks Arrival and moves the stage back", async () => {
  visaOpen();
  assert.equal((await result("issued", { issuedOn: "2027-02-20" })).ok, true);
  assert.equal(statusOf("visa-result"), "completed");
  assert.equal(statusOf("visa-application"), "completed");
  assert.equal(statusOf("arrival"), "current");
  assert.equal(statusOf("arrival:land"), "current");
  assert.equal(stage, "arrival");
  assert.equal((await result("refused", {})).ok, true);
  assert.equal(statusOf("visa-result"), "current");
  assert.equal(statusOf("visa-application"), "current");
  assert.equal(statusOf("arrival"), "locked");
  assert.equal(statusOf("arrival:land"), "locked");
  assert.equal(stage, "visa");
});

test("visa_result: details must match the outcome; refused with fields is INVALID", async () => {
  visaOpen();
  assert.deepEqual(await result("issued", {}), { ok: false, code: "INVALID" });
  assert.deepEqual(await result("refused", { issuedOn: "2027-02-20" }), { ok: false, code: "INVALID" });
  assert.deepEqual(await result("more_documents", { paperCodes: [], message: "x" }), { ok: false, code: "INVALID" });
});

test("visa_result more_documents reopens visa-papers; away from it recomputes visa-papers and a submitted attempt stays submitted", async () => {
  visaOpen();
  assert.equal((await result("more_documents", { paperCodes: ["bank"], message: "New bank certificate" })).ok, true);
  assert.equal(statusOf("visa-papers"), "changes_requested");
  assert.equal(statusOf("visa-result"), "current");
  assert.equal(statusOf("embassy-submit"), "completed");
  assert.equal(statusOf("visa-application"), "current");
  visaStatus = "submitted";
  assert.equal((await result("refused", {})).ok, true);
  assert.equal(statusOf("visa-papers"), "submitted");
  visaStatus = "completed";
  set("visa-papers", "completed");
  assert.equal((await result("more_documents", { paperCodes: ["form"], message: "Form" })).ok, true);
  assert.equal((await result("refused", {})).ok, true);
  assert.equal(statusOf("visa-papers"), "completed");
});

test("visa_result more_documents with a code not on the visa-papers step is INVALID and writes nothing", async () => {
  visaOpen();
  assert.deepEqual(await result("more_documents", { paperCodes: ["bank", "fee"], message: "x" }), { ok: false, code: "INVALID" });
  assert.equal(inserted.length, 0);
  assert.equal(applied.length, 0);
  assert.equal(statusOf("visa-papers"), "completed");
  assert.equal((await result("more_documents", { paperCodes: ["bank", "passport"], message: "x" })).ok, true);
  assert.equal(inserted.length, 1);
});

test("visa_result more_documents while the student's resent visa papers wait for review → PAPERS_WAITING; nothing written", async () => {
  visaOpen();
  assert.equal((await result("more_documents", { paperCodes: ["bank"], message: "New bank certificate" })).ok, true);
  // The student resends: visa-papers is submitted (attempt 2 waiting).
  set("visa-papers", "submitted");
  const rows = inserted.length;
  const changes = applied.length;
  // More documents → More documents (a correction) and Refused → More documents are both refused.
  assert.deepEqual(await result("more_documents", { paperCodes: ["form"], message: "Form too" }), { ok: false, code: "PAPERS_WAITING" });
  assert.equal(inserted.length, rows);
  assert.equal(applied.length, changes);
  assert.equal(statusOf("visa-papers"), "submitted");
  visaStatus = "submitted";
  assert.equal((await result("refused", {})).ok, true);
  assert.deepEqual(await result("more_documents", { paperCodes: ["form"], message: "Form" }), { ok: false, code: "PAPERS_WAITING" });
  assert.equal(statusOf("visa-papers"), "submitted");
});

test("visa_result more_documents after staff decided the resent papers records and reopens visa-papers", async () => {
  visaOpen();
  assert.equal((await result("more_documents", { paperCodes: ["bank"], message: "New bank certificate" })).ok, true);
  // The student resent and staff approved: visa-papers completed again.
  set("visa-papers", "completed");
  const rows = inserted.length;
  assert.equal((await result("more_documents", { paperCodes: ["form"], message: "Form" })).ok, true);
  assert.equal(inserted.length, rows + 1);
  assert.equal(statusOf("visa-papers"), "changes_requested");
});

test("visa_result is refused once Arrival has a record, attempt or completed step", async () => {
  visaOpen();
  arrivalBusy = true;
  assert.deepEqual(await result("issued", { issuedOn: "2027-02-20" }), { ok: false, code: "LOCKED_AFTER_ARRIVAL" });
  assert.equal(inserted.length, 0);
});

test("latestRecordSql: newest by recorded_at then id; application and visa tasks only within the same-application run", () => {
  const q = latestRecordSql("j-1", "visa-result", "visa_result");
  const text = q.sql.replace(/\s+/g, " ");
  assert.match(text, /ORDER BY r\.recorded_at DESC, r\.id DESC LIMIT 1/);
  assert.match(text, /c\.university_program_id IS DISTINCT FROM a\.university_program_id ORDER BY c\.assigned_at DESC, c\.id DESC LIMIT 1/);
  assert.match(text, /t\.task_key <> ALL\(\?::text\[\]\) OR EXISTS \( SELECT 1 FROM student_checklist_tasks ct WHERE ct\.task_id = t\.id AND ct\.journey_id = t\.journey_id AND ct\.checklist_id IN \(SELECT id FROM run\)\)/);
  assert.ok(q.values.some((v) => Array.isArray(v) && v.join() === "university-application,visa-application"));
  // The scope itself (A -> B -> A, A -> A, null programs) is proven on Postgres: step-records.db.test.ts.
});

test("practice_done is written only from completeBooking; it changes no status", async () => {
  openTo("application-submit");
  set("school-interview", "current");
  const input = { requestId: uuid(900), expectedLatestId: null, outcome: null, stepId: sid("school-interview"), kind: "practice_done", details: { bookingId: uuid(901) } };
  assert.deepEqual(await recordInTx(tx, input, STAFF), { ok: false, code: "INVALID" });
  assert.equal(records.filter((r) => r.kind === "practice_done").length, 0);
  const r = await recordInTx(tx, input, STAFF, { fromCompleteBooking: true });
  assert.equal(r.ok, true);
  assert.equal(applied.length, 0);
});

// 12.1: staff flight details (arrival_itinerary) through the generic action.
const staffOnly = async () => ({ userId: STAFF });
const itinerary = (over: Record<string, unknown> = {}) =>
  recordStepOutcome(
    {
      stepId: sid("book-flight"), kind: "arrival_itinerary", outcome: null,
      details: { departOn: "2027-03-01", departTime: "23:35", landOn: "2027-03-02" },
      requestId: uuid(request++), expectedLatestId: latestId("book-flight", "arrival_itinerary"), ...over,
    },
    { getStaff: staffOnly, store },
  );
/** Visa Issued (the arrival task's prerequisite) and Arrival unlocked. */
const arrivalOpen = () => {
  set("visa-result", "completed");
  records.push({
    id: uuid(800), stepId: "visa-result", kind: "visa_result", outcome: "issued", details: { issuedOn: "2027-02-20" },
    staffNote: null, recordedBy: STAFF, recordedAt: "2027-02-20T00:00:00.000Z", requestId: uuid(801),
  });
  set("arrival", "current");
  set("book-flight", "current");
};

test("arrival_itinerary on book-flight: staff save ok, no status change; on another step → INVALID", async () => {
  arrivalOpen();
  const r = await itinerary({ staffNote: "Agent booked" });
  assert.equal(r.ok, true);
  assert.equal(inserted.at(-1)?.staffNote, "Agent booked");
  assert.equal(applied.length, 0);
  assert.equal(statusOf("book-flight"), "current");
  set("book-flight", "completed");
  assert.equal((await itinerary({ details: {} })).ok, true);
  assert.equal(applied.length, 0);
  set("arrival:land", "current");
  assert.deepEqual(await itinerary({ stepId: sid("arrival:land"), expectedLatestId: null }), { ok: false, code: "INVALID" });
});

test("recordStepOutcome: topik_score (shared, 09.4 only) → INVALID; arrival_itinerary with no staff session → UNAUTHORIZED", async () => {
  arrivalOpen();
  const topik = await recordStepOutcome(
    { stepId: sid("book-flight"), kind: "topik_score", outcome: "below_target", details: { level: 1 }, requestId: uuid(950), expectedLatestId: null },
    { getStaff: staffOnly, store },
  );
  assert.deepEqual(topik, { ok: false, code: "INVALID" });
  assert.deepEqual(
    await recordStepOutcome(
      { stepId: sid("book-flight"), kind: "arrival_itinerary", outcome: null, details: {}, requestId: uuid(951), expectedLatestId: null },
      { getStaff: async () => null, store },
    ),
    { ok: false, code: "UNAUTHORIZED" },
  );
  assert.equal(inserted.length, 0);
});

test("arrival_itinerary: a stale expectedLatestId → STALE; Arrival locked → STEP_NOT_OPEN; bad details → INVALID", async () => {
  arrivalOpen();
  assert.equal((await itinerary()).ok, true);
  assert.deepEqual(await itinerary({ expectedLatestId: null }), { ok: false, code: "STALE" });
  assert.deepEqual(await itinerary({ details: { landOn: "2027-02-01", departOn: "2027-03-01" } }), { ok: false, code: "INVALID" });
  assert.deepEqual(await itinerary({ details: { departTime: "23:35" } }), { ok: false, code: "INVALID" });
  set("arrival", "locked");
  set("book-flight", "locked");
  assert.deepEqual(await itinerary(), { ok: false, code: "STEP_NOT_OPEN" });
  assert.equal(inserted.length, 1);
});

test("arrival_itinerary with another student's id → NOT_FOUND; nothing written", async () => {
  arrivalOpen();
  assert.deepEqual(await itinerary({ studentId: 1112 }), { ok: false, code: "NOT_FOUND" });
  assert.equal(inserted.length, 0);
  assert.equal((await itinerary({ studentId: 1111 })).ok, true);
});

// 16.1: the journey lock throws for a deactivated student; the action answers the code, nothing written.
test("16.1: recordStepOutcome on a deactivated student → STUDENT_DEACTIVATED; a booking completion is let through", async () => {
  const { StudentDeactivatedError } = await import("./student-active");
  const seen: { allowDeactivated?: boolean }[] = [];
  const closedTx: StepRecordTx = {
    ...tx,
    async lockJourneyOfStep(_stepId, _studentId, options) {
      seen.push(options ?? {});
      if (!options?.allowDeactivated) throw new StudentDeactivatedError();
      return null;
    },
  };
  const closedStore: StepRecordStore = { transact: (fn) => fn(closedTx) };
  set("visa-number", "current");
  assert.deepEqual(
    await recordStepOutcome(
      { stepId: sid("visa-number"), kind: "visa_result", outcome: "approved", details: {}, requestId: uuid(960), expectedLatestId: null },
      { getStaff: async () => ({ userId: STAFF }), store: closedStore },
    ),
    { ok: false, code: "STUDENT_DEACTIVATED" },
  );
  // completePractice (a past practice booking) passes fromCompleteBooking: the lock lets it through.
  await recordInTx(
    closedTx,
    { stepId: sid("visa-number"), kind: "practice_done", outcome: null, details: { bookingId: uuid(1) }, requestId: uuid(961), expectedLatestId: null },
    STAFF,
    { fromCompleteBooking: true },
  );
  assert.deepEqual(seen, [{ allowDeactivated: false }, { allowDeactivated: true }]);
  assert.equal(inserted.length, 0);
});

test("28.1: an open task is not re-gated on its prerequisites (Undo skip never blocks a staff application record)", async () => {
  // University application opened while TOPIK was skipped; the skip was undone and TOPIK is still open.
  list.tasks.push(task("topik", { stage: "documents", status: "current" }));
  list.tasks[0].prerequisites = needs("topik");
  const r = await record({ stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" } });
  assert.equal(r.ok, true);
  assert.equal(statusOf("application-submit"), "completed");
  // The stage never moves back to Documents for the open TOPIK.
  assert.equal(stage, "application");
});

test("28.1: a locked task still checks its prerequisites; a skipped key counts as met", async () => {
  list.tasks.push(task("topik", { stage: "documents", status: "current" }));
  list.tasks[0].prerequisites = needs("topik");
  list.tasks[0].status = "locked";
  set("application-submit", "current");
  const input = { stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" } };
  assert.deepEqual(await record(input), { ok: false, code: "STEP_NOT_OPEN" });
});

test("28.1: a visa result moved off Issued never takes the stage back before visa (an open skipped-then-undone task)", async () => {
  visaOpen();
  list.tasks.push(task("topik", { stage: "documents", status: "current" }));
  assert.equal((await result("issued", { issuedOn: "2027-02-20" })).ok, true);
  stage = "arrival";
  assert.equal((await result("refused", {})).ok, true);
  assert.equal(stage, "visa");
});

test("28.1: readChecklist selects the skipped flag per task (newest task_skip_events row is skip) and sets skipped", async () => {
  const seen: string[] = [];
  const run = async (q: { sql: string }) => {
    seen.push(q.sql.replace(/\s+/g, " "));
    return seen.length === 1
      ? [
          { id: "t1", key: "topik", stage: "documents", required: true, completion: "children", prerequisites: [], status: "current", skipped: true },
          { id: "t2", key: "passport", stage: "documents", required: true, completion: "children", prerequisites: [], status: "current", skipped: false },
        ]
      : [];
  };
  const list = await mod.readChecklist(run as never, uuid(1));
  assert.deepEqual(list.skipped, ["topik"]);
  assert.ok(!("skipped" in list.tasks[0]));
  assert.match(
    seen[0],
    /COALESCE\(\(SELECT e\.action = 'skip' FROM task_skip_events e WHERE e\.journey_id = t\.journey_id AND e\.task_key = t\.task_key ORDER BY e\.acted_at DESC, e\.id DESC LIMIT 1\), false\) AS skipped/,
  );
});

test("28.1 security: a locked task refuses a staff record even when its step is open and its prerequisites are met", async () => {
  list.tasks[0].status = "locked";
  list.tasks[0].prerequisites = [];
  set("application-submit", "current");
  const r = await record({ stepId: sid("application-submit"), kind: "application_sent", details: { sentOn: "2027-01-10" } });
  assert.deepEqual(r, { ok: false, code: "STEP_NOT_OPEN" });
  assert.equal(inserted.length, 0);
});

// --- 28.2 effects: topik_retake, topik_certificate_held, step_confirmed (shared kinds, staff actions only) ---

const shared = (input: Record<string, unknown>) =>
  recordInTx(tx, { requestId: uuid(request++), expectedLatestId: null, outcome: null, ...input }, STAFF, { sharedKind: true });
const statuses = (...keys: string[]) => keys.map((k) => statusOf(k));

test("28.2 topik_retake: Test, Score and Upload lock again, Register current; the stage stays", async () => {
  list = longTermList();
  stage = "application";
  for (const k of ["topik:study", "topik:register", "topik:test"]) set(k, "completed");
  set("topik:score", "current");
  const r = await shared({ stepId: sid("topik:score"), kind: "topik_retake", details: {} });
  assert.equal(r.ok, true);
  assert.deepEqual(statuses("topik:study", "topik:register", "topik:test", "topik:score", "topik:upload", "topik"), [
    "completed", "current", "locked", "locked", "locked", "current",
  ]);
  assert.equal(stage, "application");
  assert.equal(applied.at(-1)?.currentStage, null);
});

test("28.2 topik_retake from Upload Fix needed locks Upload too", async () => {
  list = longTermList();
  for (const k of ["topik:study", "topik:register", "topik:test", "topik:score"]) set(k, "completed");
  set("topik:upload", "changes_requested");
  // Upload is open on a reached score (its outcome prerequisite).
  assert.equal((await shared({ stepId: sid("topik:score"), kind: "topik_score", outcome: "target_level_reached", details: { level: 3 } })).ok, true);
  assert.equal((await shared({ stepId: sid("topik:upload"), kind: "topik_retake", details: {} })).ok, true);
  assert.deepEqual(statuses("topik:register", "topik:test", "topik:score", "topik:upload"), ["current", "locked", "locked", "locked"]);
});

test("28.2 topik_certificate_held on Study: Study, Register, Test completed, Score opens; then the score completes Score", async () => {
  list = longTermList();
  assert.equal((await shared({ stepId: sid("topik:study"), kind: "topik_certificate_held", details: {} })).ok, true);
  assert.deepEqual(statuses("topik:study", "topik:register", "topik:test", "topik:score"), ["completed", "completed", "completed", "current"]);
  // The register and test rows change nothing more.
  const n = applied.length;
  assert.equal((await shared({ stepId: sid("topik:register"), kind: "topik_certificate_held", details: {} })).ok, true);
  assert.equal((await shared({ stepId: sid("topik:test"), kind: "topik_certificate_held", details: {} })).ok, true);
  assert.equal(applied.length, n);
  const score = await shared({ stepId: sid("topik:score"), kind: "topik_score", outcome: "target_level_reached", details: { level: 3 } });
  assert.equal(score.ok, true);
  assert.deepEqual(statuses("topik:score", "topik:upload"), ["completed", "current"]);
});

test("28.2 step_confirmed completes Bank Plan (Save opens) and Hold; on another step → INVALID", async () => {
  list = longTermList();
  assert.equal((await shared({ stepId: sid("bank-balance:plan"), kind: "step_confirmed", details: {} })).ok, true);
  assert.deepEqual(statuses("bank-balance:plan", "bank-balance:save"), ["completed", "current"]);
  set("bank-balance:save", "completed");
  set("bank-balance:hold", "current");
  assert.equal((await shared({ stepId: sid("bank-balance:hold"), kind: "step_confirmed", details: {} })).ok, true);
  assert.deepEqual(statuses("bank-balance:hold", "bank-balance"), ["completed", "completed"]);

  list = journeyList();
  set("visa-papers", "current");
  const n = inserted.length;
  assert.deepEqual(await shared({ stepId: sid("visa-papers"), kind: "step_confirmed", details: {} }), { ok: false, code: "INVALID" });
  assert.equal(inserted.length, n);
});

test("28.2 the new shared kinds stay out of recordStepOutcome and the generic core", async () => {
  list = longTermList();
  for (const kind of ["topik_retake", "topik_certificate_held", "step_confirmed"]) {
    const r = await record({ stepId: sid("topik:study"), kind, details: {} });
    assert.deepEqual(r, { ok: false, code: "INVALID" }, kind);
  }
  assert.equal(inserted.length, 0);
});

// --- 35.4 staff-added items ---------------------------------------------------------------------

const staffSession = async () => ({ userId: STAFF });
let itemRequest = 2000;
const itemInput = (key: string, extra: Record<string, unknown> = {}) => ({
  studentId: 1111, stepId: sid(key), requestId: uuid(itemRequest++), expectedLatestId: latestAny(key), ...extra,
});
const latestAny = (key: string) => records.filter((r) => byUuid(r.stepId) === key || r.stepId === key).at(-1)?.id ?? null;
const slot = { date: "2026-12-20", time: "14:30", place: " Meetta office " };

test("35.4 setItemAppointment: writes item_appointment with no status change; Set again needs the newest id", async () => {
  list = itemList();
  const first = await items().set(itemInput("uat35-appt", slot), { getStaff: staffSession, store });
  assert.ok(first.ok && !first.replayed);
  assert.deepEqual(inserted[0], {
    journeyId: "j-1", stepId: "uat35-appt", taskId: "uat35-appt-t", kind: "item_appointment", outcome: null,
    details: { date: "2026-12-20", time: "14:30", place: "Meetta office" }, staffNote: null, recordedBy: STAFF,
    requestId: inserted[0].requestId, fileIds: [],
  });
  assert.equal(statusOf("uat35-appt"), "current");
  assert.equal(applied.length, 0);
  // A stale id (null while one exists) → STALE; the newest id → ok.
  const stale = await items().set({ ...itemInput("uat35-appt", slot), expectedLatestId: null }, { getStaff: staffSession, store });
  assert.deepEqual(stale, { ok: false, code: "STALE" });
  assert.equal((await items().set(itemInput("uat35-appt", { ...slot, time: "15:00" }), { getStaff: staffSession, store })).ok, true);
});

test("35.4 the stale check runs over every kind on the step: a student's step_confirmed counts", async () => {
  list = itemList();
  set("uat35-confirm", "completed");
  set("uat35-confirm-t", "completed");
  records.push({ id: uuid(70), stepId: "uat35-confirm", kind: "step_confirmed", outcome: null, details: {}, staffNote: null, recordedBy: 1111, recordedAt: "2026-12-16T00:00:00.000Z", requestId: uuid(71) });
  const stale = await items().undo({ ...itemInput("uat35-confirm"), expectedLatestId: null }, { getStaff: staffSession, store });
  assert.deepEqual(stale, { ok: false, code: "STALE" });
  const undone = await items().undo(itemInput("uat35-confirm"), { getStaff: staffSession, store });
  assert.ok(undone.ok);
  assert.equal(inserted.at(-1)?.kind, "item_done");
  assert.equal(inserted.at(-1)?.outcome, "undone");
  assert.equal(statusOf("uat35-confirm"), "current");
  assert.equal(statusOf("uat35-confirm-t"), "current");
});

test("35.4 markItemDone completes an appointment or milestone and its task; Undo done reopens both, the stage stays", async () => {
  list = itemList();
  stage = "application";
  const done = await items().done(itemInput("uat35-ms", { doneOn: "2026-12-01" }), { getStaff: staffSession, store });
  assert.ok(done.ok);
  assert.deepEqual(inserted[0].details, { doneOn: "2026-12-01" });
  assert.equal(inserted[0].outcome, "done");
  assert.equal(statusOf("uat35-ms"), "completed");
  assert.equal(statusOf("uat35-ms-t"), "completed");
  // Done again while completed → STEP_NOT_OPEN; Set appointment on a completed appointment too.
  assert.deepEqual(await items().done(itemInput("uat35-ms", { doneOn: "2026-12-01" }), { getStaff: staffSession, store }), { ok: false, code: "STEP_NOT_OPEN" });
  const undo = await items().undo(itemInput("uat35-ms"), { getStaff: staffSession, store });
  assert.ok(undo.ok);
  assert.equal(statusOf("uat35-ms"), "current");
  assert.equal(statusOf("uat35-ms-t"), "current");
  assert.equal(stage, "application");
  assert.ok(applied.every((c) => c.currentStage === null));
  // Undo while not completed → STEP_NOT_OPEN.
  assert.deepEqual(await items().undo(itemInput("uat35-ms"), { getStaff: staffSession, store }), { ok: false, code: "STEP_NOT_OPEN" });
  await items().done(itemInput("uat35-appt", { doneOn: "2026-12-02" }), { getStaff: staffSession, store });
  assert.deepEqual(await items().set(itemInput("uat35-appt", slot), { getStaff: staffSession, store }), { ok: false, code: "STEP_NOT_OPEN" });
});

test("35.4 wrong kind, protected step, future date and bad input → INVALID; locked → STEP_NOT_OPEN; nothing written", async () => {
  list = itemList();
  const call = (fn: "set" | "done" | "undo", input: Record<string, unknown>) => items()[fn](input, { getStaff: staffSession, store });
  // Appointment on a milestone; Done on a confirmation step.
  assert.deepEqual(await call("set", itemInput("uat35-ms", slot)), { ok: false, code: "INVALID" });
  assert.deepEqual(await call("done", itemInput("uat35-confirm", { doneOn: "2026-12-01" })), { ok: false, code: "INVALID" });
  // A protected confirmation step (Bank Plan) can't be undone here.
  assert.deepEqual(await call("undo", itemInput("bank-balance:plan")), { ok: false, code: "INVALID" });
  assert.deepEqual(await call("done", itemInput("uat35-appt", { doneOn: "2999-01-01" })), { ok: false, code: "INVALID" });
  assert.deepEqual(await call("set", itemInput("uat35-appt", { ...slot, time: "25:00" })), { ok: false, code: "INVALID" });
  assert.deepEqual(await call("set", { ...itemInput("uat35-appt", slot), kind: "item_done" }), { ok: false, code: "INVALID" });
  assert.deepEqual(await call("set", itemInput("uat35-locked", slot)), { ok: false, code: "STEP_NOT_OPEN" });
  assert.deepEqual(await call("done", itemInput("uat35-locked", { doneOn: "2026-12-01" })), { ok: false, code: "STEP_NOT_OPEN" });
  assert.equal(inserted.length, 0);
});

test("35.4 item records stay out of recordStepOutcome and need the item actions", async () => {
  list = itemList();
  const r = await recordStepOutcome(
    { stepId: sid("uat35-appt"), kind: "item_appointment", details: slot, requestId: uuid(3000), expectedLatestId: null },
    { getStaff: staffSession, store },
  );
  assert.deepEqual(r, { ok: false, code: "INVALID" });
});

test("35.4 item actions: no staff session → UNAUTHORIZED; another student's step → NOT_FOUND; deactivated → STUDENT_DEACTIVATED; a retry replays", async () => {
  list = itemList();
  const none = async () => null;
  for (const fn of ["set", "done", "undo"] as const)
    assert.deepEqual(await items()[fn](itemInput("uat35-appt", slot), { getStaff: none, store }), { ok: false, code: "UNAUTHORIZED" });
  assert.deepEqual(
    await items().set({ ...itemInput("uat35-appt", slot), studentId: 2222 }, { getStaff: staffSession, store }),
    { ok: false, code: "NOT_FOUND" },
  );
  // studentId is required: the page's student.
  const noStudent: Record<string, unknown> = itemInput("uat35-appt", slot);
  delete noStudent.studentId;
  assert.deepEqual(await items().set(noStudent, { getStaff: staffSession, store }), { ok: false, code: "INVALID" });
  const input = itemInput("uat35-appt", slot);
  const first = await items().set(input, { getStaff: staffSession, store });
  const again = await items().set(input, { getStaff: staffSession, store });
  assert.ok(first.ok && again.ok && again.replayed && again.record.id === first.record.id);
  const { StudentDeactivatedError } = await import("./student-active");
  const closed: StepRecordStore = {
    transact: (fn) => fn({ ...tx, lockJourneyOfStep: async () => { throw new StudentDeactivatedError(); } }),
  };
  assert.deepEqual(await items().undo(itemInput("uat35-appt"), { getStaff: staffSession, store: closed }), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.equal(inserted.length, 1);
});

test("35.4 item actions with the real staff guard: an admin passes; the same session turned student or deactivated is refused", async () => {
  list = itemList();
  const t = await createTestAuth();
  const { createStaffGuards } = await import("./staff");
  let headers = new Headers();
  const { getStaff } = createStaffGuards(() => t.auth.api.getSession({ headers }));
  const user = await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  headers = await signIn(t.auth, "admin@meetta.test", "correct-horse");
  assert.ok((await items().set(itemInput("uat35-appt", slot), { getStaff, store })).ok);
  const row = t.store.user.find((candidate) => candidate.id === user.id);
  assert.ok(row);
  row.role = "student";
  assert.deepEqual(await items().set(itemInput("uat35-appt", slot), { getStaff, store }), { ok: false, code: "UNAUTHORIZED" });
  row.role = "admin";
  row.deactivatedAt = new Date();
  assert.deepEqual(await items().done(itemInput("uat35-appt", { doneOn: "2026-12-01" }), { getStaff, store }), { ok: false, code: "UNAUTHORIZED" });
  assert.equal(inserted.length, 1);
});

test("35.4 latestRecordSql without a kind reads every kind on the step", () => {
  const q = latestRecordSql("j-1", "uat35-appt", null);
  assert.ok(!q.sql.includes("r.kind ="));
  assert.ok(latestRecordSql("j-1", "visa-result", "visa_result").sql.includes("r.kind ="));
});

test("35.5: a required item in a staff stage after Visa holds the student there (both columns); off Issued goes back to Visa by the order", async () => {
  visaOpen();
  list.tasks.push(task("lang", { stage: "stage-lang", status: "current" }));
  Object.assign(list, { order: ["consultation", "documents", "application", "visa", "stage-lang", "arrival", "study"] });
  assert.equal((await result("issued", { issuedOn: "2027-02-20" })).ok, true);
  assert.deepEqual(applied.at(-1)?.currentStage, { stage: "visa", stageKey: "stage-lang" });
  assert.equal((await result("refused", {})).ok, true);
  assert.deepEqual(applied.at(-1)?.currentStage, { stage: "visa", stageKey: null });
});

test("35.5 nextStage: never back by the order; a current staff key the order lacks counts at its host; null when unchanged", () => {
  const order = ["consultation", "documents", "stage-lang", "application", "visa", "arrival", "study"];
  const open = (stage: string): Checklist => ({ tasks: [task("t", { stage, status: "current" })], steps: [] });
  // Already later: unchanged.
  assert.equal(mod.nextStage({ currentStage: "application", currentStageKey: null }, open("stage-lang"), order, "c"), null);
  assert.equal(mod.nextStage({ currentStage: "documents", currentStageKey: "stage-lang" }, open("documents"), order, "c"), null);
  // Forward into a staff stage: both columns.
  assert.deepEqual(mod.nextStage({ currentStage: "documents", currentStageKey: null }, open("stage-lang"), order, "c"), { stage: "documents", stageKey: "stage-lang" });
  // A staff key the order lacks becomes its host.
  assert.deepEqual(mod.nextStage({ currentStage: "documents", currentStageKey: "stage-gone" }, open("consultation"), order, "c"), { stage: "documents", stageKey: null });
  // The floor replaces the journey's stage as the never-back mark.
  assert.deepEqual(mod.nextStage({ currentStage: "visa", currentStageKey: null }, open("documents"), order, "c", "application"), { stage: "application", stageKey: null });
});

test("35.5 (security N2): a task stage outside the order leaves the stage unchanged and logs the key only", (t) => {
  const warned: unknown[][] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => void warned.push(args));
  const order = ["consultation", "documents", "application", "visa", "arrival", "study"];
  const after: Checklist = { tasks: [task("t", { stage: "stage-lost", status: "current" }), task("u", { stage: "visa", status: "current" })], steps: [] };
  const journey = { currentStage: "documents" as const, currentStageKey: "stage-gone" };
  assert.equal(mod.nextStage(journey, after, order, "c-7"), null);
  assert.deepEqual(warned, [["checklist.stage_unknown", { checklistId: "c-7", stage: "stage-lost" }]]);
});

test("36.4: staffConfirm lifts the shared-kind gate for step_confirmed and tb_hospital only, never a TOPIK kind", async () => {
  list = longTermList();
  const r = await recordInTx(
    tx,
    { stepId: sid("topik:score"), kind: "topik_score", outcome: "target_level_reached", details: { level: 3 }, requestId: uuid(990), expectedLatestId: null },
    STAFF,
    { staffConfirm: true },
  );
  assert.deepEqual(r, { ok: false, code: "INVALID" });
});
