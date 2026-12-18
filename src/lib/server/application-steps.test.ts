import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ApplicationCase, ApplicationFacts, ApplicationReader } from "./application-steps";

let mod: typeof import("./application-steps");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./application-steps");
});

// 10.2 University application card read: the route's guards and the builder on loaded rows.

const staff = async () => ({ userId: 7 });
const nobody = async () => null;
const reader = (loaded: Awaited<ReturnType<ApplicationReader["load"]>>): ApplicationReader => ({ load: async () => loaded });
const r2 = () => ({
  presignGet: async (key: string) => ({ url: `https://r2.test/${key}`, expiresAt: "2027-02-27T03:05:00.000Z" }),
  exists: async (key: string) => !key.includes("missing"),
});
const silent = () => {};

const checklist = (id: string, programId: string | null, at: string, over: Partial<ApplicationFacts["checklists"][number]> = {}) => ({
  id, programId, assignedAt: at, inRun: false, active: false, school: "Hanyang University", program: "Korean", ...over,
});
const step = (id: string, key: string, checklistId: string, over: Partial<ApplicationFacts["steps"][number]> = {}) => ({
  id, key, parentKey: null, status: "locked" as const, title: { en: `${key} at {{school}}`, mm: "" }, checklistId,
  taskId: `task-${checklistId}`, taskStatus: "current" as const, ...over,
});
const record = (id: string, kind: string, checklistId: string, at: string, over: Partial<ApplicationFacts["records"][number]> = {}) => ({
  id, stepId: `s-${id}`, stepKey: "application-result", checklistId, kind, outcome: null, details: {}, staffNote: "staff only",
  recordedBy: 9, recorderName: "Hsu Wai", recordedAt: at, ...over,
});

function facts(): ApplicationFacts {
  return {
    checklists: [
      checklist("B1", "prog-b", "2026-10-01T00:00:00.000Z", { school: "Yonsei", program: "Business" }),
      checklist("A1", "prog-a", "2026-11-01T00:00:00.000Z", { inRun: true }),
      checklist("A2", "prog-a", "2026-12-01T00:00:00.000Z", { inRun: true, active: true }),
    ],
    steps: [
      step("i", "application-introduction", "A2", { status: "completed" }),
      step("si", "self-introduction", "A2", { parentKey: "application-introduction", status: "completed" }),
      step("sub", "application-submit", "A2", { status: "completed", title: { en: "Send", mm: "ပို့" } }),
      step("b-sub", "application-submit", "B1", { status: "completed" }),
      step("b-res", "application-result", "B1", { status: "current" }),
    ],
    records: [
      record("r3", "application_sent", "A2", "2027-01-11T00:00:00.000Z", { stepKey: "application-submit" }),
      record("r2", "application_sent", "A1", "2027-01-10T00:00:00.000Z", { stepKey: "application-submit" }),
      record("r1", "application_result", "B1", "2026-10-20T00:00:00.000Z", { outcome: "rejected", details: { decidedOn: "2026-10-19" } }),
    ],
    files: [
      { ownerId: "r3", id: "f1", name: "x.pdf", mimeType: "application/pdf", storageKey: "students/1/a/f1.pdf" },
      { ownerId: "att-r", id: "f2", name: "slip.jpg", mimeType: "image/jpeg", storageKey: "students/1/a/missing.jpg" },
    ],
    attempts: [
      { id: "att-si", stepKey: "self-introduction", checklistId: "A2", attempt: 2, status: "approved", submittedAt: "2027-01-05T00:00:00.000Z" },
      { id: "att-old", stepKey: "study-plan", checklistId: "B1", attempt: 1, status: "submitted", submittedAt: "2026-10-05T00:00:00.000Z" },
      { id: "att-r", stepKey: "tuition-receipt", checklistId: "A2", attempt: 1, status: "submitted", submittedAt: "2027-02-12T00:00:00.000Z" },
    ],
    practice: [],
    openPractice: null,
    visaStarted: false,
    pendingPlanVersion: 4,
  };
}

const body = async (r: Response) => ({ status: r.status, cache: r.headers.get("cache-control"), json: await r.json() });

test("401 without staff; 404 for a bad id or a non-student; { task: null } without the task; no-store", async () => {
  const none = await body(await mod.applicationResponse("1", { getStaff: nobody, reader: reader({ student: true, facts: facts() }) }));
  assert.equal(none.status, 401);
  assert.equal((await mod.applicationResponse("abc", { getStaff: staff })).status, 404);
  assert.equal((await mod.applicationResponse("1", { getStaff: staff, reader: reader({ student: false, facts: null }) })).status, 404);
  const empty = await body(await mod.applicationResponse("1", { getStaff: staff, reader: reader({ student: true, facts: null }) }));
  assert.deepEqual(empty, { status: 200, cache: "no-store", json: { task: null } });
});

test("a read failure → 500 with the student id only in the log", async () => {
  const lines: string[] = [];
  const failing: ApplicationReader = { load: async () => { throw new Error("db down"); } };
  const r = await mod.applicationResponse("12", { getStaff: staff, reader: failing, logError: (l) => void lines.push(l) });
  assert.equal(r.status, 500);
  assert.deepEqual(lines, ["application.read_failed student=12"]);
});

test("the card: active steps with filled titles, records of the current application only, signed files", async () => {
  const r = await mod.applicationResponse("1", { getStaff: staff, reader: reader({ student: true, facts: facts() }), r2, logError: silent });
  const c = (await r.json()) as ApplicationCase;
  assert.deepEqual(c.task, { id: "task-A2", status: "current" });
  assert.equal(c.school, "Hanyang University");
  assert.deepEqual(c.steps.map((s) => s.key), ["application-introduction", "self-introduction", "application-submit"]);
  assert.deepEqual(c.steps[0].title, { en: "application-introduction at Hanyang University", mm: "application-introduction at Hanyang University" });
  assert.deepEqual(c.steps[2].title, { en: "Send", mm: "ပို့" });
  assert.equal(c.steps[1].parentKey, "application-introduction");
  // A1 and A2 are the same application (run); B1 is not.
  assert.deepEqual(c.records.map((x) => x.id), ["r3", "r2"]);
  assert.deepEqual(c.records[0].recordedBy, { id: 9, name: "Hsu Wai" });
  assert.equal(c.records[0].staffNote, "staff only");
  assert.deepEqual(c.records[0].files, [
    { id: "f1", name: "x.pdf", mimeType: "application/pdf", url: "https://r2.test/students/1/a/f1.pdf", expiresAt: "2027-02-27T03:05:00.000Z" },
  ]);
  assert.equal(c.attempts.selfIntroduction?.attempt, 2);
  assert.equal(c.attempts.studyPlan, null, "an earlier checklist's attempt is not the active one");
  assert.deepEqual(c.attempts.tuitionReceipt?.files, [{ id: "f2", name: "slip.jpg", mimeType: "image/jpeg", url: null, expiresAt: null }]);
  assert.deepEqual(c.pendingReplacementPlan, { version: 4 });
  assert.equal(c.visaStarted, false);
});

test("earlier applications: other programs with records or attempts, newest first, with their result and step reached", async () => {
  const f = facts();
  f.checklists.unshift(checklist("C0", "prog-c", "2026-09-01T00:00:00.000Z"));
  // An earlier run of the active program (A -> B -> A) is not listed.
  f.checklists.splice(1, 0, checklist("A0", "prog-a", "2026-09-15T00:00:00.000Z"));
  f.records.push(record("r0", "application_sent", "A0", "2026-09-20T00:00:00.000Z"));
  const c = await mod.buildApplication(f, async () => ({ url: null, expiresAt: null }));
  assert.equal(c.earlierApplications.length, 1);
  const [b] = c.earlierApplications;
  assert.equal(b.checklistId, "B1");
  assert.equal(b.school, "Yonsei");
  assert.deepEqual(b.result, { outcome: "rejected", decidedOn: "2026-10-19" });
  assert.equal(b.reachedStepKey, "application-result");
  assert.equal(b.date, "2026-10-20T00:00:00.000Z");
  assert.deepEqual(b.records.map((x) => x.id), ["r1"]);
});

// 36.2: the tuition row's Send for student pill (sendBlock on the active checklist's tuition-receipt).
test("send.tuitionReceipt: the active copy while current with formats (before an invoice too); else null", async () => {
  const config = { formats: ["image", "pdf"], maxFileBytes: 10485760 };
  const f = facts();
  f.steps.push(
    step("b-tr", "tuition-receipt", "B1", { status: "current", config }),
    step("tr", "tuition-receipt", "A2", { status: "current", config, content: { guidance: [{ en: "Paid amount", mm: null }] } }),
  );
  let c = await mod.buildApplication(f, async () => ({ url: null, expiresAt: null }));
  assert.deepEqual(c.send, {
    tuitionReceipt: { stepId: "tr", formats: ["image", "pdf"], maxBytes: 10485760, minFiles: 1, maxFiles: 5, guidance: [{ en: "Paid amount", mm: "Paid amount" }] },
  });
  f.steps[f.steps.length - 1] = step("tr", "tuition-receipt", "A2", { status: "completed", config });
  c = await mod.buildApplication(f, async () => ({ url: null, expiresAt: null }));
  assert.deepEqual(c.send, { tuitionReceipt: null });
  c = await mod.buildApplication(facts(), async () => ({ url: null, expiresAt: null }));
  assert.deepEqual(c.send, { tuitionReceipt: null }, "no tuition-receipt step");
});

test("36.2 UAT: the tuition send guidance fills {{school}} from the active checklist's plan", async () => {
  const config = { formats: ["pdf"], maxFileBytes: 1000 };
  const f = facts();
  const active = f.checklists.find((c) => c.active);
  assert.ok(active);
  active.school = "Busan University";
  f.steps.push(step("tr", "tuition-receipt", "A2", { status: "current", config, content: { guidance: [{ en: "Names {{school}}", mm: null }] } }));
  const c = await mod.buildApplication(f, async () => ({ url: null, expiresAt: null }));
  assert.deepEqual(c.send.tuitionReceipt?.guidance, [{ en: "Names Busan University", mm: "Names Busan University" }]);
});
