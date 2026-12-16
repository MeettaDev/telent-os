import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { Checklist, ChecklistStep, ChecklistTask, WorkflowStatus } from "./checklist-status";
import type { ApplicationStore, ApplicationTx } from "./application-records";
import type { RecordRow } from "./step-records";

let mod: typeof import("./application-records");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./application-records");
});

// 10.2 University application record actions on an in-memory transaction (the 09.0 core runs for
// real): permission, wrong student, STALE, RECORD_LOCKED per guard, RECEIPT_MISSING, FILE_REQUIRED,
// replay, result + invoice in one transaction, relock, certificate opens Visa, PLAN_PENDING.

const STAFF = 7;
const STUDENT = 42;
const NOW = new Date("2027-02-27T03:00:00.000Z");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const needs = (key: string, outcome?: string) => [{ key, state: "completed", ...(outcome ? { outcome } : {}) }];

const KEYS = [
  "application-submit", "school-interview", "application-result", "acceptance-tuition", "tuition-receipt",
  "tuition-invoice", "visa-number", "tb-test",
];
const id = (key: string) => uuid(KEYS.indexOf(key) + 1);
const keyOf = (stepId: string) => KEYS.find((k) => id(k) === stepId) ?? stepId;

const task = (key: string, over: Partial<ChecklistTask> = {}): ChecklistTask => ({
  id: key, key, stage: "application", required: true, completion: "children", prerequisites: [], status: "current", ...over,
});
const step = (key: string, taskId: string, over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id: id(key), key, taskId, parentId: null, required: true, completion: "manual", prerequisites: [], status: "locked", ...over,
});

function journeyList(): Checklist {
  return {
    tasks: [
      task("university-application"),
      task("visa-application", { stage: "visa", status: "locked", prerequisites: needs("acceptance-tuition", "admission_certificate_received") }),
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
    ],
  };
}

let list: Checklist;
let records: RecordRow[];
let attempts: Record<string, number>;
let goodFiles: string[];
let active: boolean;
let visaStarted: boolean;
let pendingPlan: number | null;
let logs: string[];
let links: { recordId: string; fileId: string }[];
let activeChecklist: string | null;

beforeEach(() => {
  list = journeyList();
  records = [];
  attempts = {};
  goodFiles = [];
  active = true;
  visaStarted = false;
  pendingPlan = null;
  logs = [];
  links = [];
  activeChecklist = "c-1";
});

const set = (key: string, status: WorkflowStatus) => {
  const row = [...list.tasks, ...list.steps].find((r) => r.id === key || r.key === key);
  if (!row) throw new Error(key);
  row.status = status;
};
const statusOf = (key: string) => [...list.tasks, ...list.steps].find((r) => r.key === key)?.status;
const latestId = (key: string, kind: string) =>
  records.filter((r) => keyOf(r.stepId) === key && r.kind === kind).at(-1)?.id ?? null;
const push = (key: string, kind: string, outcome: string | null = null, details: Record<string, unknown> = {}) =>
  records.push({
    id: uuid(800 + records.length), stepId: id(key), kind, outcome, details, staffNote: null, recordedBy: STAFF,
    recordedAt: new Date(Date.UTC(2027, 0, 1, 0, records.length)).toISOString(), requestId: uuid(900 + records.length),
  });

/** A rejected writer to prove the transaction would roll back: every write is staged until commit. */
function makeStore(): ApplicationStore & { committed: () => number } {
  let commits = 0;
  return {
    committed: () => commits,
    async transact(fn) {
      const snapshot = { list: structuredClone(list), records: [...records] };
      const tx: ApplicationTx = {
        async lockJourneyOfStep(stepId, studentId) {
          if (studentId !== undefined && studentId !== STUDENT) return null;
          return list.steps.some((s) => s.id === stepId)
            ? { journeyId: "j-1", activeChecklistId: activeChecklist, currentStage: "application", currentStageKey: null }
            : null;
        },
        async step(_j, stepId) {
          const s = list.steps.find((x) => x.id === stepId);
          if (!s) return null;
          const t = list.tasks.find((x) => x.id === s.taskId);
          return { id: s.id, key: s.key, kind: "task", taskId: s.taskId, taskKey: t?.key ?? "", status: s.status, active };
        },
        async recordByRequest(stepId, requestId) {
          const row = records.find((r) => r.stepId === stepId && r.requestId === requestId);
          return row ? { ...row, fileIds: links.filter((l) => l.recordId === row.id).map((l) => l.fileId) } : null;
        },
        async latestRecord(_j, stepKey, kind) {
          return records.filter((r) => keyOf(r.stepId) === stepKey && r.kind === kind).at(-1) ?? null;
        },
        async checklist(checklistId) {
          // The real read fails on a missing id ('' is no uuid).
          if (!checklistId) throw new Error("no checklist");
          return structuredClone(list);
        },
        async attemptCount(_c, key) {
          return attempts[key] ?? 0;
        },
        async taskActivity() {
          return false;
        },
        async staffFileCount(_s, fileIds) {
          return fileIds.filter((f) => goodFiles.includes(f)).length;
        },
        async topikTarget() {
          return null;
        },
        async visaPapersStatus() {
          return null;
        },
        async visaPaperCodes() {
          return [];
        },
        async insert(r) {
          const row: RecordRow = {
            id: uuid(100 + records.length), stepId: r.stepId, kind: r.kind, outcome: r.outcome, details: r.details,
            staffNote: r.staffNote, recordedBy: r.recordedBy,
            recordedAt: new Date(Date.UTC(2027, 1, 1, 0, records.length)).toISOString(), requestId: r.requestId,
          };
          records.push(row);
          for (const fileId of r.fileIds) links.push({ recordId: row.id, fileId });
          return row;
        },
        async apply(change) {
          for (const r of [...change.tasks, ...change.steps]) set(r.id, r.status);
        },
        async visaStarted() {
          return visaStarted;
        },
        async pendingPlanVersion() {
          return pendingPlan;
        },
      };
      try {
        const out = await fn(tx);
        commits++;
        return out;
      } catch (error) {
        list = snapshot.list;
        records = snapshot.records;
        throw error;
      }
    },
  };
}

let store: ReturnType<typeof makeStore>;
beforeEach(() => {
  store = makeStore();
});
const deps = (getStaff: () => Promise<{ userId: number } | null> = async () => ({ userId: STAFF })) => ({
  getStaff, store, now: () => NOW, log: (line: string) => void logs.push(line),
});

let request = 1;
const common = (key: string, over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, stepId: id(key), requestId: uuid(request++), expectedLatestId: null, ...over,
});
const sent = (over: Record<string, unknown> = {}) =>
  mod.recordApplicationSent({ ...common("application-submit"), sentOn: "2027-01-10", applicationNumber: "HY-1", ...over }, deps());
const interview = (over: Record<string, unknown> = {}) =>
  mod.recordSchoolInterview({ ...common("school-interview"), interviewOn: "2027-01-20", ...over }, deps());
const INVOICE = { amountMinor: 4_500_000, currency: "KRW", payBy: "2027-02-19" };
const result = (outcome: "accepted" | "rejected", over: Record<string, unknown> = {}) =>
  mod.recordApplicationResult(
    {
      ...common("application-result"),
      outcome,
      decidedOn: "2027-02-05",
      ...(outcome === "accepted" ? { invoice: INVOICE } : {}),
      expectedLatestId: latestId("application-result", "application_result"),
      ...over,
    },
    deps(),
  );
const certificate = (over: Record<string, unknown> = {}) =>
  mod.recordAdmissionCertificate(
    { ...common("acceptance-tuition"), receivedOn: "2027-02-26", fileId: uuid(70), ...over },
    deps(),
  );

/** Open up to the result step. */
function toResult() {
  set("application-submit", "completed");
  set("school-interview", "completed");
  set("application-result", "current");
  push("application-submit", "application_sent", null, { sentOn: "2027-01-10" });
  push("school-interview", "school_interview", null, { interviewOn: "2027-01-20" });
}

test("every action: no staff session → UNAUTHORIZED, nothing written", async () => {
  const none = deps(async () => null);
  const calls = [
    mod.recordApplicationSent({ ...common("application-submit"), sentOn: "2027-01-10" }, none),
    mod.recordSchoolInterview({ ...common("school-interview"), interviewOn: "2027-01-20" }, none),
    mod.recordApplicationResult({ ...common("application-result"), outcome: "rejected", decidedOn: "2027-02-05" }, none),
    mod.changeTuitionInvoice({ ...common("acceptance-tuition"), ...INVOICE }, none),
    mod.recordAdmissionCertificate({ ...common("acceptance-tuition"), receivedOn: "2027-02-26", fileId: uuid(70) }, none),
  ];
  for (const r of await Promise.all(calls)) assert.deepEqual(r, { ok: false, code: "UNAUTHORIZED" });
  assert.equal(records.length, 0);
});

test("wrong student → NOT_FOUND; bad input → INVALID; future date → INVALID", async () => {
  assert.deepEqual(await sent({ studentId: STUDENT + 1 }), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await sent({ extra: 1 }), { ok: false, code: "INVALID" });
  assert.deepEqual(await sent({ sentOn: "2027-02-28" }), { ok: false, code: "INVALID" });
  assert.deepEqual(await sent({ stepId: id("school-interview") }), { ok: false, code: "INVALID" });
  assert.equal(records.length, 0);
});

test("record application sent: completes the step, logs ids only; a retry replays the same row", async () => {
  const input = { ...common("application-submit"), sentOn: "2027-01-10", applicationNumber: " HY-2027-118 ", staffNote: "called" };
  const first = await mod.recordApplicationSent(input, deps());
  assert.ok(first.ok);
  assert.equal(statusOf("application-submit"), "completed");
  assert.equal(statusOf("school-interview"), "current");
  assert.deepEqual(records[0].details, { sentOn: "2027-01-10", applicationNumber: "HY-2027-118" });
  assert.equal(records[0].staffNote, "called");
  assert.deepEqual(logs, [`application.record kind=application_sent student=${STUDENT} step=${id("application-submit")} by=${STAFF}`]);
  const again = await mod.recordApplicationSent(input, deps());
  assert.deepEqual(again, first);
  assert.equal(records.length, 1);
  assert.equal(logs.length, 1);
  // Same id, other values: another request reusing the id.
  assert.deepEqual(await mod.recordApplicationSent({ ...input, sentOn: "2027-01-11" }, deps()), { ok: false, code: "INVALID" });
});

test("a step on an inactive checklist → STALE; an old expectedLatestId → STALE", async () => {
  active = false;
  assert.deepEqual(await sent(), { ok: false, code: "STALE" });
  active = true;
  assert.ok((await sent()).ok);
  assert.deepEqual(await sent(), { ok: false, code: "STALE" });
  assert.ok((await sent({ expectedLatestId: latestId("application-submit", "application_sent") })).ok);
});

test("a locked step → STEP_NOT_OPEN", async () => {
  assert.deepEqual(await interview(), { ok: false, code: "STEP_NOT_OPEN" });
});

test("RECORD_LOCKED: change sent once the interview step has any record (practice done included)", async () => {
  assert.ok((await sent()).ok);
  push("school-interview", "practice_done", null, { bookingId: uuid(60) });
  assert.deepEqual(await sent({ expectedLatestId: latestId("application-submit", "application_sent") }), {
    ok: false, code: "RECORD_LOCKED",
  });
});

test("interview on a future day is scheduled: the record is saved, the step stays current; a past day completes it", async () => {
  set("application-submit", "completed");
  set("school-interview", "current");
  const scheduled = await interview({ interviewOn: "2027-03-05" });
  assert.ok(scheduled.ok);
  assert.equal(statusOf("school-interview"), "current");
  assert.equal(statusOf("application-result"), "locked");
  assert.deepEqual(records[records.length - 1].details, { interviewOn: "2027-03-05" });
  const done = await interview({ interviewOn: "2027-02-27", expectedLatestId: latestId("school-interview", "school_interview") });
  assert.ok(done.ok);
  assert.equal(statusOf("school-interview"), "completed");
  assert.equal(statusOf("application-result"), "current");
  // Once completed, it can't go back to a future date.
  assert.deepEqual(
    await interview({ interviewOn: "2027-03-05", expectedLatestId: latestId("school-interview", "school_interview") }),
    { ok: false, code: "INVALID" },
  );
});

test("RECORD_LOCKED: change interview once a result exists", async () => {
  set("application-submit", "completed");
  set("school-interview", "current");
  assert.ok((await interview()).ok);
  assert.equal(statusOf("application-result"), "current");
  assert.ok((await interview({ expectedLatestId: latestId("school-interview", "school_interview") })).ok);
  assert.ok((await result("rejected")).ok);
  assert.deepEqual(await interview({ expectedLatestId: latestId("school-interview", "school_interview") }), {
    ok: false, code: "RECORD_LOCKED",
  });
});

test("Not accepted leaves the step current; Accepted writes result + invoice in one go and opens tuition", async () => {
  toResult();
  const rejected = await result("rejected");
  assert.ok(rejected.ok);
  assert.equal(statusOf("application-result"), "current");
  assert.equal(statusOf("acceptance-tuition"), "locked");

  goodFiles = [uuid(71)];
  const accepted = await result("accepted", { invoice: { ...INVOICE, fileId: uuid(71) } });
  assert.ok(accepted.ok);
  assert.equal(statusOf("application-result"), "completed");
  for (const k of ["acceptance-tuition", "tuition-receipt", "tuition-invoice"]) assert.equal(statusOf(k), "current", k);
  const invoice = records.find((r) => r.kind === "tuition_invoice");
  assert.deepEqual(invoice?.details, INVOICE);
  assert.equal(invoice?.stepId, id("acceptance-tuition"));
  assert.equal(records.find((r) => r.id === (accepted.ok ? accepted.recordId : ""))?.outcome, "accepted");
});

test("Accepted with a bad invoice file rolls the result back too (FILE_INVALID)", async () => {
  toResult();
  const before = records.length;
  assert.deepEqual(await result("accepted", { invoice: { ...INVOICE, fileId: uuid(72) } }), { ok: false, code: "FILE_INVALID" });
  assert.equal(records.length, before);
  assert.equal(statusOf("application-result"), "current");
  assert.equal(statusOf("acceptance-tuition"), "locked");
});

test("Accepted needs an invoice; Not accepted takes none (INVALID)", async () => {
  toResult();
  assert.deepEqual(await result("accepted", { invoice: undefined }), { ok: false, code: "INVALID" });
  assert.deepEqual(await result("rejected", { invoice: INVOICE }), { ok: false, code: "INVALID" });
  assert.deepEqual(await result("accepted", { invoice: { ...INVOICE, payBy: "2027-02-01" } }), { ok: false, code: "INVALID" });
});

test("retrying Accepted replays the result and writes no second invoice", async () => {
  toResult();
  goodFiles = [uuid(71)];
  const input = {
    ...common("application-result"), outcome: "accepted", decidedOn: "2027-02-05", invoice: { ...INVOICE, fileId: uuid(71) },
    staffNote: " note ",
  };
  const first = await mod.recordApplicationResult(input, deps());
  const again = await mod.recordApplicationResult(input, deps());
  assert.ok(first.ok);
  assert.deepEqual(again, first);
  assert.equal(records.filter((r) => r.kind === "tuition_invoice").length, 1);
});

test("Accepted → Not accepted relocks tuition; Rejected → Accepted after it writes a fresh invoice", async () => {
  toResult();
  assert.ok((await result("accepted")).ok);
  assert.ok((await result("rejected")).ok);
  assert.equal(statusOf("application-result"), "current");
  for (const k of ["acceptance-tuition", "tuition-receipt", "tuition-invoice"]) assert.equal(statusOf(k), "locked", k);
  assert.ok((await result("accepted", { invoice: { ...INVOICE, amountMinor: 5_000_000 } })).ok);
  assert.equal(records.filter((r) => r.kind === "tuition_invoice").length, 2);
  assert.equal(statusOf("acceptance-tuition"), "current");
});

test("RECORD_LOCKED: change result once the receipt has an attempt or a certificate exists (the invoice doesn't count)", async () => {
  toResult();
  assert.ok((await result("accepted")).ok);
  attempts["tuition-receipt"] = 1;
  assert.deepEqual(await result("rejected"), { ok: false, code: "RECORD_LOCKED" });
  attempts = {};
  push("acceptance-tuition", "admission_certificate", "admission_certificate_received", { receivedOn: "2027-02-26" });
  assert.deepEqual(await result("rejected"), { ok: false, code: "RECORD_LOCKED" });
});

test("PLAN_PENDING: Not accepted → Accepted while a replacement plan is sent, unless acknowledged", async () => {
  toResult();
  assert.ok((await result("rejected")).ok);
  pendingPlan = 3;
  assert.deepEqual(await result("accepted"), { ok: false, code: "PLAN_PENDING" });
  assert.equal(statusOf("application-result"), "current");
  assert.ok((await result("accepted", { acknowledgePendingPlan: true })).ok);
});

test("change invoice: a new row while tuition is open; RECORD_LOCKED once completed; pay-by before the decision → INVALID", async () => {
  toResult();
  assert.ok((await result("accepted")).ok);
  const change = (over: Record<string, unknown> = {}) =>
    mod.changeTuitionInvoice(
      { ...common("acceptance-tuition"), ...INVOICE, amountMinor: 4_600_000, expectedLatestId: latestId("acceptance-tuition", "tuition_invoice"), ...over },
      deps(),
    );
  assert.deepEqual(await change({ payBy: "2027-02-01" }), { ok: false, code: "INVALID" });
  assert.ok((await change()).ok);
  assert.equal(records.filter((r) => r.kind === "tuition_invoice").length, 2);
  assert.deepEqual(await change({ expectedLatestId: null }), { ok: false, code: "STALE" });
  set("acceptance-tuition", "completed");
  assert.deepEqual(await change(), { ok: false, code: "RECORD_LOCKED" });
});

test("certificate: RECEIPT_MISSING, FILE_REQUIRED, FILE_INVALID; then completes the task and opens Visa; change locked once Visa started", async () => {
  toResult();
  assert.ok((await result("accepted")).ok);
  goodFiles = [uuid(70)];
  assert.deepEqual(await certificate(), { ok: false, code: "RECEIPT_MISSING" });
  set("tuition-receipt", "completed");
  assert.deepEqual(await certificate({ fileId: undefined }), { ok: false, code: "FILE_REQUIRED" });
  assert.deepEqual(await certificate({ fileId: uuid(73) }), { ok: false, code: "FILE_INVALID" });
  assert.ok((await certificate()).ok);
  assert.equal(statusOf("acceptance-tuition"), "completed");
  assert.equal(statusOf("university-application"), "completed");
  assert.equal(statusOf("visa-application"), "current");
  assert.equal(statusOf("visa-number"), "current");

  const change = () => certificate({ expectedLatestId: latestId("acceptance-tuition", "admission_certificate") });
  assert.ok((await change()).ok);
  assert.equal(statusOf("acceptance-tuition"), "completed");
  visaStarted = true;
  assert.deepEqual(await change(), { ok: false, code: "RECORD_LOCKED" });
});

test("keep file: Change invoice and Accepted → Accepted relink a file already on an earlier invoice row", async () => {
  toResult();
  goodFiles = [uuid(71)];
  const first = await result("accepted", { invoice: { ...INVOICE, fileId: uuid(71) } });
  assert.ok(first.ok);
  const change = await mod.changeTuitionInvoice(
    {
      ...common("acceptance-tuition"), ...INVOICE, amountMinor: 4_600_000, fileId: uuid(71),
      expectedLatestId: latestId("acceptance-tuition", "tuition_invoice"),
    },
    deps(),
  );
  assert.ok(change.ok);
  const again = await result("accepted", { decidedOn: "2027-02-06", invoice: { ...INVOICE, fileId: uuid(71) } });
  assert.ok(again.ok);
  const invoices = records.filter((r) => r.kind === "tuition_invoice").map((r) => r.id);
  assert.equal(invoices.length, 3);
  assert.deepEqual(links.map((l) => l.recordId), invoices);
  assert.ok(links.every((l) => l.fileId === uuid(71)));
});

test("N3: Change result Accepted → Accepted with an old expectedInvoiceId → STALE; the newer invoice stays latest", async () => {
  toResult();
  assert.ok((await result("accepted")).ok);
  const first = latestId("acceptance-tuition", "tuition_invoice");
  const changed = await mod.changeTuitionInvoice(
    { ...common("acceptance-tuition"), ...INVOICE, amountMinor: 4_600_000, expectedLatestId: first },
    deps(),
  );
  assert.ok(changed.ok);
  const count = records.length;
  assert.deepEqual(await result("accepted", { expectedInvoiceId: first }), { ok: false, code: "STALE" });
  assert.equal(records.length, count);
  const current = latestId("acceptance-tuition", "tuition_invoice");
  assert.ok((await result("accepted", { expectedInvoiceId: current })).ok);
  assert.equal(records.filter((r) => r.kind === "tuition_invoice").length, 3);
});

test("N4: a replayed Accepted result doesn't touch the invoice again, even with no active checklist now", async () => {
  toResult();
  const input = { ...common("application-result"), outcome: "accepted", decidedOn: "2027-02-05", invoice: INVOICE };
  const first = await mod.recordApplicationResult(input, deps());
  assert.ok(first.ok);
  activeChecklist = null;
  assert.deepEqual(await mod.recordApplicationResult(input, deps()), first);
  assert.equal(records.filter((r) => r.kind === "tuition_invoice").length, 1);
});

// 16.1: the journey lock throws for a deactivated student; nothing committed, nothing logged.
test("16.1: an application record on a deactivated student → STUDENT_DEACTIVATED", async () => {
  const { StudentDeactivatedError } = await import("./student-active");
  const closed: ApplicationStore = {
    async transact() {
      throw new StudentDeactivatedError();
    },
  };
  const before = logs.length;
  assert.deepEqual(
    await mod.recordApplicationSent({ ...common("application-submit"), sentOn: "2027-01-10" }, { ...deps(), store: closed }),
    { ok: false, code: "STUDENT_DEACTIVATED" },
  );
  assert.equal(logs.length, before);
});
