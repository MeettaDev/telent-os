import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { Checklist, ChecklistStep, ChecklistTask } from "./checklist-status";
import type { DecideWrite, ReviewNotification } from "./evidence-review-tx";
import type { PriorUpload, UploadPaper, UploadTarget, UploadTx } from "./long-term-uploads";
import type { StudentPush } from "./student-push";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";

let mod: typeof import("./long-term-uploads");
let deactivated: typeof import("./student-deactivated");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./long-term-uploads");
  deactivated = await import("./student-deactivated");
});

// 28.3 staff uploads on an in-memory transaction (rolls back on a throw); the completion (settleStep) and
// the status rules are the real ones. The SQL (files, replaced rule, triggers) is long-term-uploads.db.test.ts.

const STAFF = 7;
const STUDENT = 1868;
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const F1 = u(1);
const F2 = u(2);
const F3 = u(3);
const CERT = u(11);
const STATEMENT = u(12);
const PARENT = u(13);
const WAITING = u(21);
const REQ = u(99);

const task = (key: string): ChecklistTask => ({
  id: key, key, stage: "documents", required: true, completion: "children", prerequisites: [], status: "current",
});
const step = (key: string, taskId: string, status: ChecklistStep["status"], over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id: key, key, taskId, parentId: null, required: true, completion: "manual", prerequisites: [], status, ...over,
});
const fresh = (): Checklist => ({
  tasks: [task("topik"), task("bank-balance"), { ...task("university-application"), stage: "application", status: "locked",
    prerequisites: [{ key: "topik", state: "completed" }, { key: "bank-balance", state: "completed" }] },
    task("passport-copy"), task("visa-application")],
  steps: [
    step("topik:score", "topik", "completed"),
    step("topik:upload", "topik", "current", { completion: "review" }),
    step("bank-balance:hold", "bank-balance", "completed"),
    step("bank-balance:certificate", "bank-balance", "current"),
    step("bank-balance:upload", "bank-balance", "current", { completion: "review" }),
    step("ua:pick", "university-application", "locked"),
    // 36.1 review-page uploads (PASSPORT_STEP, TB_STEP).
    step(u(50), "passport-copy", "current", { completion: "review" }),
    step(u(51), "visa-application", "current", { completion: "review" }),
  ],
  skipped: [],
});

const paper = (id: string, code: string, required = true): UploadPaper => ({
  id, code, title: { en: code, mm: code }, required,
});

let list: Checklist;
let target: UploadTarget | null;
let journey: boolean;
let studentOff: boolean;
let prior: PriorUpload | null;
let owned: Set<string>;
let events: string[];
let writes: DecideWrite[];
let notes: ReviewNotification[];
let pushes: StudentPush[];
let lines: { studentId: number; kind: string; reviewId: string }[];
let staff: { userId: number } | null;
let hospital: boolean;
let reviewTargets: Map<string, UploadTarget>;
let resolved: string[];
let logs: string[];

const topik = (over: Partial<UploadTarget> = {}): UploadTarget => ({
  stepId: "topik:upload", stepKey: "topik:upload", taskId: "topik", journeyId: "j-1", status: "current", minimumFiles: 1,
  formats: ["image", "pdf"], mimeTypes: ["image/jpeg", "application/pdf"], maxFileBytes: 1000,
  paperScope: false, waiting: null, papers: [], stepPaperIds: [], decisions: [], undecided: new Map(), ...over,
});
const bank = (over: Partial<UploadTarget> = {}): UploadTarget =>
  topik({
    stepId: "bank-balance:upload", stepKey: "bank-balance:upload", taskId: "bank-balance", paperScope: true,
    papers: [paper(CERT, "bank-certificate"), paper(STATEMENT, "bank-statement")], stepPaperIds: [CERT, STATEMENT, PARENT], ...over,
  });

beforeEach(() => {
  list = fresh();
  target = topik();
  journey = true;
  studentOff = false;
  prior = null;
  owned = new Set([F1, F2, F3]);
  events = [];
  writes = [];
  notes = [];
  pushes = [];
  lines = [];
  staff = { userId: STAFF };
  hospital = false;
  reviewTargets = new Map();
  resolved = [];
  logs = [];
});

const unused = () => {
  throw new Error("not used by uploads");
};
let reviewSeq = 0;
const tx: UploadTx = {
  async lockJourney(studentId) {
    if (!journey || studentId !== STUDENT) return null;
    if (studentOff) throw new deactivated.StudentDeactivatedError();
    return { journeyId: "j-1", activeChecklistId: "c-1", currentStage: "documents", currentStageKey: null };
  },
  attempt: unused,
  reviewAt: unused,
  paperStep: unused,
  paperReviews: unused,
  async checklist() {
    return structuredClone(list);
  },
  async outcomes() {
    return () => null;
  },
  async hasRecord(journeyId, stepKey, kind) {
    events.push(`hasRecord:${journeyId}:${stepKey}:${kind}`);
    return hospital;
  },
  attemptCount: unused,
  visaFacts: unused,
  today: () => "2027-05-01",
  filesIssuedOn: unused,
  async write(w) {
    writes.push(w);
    events.push(`review:${w.review.paperId ?? "attempt"}`);
    return `rev-${++reviewSeq}`;
  },
  async chatFacts(_attemptId, paperId) {
    return { studentId: STUDENT, version: 2, title: { en: paperId ?? "TOPIK certificate", mm: "" } };
  },
  async notify(n) {
    notes.push(n);
    events.push("notify");
    return "note-1";
  },
  async notificationId(_a, key) {
    return key === "review-rev-old" ? "note-old" : null;
  },
  async uploadTarget() {
    return target && structuredClone(target);
  },
  async reviewUploadTarget(checklistId, documentId) {
    resolved.push(`${checklistId}:${documentId}`);
    const t = reviewTargets.get(documentId);
    return t ? structuredClone(t) : null;
  },
  async attemptByRequest() {
    return prior;
  },
  async reviewsOf() {
    return [{ id: "rev-old", paperId: null, status: "approved" }];
  },
  async lockFiles(_at, ids) {
    return ids.filter((id) => owned.has(id)).map((id) => ({ id, mimeType: "application/pdf", sizeBytes: 500 }));
  },
  async setRequirement(_s, paperId, requirement) {
    events.push(`requirement:${paperId}:${requirement}`);
  },
  async replace(attemptId, paperIds, _staffId, byAttemptId) {
    events.push(`replace:${attemptId}:${paperIds.map((p) => p ?? "attempt").join(",")}:by:${byAttemptId}`);
  },
  async insertAttempt(a) {
    events.push(`attempt:${a.files.map((f) => f.fileId).join(",")}`);
    return "staff-attempt";
  },
};

const deps = () => ({
  getStaff: async () => staff,
  store: {
    async transact<T>(fn: (t: UploadTx) => Promise<T>) {
      const saved = { events: [...events], writes: [...writes], notes: [...notes] };
      try {
        return await fn(tx);
      } catch (error) {
        events = saved.events;
        writes = saved.writes;
        notes = saved.notes;
        throw error;
      }
    },
  },
  postEvent: async (studentId: number, event: ChatEvent) => {
    lines.push({ studentId, kind: event.kind, reviewId: "reviewId" in event ? event.reviewId : "" });
  },
  push: (p: StudentPush) => void pushes.push(p),
  log: (line: string) => void logs.push(line),
});

const topikInput = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, taskKey: "topik", files: [{ fileId: F1, paperId: null }], requestId: REQ, ...over,
});
const bankInput = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, taskKey: "bank-balance",
  files: [{ fileId: F1, paperId: CERT }, { fileId: F2, paperId: STATEMENT }],
  issuedOn: "2027-04-20", requestId: REQ, ...over,
});
const wrote = () => events.filter((e) => !e.startsWith("requirement") && !e.startsWith("hasRecord")).length > 0;

test("UNAUTHORIZED without staff; INVALID input; nothing read", async () => {
  staff = null;
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "UNAUTHORIZED" });
  staff = { userId: STAFF };
  for (const bad of [
    topikInput({ files: [] }),
    topikInput({ taskKey: "passport" }),
    topikInput({ files: [{ fileId: F1, paperId: null }, { fileId: F1, paperId: null }] }),
    topikInput({ requestId: "x" }),
    topikInput({ extra: 1 }),
    topikInput({ issuedOn: "2027-13-01" }),
  ])
    assert.deepEqual(await mod.uploadForStudent(bad, deps()), { ok: false, error: "INVALID" });
  assert.equal(wrote(), false);
});

test("NOT_FOUND without an active journey or the step; READ_ONLY for a deactivated student", async () => {
  journey = false;
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "NOT_FOUND" });
  journey = true;
  target = null;
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "NOT_FOUND" });
  target = topik();
  studentOff = true;
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "READ_ONLY" });
  assert.equal(wrote(), false);
});

test("STEP_NOT_OPEN on locked or completed; changes_requested is open", async () => {
  for (const status of ["locked", "completed"]) {
    target = topik({ status });
    assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "STEP_NOT_OPEN" }, status);
  }
  target = topik({ status: "changes_requested" });
  assert.equal((await mod.uploadForStudent(topikInput(), deps())).ok, true);
});

test("FILE_NOT_OWNED for any file lockFiles does not return (a draft, another step's, attached); nothing written", async () => {
  owned = new Set([F1]);
  assert.deepEqual(
    await mod.uploadForStudent(topikInput({ files: [{ fileId: F1, paperId: null }, { fileId: F2, paperId: null }] }), deps()),
    { ok: false, error: "FILE_NOT_OWNED" },
  );
  assert.equal(wrote(), false);
});

test("TOPIK: one attempt, one approval, step and task complete, one paper_approved line, one review_approved row pushed", async () => {
  const r = await mod.uploadForStudent(topikInput(), deps());
  assert.deepEqual(r, { ok: true, attemptId: "staff-attempt" });
  assert.deepEqual(events, [`attempt:${F1}`, "review:attempt", "notify"]);
  const [w] = writes;
  assert.deepEqual(
    [w.review.status, w.review.checks, w.review.notifyStudent, w.review.reviewerId, w.attemptStatus, w.stepStatus, w.issuedOn],
    ["approved", {}, true, STAFF, "approved", "completed", null],
  );
  assert.deepEqual(w.tasks, [{ id: "topik", status: "completed" }]);
  assert.deepEqual(lines, [{ studentId: STUDENT, kind: "paper_approved", reviewId: "rev-" + reviewSeq }]);
  assert.deepEqual(notes.map((n) => [n.eventCode, n.notified, n.dedupeKey]), [["review_approved", true, `review-rev-${reviewSeq}`]]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: "note-1", actorId: STAFF }]);
});

test("TOPIK: a paperId on an attempt-scope step is INVALID; issuedOn without the bank certificate is INVALID", async () => {
  assert.deepEqual(await mod.uploadForStudent(topikInput({ files: [{ fileId: F1, paperId: CERT }] }), deps()), { ok: false, error: "INVALID" });
  assert.deepEqual(await mod.uploadForStudent(topikInput({ issuedOn: "2027-04-20" }), deps()), { ok: false, error: "INVALID" });
});

test("Bank: per-paper approvals, issued_on on the certificate review only, the last closes and completes Upload and Certificate", async () => {
  target = bank();
  assert.equal((await mod.uploadForStudent(bankInput(), deps())).ok, true);
  assert.deepEqual(writes.map((w) => [w.review.paperId, w.review.sequence, w.attemptStatus, w.stepStatus]), [
    [CERT, 1, null, null],
    [STATEMENT, 2, "approved", "completed"],
  ]);
  assert.deepEqual(writes.map((w) => w.issuedOn), [{ paperId: CERT, date: "2027-04-20" }, null]);
  assert.ok(writes[1].steps.some((s) => s.id === "bank-balance:certificate" && s.status === "completed"));
  assert.deepEqual(lines.map((l) => l.kind), ["paper_approved", "paper_approved"]);
  assert.equal(notes.length, 1, "one review_approved per attempt");
});

test("Bank: only the papers not yet approved; a required one missing → PAPER_MISSING; an approved one → STALE; not the step's → INVALID", async () => {
  target = bank({ papers: [paper(STATEMENT, "bank-statement"), paper(PARENT, "parent-support")] });
  assert.deepEqual(
    await mod.uploadForStudent(bankInput({ files: [{ fileId: F2, paperId: STATEMENT }], issuedOn: null }), deps()),
    { ok: false, error: "PAPER_MISSING" },
  );
  assert.deepEqual(
    await mod.uploadForStudent(bankInput({ files: [{ fileId: F1, paperId: CERT }, { fileId: F2, paperId: STATEMENT }, { fileId: F3, paperId: PARENT }] }), deps()),
    { ok: false, error: "STALE" },
    "the certificate was approved after the dialog opened",
  );
  assert.deepEqual(
    await mod.uploadForStudent(bankInput({ files: [{ fileId: F2, paperId: STATEMENT }, { fileId: F3, paperId: u(14) }] }), deps()),
    { ok: false, error: "INVALID" },
    "not a paper of the step",
  );
  assert.deepEqual(
    await mod.uploadForStudent(bankInput({ files: [{ fileId: F2, paperId: STATEMENT }, { fileId: F3, paperId: null }] }), deps()),
    { ok: false, error: "INVALID" },
  );
  assert.equal(wrote(), false);
  // No certificate among the papers: no date needed, none written.
  assert.equal(
    (await mod.uploadForStudent(bankInput({ files: [{ fileId: F2, paperId: STATEMENT }, { fileId: F3, paperId: PARENT }], issuedOn: null }), deps())).ok,
    true,
  );
  assert.ok(writes.every((w) => w.issuedOn === null));
});

test("Bank: ISSUE_DATE_REQUIRED without a date; ISSUE_DATE_INVALID after today or over a year back", async () => {
  target = bank();
  assert.deepEqual(await mod.uploadForStudent(bankInput({ issuedOn: null }), deps()), { ok: false, error: "ISSUE_DATE_REQUIRED" });
  for (const issuedOn of ["2027-05-02", "2026-04-30"])
    assert.deepEqual(await mod.uploadForStudent(bankInput({ issuedOn }), deps()), { ok: false, error: "ISSUE_DATE_INVALID" }, issuedOn);
  assert.equal(wrote(), false);
});

test("Bank: the owner-rule decision is persisted as the mobile send does", async () => {
  target = bank({
    papers: [paper(CERT, "bank-certificate"), paper(STATEMENT, "bank-statement"), paper(PARENT, "parent-support")],
    decisions: [{ paperId: PARENT, requirement: "required", reason: "bank_report:r1:father" }],
  });
  assert.equal((await mod.uploadForStudent(bankInput({ files: [...bankInput().files, { fileId: F3, paperId: PARENT }] }), deps())).ok, true);
  assert.ok(events.includes(`requirement:${PARENT}:required`));
});

test("send waiting: STUDENT_SEND_WAITING with its id and nothing written; the confirm replaces it first; a mismatch or nothing waiting → STALE", async () => {
  target = bank({ status: "submitted", waiting: { attemptId: WAITING, submittedAt: "2027-04-30T00:00:00.000Z" }, undecided: new Map([[WAITING, [STATEMENT]]]) });
  assert.deepEqual(await mod.uploadForStudent(bankInput(), deps()), { ok: false, error: "STUDENT_SEND_WAITING", waitingAttemptId: WAITING });
  assert.equal(wrote(), false);
  assert.deepEqual(await mod.uploadForStudent(bankInput({ replaceAttemptId: u(22) }), deps()), { ok: false, error: "STALE" });
  assert.equal((await mod.uploadForStudent(bankInput({ replaceAttemptId: WAITING }), deps())).ok, true);
  // 28.4: the staff attempt first, then the replacement pointing at it (replaced_by_submission_id).
  assert.deepEqual(events.slice(0, 2), [`attempt:${F1},${F2}`, `replace:${WAITING}:${STATEMENT}:by:staff-attempt`], "only its undecided papers, after the staff attempt");
  assert.equal(notes.length, 1, "no row for the replacement, one review_approved");
  assert.ok(lines.every((l) => l.kind === "paper_approved"), "no chat line for the replacement");

  target = topik({ status: "submitted", waiting: null });
  assert.deepEqual(await mod.uploadForStudent(topikInput({ replaceAttemptId: WAITING }), deps()), { ok: false, error: "STALE" });
  target = topik();
  assert.deepEqual(await mod.uploadForStudent(topikInput({ replaceAttemptId: WAITING }), deps()), { ok: false, error: "STALE" });
});

test("send waiting, attempt scope: one replacement review (no paper)", async () => {
  target = topik({ status: "submitted", waiting: { attemptId: WAITING, submittedAt: "2027-04-30T00:00:00.000Z" } });
  assert.equal((await mod.uploadForStudent(topikInput({ replaceAttemptId: WAITING }), deps())).ok, true);
  assert.deepEqual(events.slice(0, 2), [`attempt:${F1}`, `replace:${WAITING}:attempt:by:staff-attempt`]);
});

test("replay: same staff and files → ok with the stored row pushed again, nothing written; else REQUEST_REUSED", async () => {
  target = topik({ status: "completed" });
  prior = { id: "old-attempt", submittedBy: STAFF, fileKeys: [`${F1}::`], current: true };
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: true, attemptId: "old-attempt" });
  assert.equal(writes.length + notes.length, 0);
  assert.deepEqual(lines.map((l) => l.reviewId), ["rev-old"]);
  assert.deepEqual(pushes, [{ studentId: STUDENT, notificationId: "note-old", actorId: STAFF }]);
  prior = { ...prior, submittedBy: 8 };
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "REQUEST_REUSED" });
  prior = { ...prior, submittedBy: STAFF, fileKeys: [`${F2}::`] };
  assert.deepEqual(await mod.uploadForStudent(topikInput(), deps()), { ok: false, error: "REQUEST_REUSED" });
});

test("B1: a paper approved between open and save (on the waiting send) → STALE, nothing written", async () => {
  // The dialog opened with both papers to upload; meanwhile another staff approved the statement.
  target = bank({
    status: "submitted", waiting: { attemptId: WAITING, submittedAt: "2027-04-30T00:00:00.000Z" },
    papers: [paper(CERT, "bank-certificate")], undecided: new Map([[WAITING, [CERT]]]),
  });
  assert.deepEqual(await mod.uploadForStudent(bankInput({ replaceAttemptId: WAITING }), deps()), { ok: false, error: "STALE" });
  assert.equal(wrote(), false);
});

test("a waiting paper attempt with no undecided paper left → STALE, no replacement written", async () => {
  target = bank({ status: "submitted", waiting: { attemptId: WAITING, submittedAt: "2027-04-30T00:00:00.000Z" }, undecided: new Map([[WAITING, []]]) });
  assert.deepEqual(await mod.uploadForStudent(bankInput({ replaceAttemptId: WAITING }), deps()), { ok: false, error: "STALE" });
  assert.equal(wrote(), false);
});

test("a unique violation on the request key → REQUEST_REUSED; a lock timeout or a deadlock → STALE", async () => {
  const thrower = (code: string) => ({
    ...deps(),
    store: { transact: async () => Promise.reject(Object.assign(new Error("db"), { code })) },
  });
  assert.deepEqual(await mod.uploadForStudent(topikInput(), thrower("23505")), { ok: false, error: "REQUEST_REUSED" });
  assert.deepEqual(await mod.uploadForStudent(topikInput(), thrower("55P03")), { ok: false, error: "STALE" });
  assert.deepEqual(await mod.uploadForStudent(topikInput(), thrower("40P01")), { ok: false, error: "STALE" });
});

test("uploadPapers: approved papers left out; parent-support by the latest report owner; not_required left out", () => {
  const rows = [
    { id: CERT, code: "bank-certificate", requirement: "required", config: { title: { en: "Certificate", mm: "" } } },
    { id: STATEMENT, code: "bank-statement", requirement: "required", config: null },
    { id: PARENT, code: "parent-support", requirement: "pending_decision", config: { requiredWhenAccountOwner: ["father", "mother"] } },
  ];
  const approvedCert = [{ id: "a1", attempt: 1, status: "changes_requested" as const, papers: ["bank-certificate", "bank-statement"],
    reviews: [{ paperCode: "bank-certificate", status: "approved" as const }, { paperCode: "bank-statement", status: "changes_requested" as const }] }];
  const father = mod.uploadPapers(rows, approvedCert, { id: "r1", owner: "father" });
  assert.deepEqual(father.map((p) => [p.code, p.required]), [["bank-statement", true], ["parent-support", true]]);
  assert.deepEqual(mod.paperDecisions(rows, { id: "r1", owner: "father" }), [{ paperId: PARENT, requirement: "required", reason: "bank_report:r1:father" }]);
  assert.deepEqual(mod.paperDecisions(rows, { id: "r2", owner: "mine" }), [{ paperId: PARENT, requirement: "not_required", reason: "bank_report:r2:mine" }]);
  assert.deepEqual(mod.paperDecisions(rows, null), []);
  assert.deepEqual(mod.uploadPapers(rows, [], { id: "r2", owner: "mine" }).map((p) => p.code), ["bank-certificate", "bank-statement"]);
  assert.deepEqual(mod.uploadPapers(rows, [], null).map((p) => [p.code, p.required]), [["bank-certificate", true], ["bank-statement", true], ["parent-support", false]]);
  assert.deepEqual(mod.uploadPapers(rows, [], null)[0].title, { en: "Certificate", mm: "Certificate" });
});

// --- 36.1: staff upload from a review page (documentId) -------------------------------------------

const PASSPORT_STEP = u(50);
const TB_STEP = u(51);
const passport = (over: Partial<UploadTarget> = {}) =>
  topik({ stepId: PASSPORT_STEP, stepKey: "passport-copy:upload", taskId: "passport-copy", ...over });
const tb = (over: Partial<UploadTarget> = {}) => topik({ stepId: TB_STEP, stepKey: "tb-test", taskId: "visa-application", ...over });
const docInput = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, documentId: "passport", expectedStepId: PASSPORT_STEP,
  files: [{ fileId: F1, paperId: null }], requestId: REQ, ...over,
});

test("36.1 INVALID: taskKey and documentId both or neither, a long id, no expectedStepId, an issue date, 0 or 6 files", async () => {
  reviewTargets.set("passport", passport());
  const six = [1, 2, 3, 4, 5, 6].map((n) => ({ fileId: u(100 + n), paperId: null }));
  for (const bad of [
    docInput({ taskKey: "topik" }),
    { studentId: STUDENT, files: [{ fileId: F1, paperId: null }], requestId: REQ },
    docInput({ documentId: "x".repeat(111) }),
    docInput({ documentId: "x".repeat(500) }),
    docInput({ expectedStepId: undefined }),
    docInput({ expectedStepId: "passport-copy:upload" }),
    docInput({ issuedOn: "2027-04-20" }),
    docInput({ files: [] }),
    docInput({ files: six }),
    docInput({ documentId: 5 }),
  ])
    assert.deepEqual(await mod.uploadForStudent(bad, deps()), { ok: false, error: "INVALID" }, JSON.stringify(bad).slice(0, 80));
  assert.deepEqual(resolved, [], "nothing read");
  assert.equal(wrote(), false);
});

test("36.1 NOT_FOUND when the resolver has no step for the document (out of scope, duplicate key, refused step)", async () => {
  for (const documentId of ["bank-balance", "embassy-receipt", "legalized-papers", "visa-papers", "item-legalized-papers:stage-notary", "item-passport-copy:upload", "toString", "item-twice"])
    assert.deepEqual(await mod.uploadForStudent(docInput({ documentId }), deps()), { ok: false, error: "NOT_FOUND" }, documentId);
  assert.deepEqual(resolved.at(-1), "c-1:item-twice", "resolved on the locked journey's active checklist");
  assert.equal(wrote(), false);
});

test("36.1 Passport current, no attempt: approved at once, step completes, review_approved pushed, audit line has doc and step", async () => {
  reviewTargets.set("passport", passport());
  const r = await mod.uploadForStudent(docInput(), deps());
  assert.deepEqual(r, { ok: true, attemptId: "staff-attempt" });
  assert.deepEqual(events, [`attempt:${F1}`, "review:attempt", "notify"]);
  assert.deepEqual([writes[0].attemptStatus, writes[0].stepStatus, writes[0].review.status], ["approved", "completed", "approved"]);
  assert.deepEqual(writes[0].tasks, [{ id: "passport-copy", status: "completed" }]);
  assert.equal(notes[0].eventCode, "review_approved");
  assert.equal(pushes.length, 1);
  assert.equal(logs.length, 1);
  assert.match(logs[0], new RegExp(`doc=passport step=${PASSPORT_STEP}`));
});

test("36.1 the 28.3 detail-page input logs doc=<taskKey>", async () => {
  assert.equal((await mod.uploadForStudent(topikInput(), deps())).ok, true);
  assert.match(logs[0], /doc=topik step=topik:upload/);
});

test("36.1 STALE when the resolved step is not the dialog's (plan re-confirmed while open); nothing written", async () => {
  reviewTargets.set("passport", passport({ stepId: u(77) }));
  assert.deepEqual(await mod.uploadForStudent(docInput(), deps()), { ok: false, error: "STALE" });
  assert.equal(wrote(), false);
});

test("36.1 fewer files than the step's minimumFiles → INVALID; up to 5 is fine", async () => {
  reviewTargets.set("passport", passport({ minimumFiles: 2 }));
  assert.deepEqual(await mod.uploadForStudent(docInput(), deps()), { ok: false, error: "INVALID" });
  assert.equal(wrote(), false);
  const five = [1, 2, 3, 4, 5].map((n) => ({ fileId: u(100 + n), paperId: null }));
  owned = new Set(five.map((f) => f.fileId));
  assert.equal((await mod.uploadForStudent(docInput({ files: five }), deps())).ok, true);
});

test("36.1 the step's own formats and size: another type or a bigger file → INVALID", async () => {
  reviewTargets.set("passport", passport({ mimeTypes: ["image/jpeg"] }));
  assert.deepEqual(await mod.uploadForStudent(docInput(), deps()), { ok: false, error: "INVALID" });
  reviewTargets.set("passport", passport({ maxFileBytes: 100 }));
  assert.deepEqual(await mod.uploadForStudent(docInput(), deps()), { ok: false, error: "INVALID" });
  assert.equal(wrote(), false);
});

test("36.1 TB: HOSPITAL_REQUIRED without a tb_hospital record (checked under the lock), approved with one", async () => {
  reviewTargets.set("tb-test", tb());
  const input = docInput({ documentId: "tb-test", expectedStepId: TB_STEP });
  assert.deepEqual(await mod.uploadForStudent(input, deps()), { ok: false, error: "HOSPITAL_REQUIRED" });
  assert.deepEqual(events, ["hasRecord:j-1:tb-test:tb_hospital"]);
  assert.equal(wrote(), false);
  hospital = true;
  assert.equal((await mod.uploadForStudent(input, deps())).ok, true);
  // A locked TB step is STEP_NOT_OPEN first.
  reviewTargets.set("tb-test", tb({ status: "locked" }));
  hospital = false;
  assert.deepEqual(await mod.uploadForStudent(input, deps()), { ok: false, error: "STEP_NOT_OPEN" });
});

test("36.1 Passport over a waiting student send: STUDENT_SEND_WAITING, then Upload anyway replaces it", async () => {
  reviewTargets.set("passport", passport({ status: "submitted", waiting: { attemptId: WAITING, submittedAt: "2027-04-30T00:00:00.000Z" } }));
  assert.deepEqual(await mod.uploadForStudent(docInput(), deps()), { ok: false, error: "STUDENT_SEND_WAITING", waitingAttemptId: WAITING });
  assert.equal(wrote(), false);
  assert.equal((await mod.uploadForStudent(docInput({ replaceAttemptId: WAITING }), deps())).ok, true);
  assert.deepEqual(events.slice(0, 2), [`attempt:${F1}`, `replace:${WAITING}:attempt:by:staff-attempt`]);
});

test("36.1 replay by requestId: the same attempt back, nothing written twice", async () => {
  reviewTargets.set("passport", passport({ status: "completed" }));
  prior = { id: "old-attempt", submittedBy: STAFF, fileKeys: [`${F1}::`], current: true };
  assert.deepEqual(await mod.uploadForStudent(docInput(), deps()), { ok: true, attemptId: "old-attempt" });
  assert.equal(writes.length + notes.length, 0);
});

test("36.1 changes_requested is open; locked and completed are STEP_NOT_OPEN", async () => {
  for (const [status, ok] of [["changes_requested", true], ["locked", false], ["completed", false]] as const) {
    reviewTargets.set("passport", passport({ status }));
    const r = await mod.uploadForStudent(docInput(), deps());
    assert.equal(r.ok, ok, status);
    if (!ok) assert.deepEqual(r, { ok: false, error: "STEP_NOT_OPEN" });
  }
});
