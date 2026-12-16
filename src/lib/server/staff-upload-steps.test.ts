import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

let mod: typeof import("./staff-upload-steps");
before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./staff-upload-steps");
});

// 36.1: which review pages take a staff upload (uploadDocumentOf) and which steps a staff upload may
// target (staffUploadStep). Pure; the SQL resolver is covered by long-term-uploads.db.test.ts.

test("uploadDocumentOf: the seven registry ids resolve to their task and step", () => {
  assert.deepEqual(
    ["passport", "photo-x2", "application-form", "self-introduction", "study-plan", "tb-test", "topik"].map(mod.uploadDocumentOf),
    [
      { taskKey: "passport-copy", stepKey: "passport-copy:upload" },
      { taskKey: "photo-x2", stepKey: "photo-x2:upload" },
      { taskKey: "application-form", stepKey: "application-form:upload" },
      { taskKey: "university-application", stepKey: "self-introduction" },
      { taskKey: "university-application", stepKey: "study-plan" },
      { taskKey: "visa-application", stepKey: "tb-test" },
      { taskKey: "topik", stepKey: "topik:upload" },
    ],
  );
});

test("uploadDocumentOf: item- ids by key; out-of-scope, protected and malformed ids are null", () => {
  assert.deepEqual(mod.uploadDocumentOf("item-police-letter"), { taskKey: null, stepKey: "police-letter" });
  for (const id of [
    "bank-balance", "embassy-receipt", "legalized-papers", "visa-papers", "arrival-ticket",
    "item-passport-copy:upload", "item-bank-balance:upload", "toString", "constructor", "__proto__",
    "item-", "item-Bad Key", "x".repeat(500), `item-${"a".repeat(101)}`, "",
  ])
    assert.equal(mod.uploadDocumentOf(id), null, id);
});

const step = (over: Partial<Parameters<typeof import("./staff-upload-steps").staffUploadStep>[0]> = {}) => ({
  taskKey: "passport-copy", stepKey: "passport-copy:upload", kind: "upload", completion: "review", config: {}, ...over,
});

test("staffUploadStep: 28.3 keys; the 36.1 registry steps on their own task; attempt-scope staff-added review uploads", () => {
  for (const s of [
    step(),
    step({ taskKey: "photo-x2", stepKey: "photo-x2:upload" }),
    step({ taskKey: "application-form", stepKey: "application-form:upload" }),
    step({ taskKey: "university-application", stepKey: "self-introduction" }),
    step({ taskKey: "university-application", stepKey: "study-plan" }),
    step({ taskKey: "visa-application", stepKey: "tb-test", config: { reviewScope: "attempt" } }),
    step({ taskKey: "topik", stepKey: "topik:upload" }),
    step({ taskKey: "bank-balance", stepKey: "bank-balance:upload", config: { reviewScope: "paper" } }),
    step({ taskKey: "passport-copy", stepKey: "police-letter" }),
    step({ taskKey: "my-task", stepKey: "police-letter", config: null }),
  ])
    assert.equal(mod.staffUploadStep(s), true, `${s.taskKey}/${s.stepKey}`);
});

test("staffUploadStep: complete-on-send, paper scope, other protected steps, wrong task, not upload/review: refused", () => {
  for (const s of [
    step({ taskKey: "visa-application", stepKey: "embassy-submit", completion: "submission" }),
    step({ taskKey: "visa-application", stepKey: "embassy-submit" }),
    step({ taskKey: "visa-application", stepKey: "visa-papers", config: { reviewScope: "paper" } }),
    step({ taskKey: "legalized-papers", stepKey: "legalized-papers:stage-notary", config: { reviewScope: "paper" } }),
    step({ taskKey: "arrival", stepKey: "book-flight" }),
    step({ taskKey: "other-task", stepKey: "passport-copy:upload" }),
    step({ taskKey: "passport-copy", stepKey: "passport-copy:upload", completion: "submission" }),
    step({ taskKey: "passport-copy", stepKey: "passport-copy:upload", kind: "confirmation" }),
    step({ stepKey: "police-letter", completion: "submission" }),
    step({ stepKey: "police-letter", kind: "confirmation" }),
    step({ stepKey: "police-letter", config: { reviewScope: "paper" } }),
  ])
    assert.equal(mod.staffUploadStep(s), false, `${s.taskKey}/${s.stepKey}/${s.kind}/${s.completion}`);
});

test("uploadFileRules: formats, size capped at 25 MB, minimumFiles within 1..5", () => {
  assert.deepEqual(mod.uploadFileRules({ formats: ["pdf"], maxFileBytes: 100 * 1024 * 1024, minimumFiles: 9 }), {
    formats: ["pdf"], mimeTypes: ["application/pdf"], maxFileBytes: 25 * 1024 * 1024, minimumFiles: 5, maxFiles: 5,
  });
  assert.deepEqual(mod.uploadFileRules(null), {
    formats: [], mimeTypes: [], maxFileBytes: 10 * 1024 * 1024, minimumFiles: 1, maxFiles: 5,
  });
  assert.equal(mod.uploadFileRules({ minimumFiles: 0 }).minimumFiles, 1);
  assert.equal(mod.uploadFileRules({ minimumFiles: "x" }).minimumFiles, 1);
});

const facts = (over: Record<string, unknown> = {}) => ({
  stepId: "s-1", stepKey: "passport-copy:upload", status: "current", config: { formats: ["image", "pdf"], maxFileBytes: 2048 },
  waitingAttemptId: null, hospital: false, papers: [], ...over,
});

test("reviewUploadBlock: current with no attempt can upload; the step's own rules", () => {
  assert.deepEqual(mod.reviewUploadBlock(facts()), {
    stepId: "s-1", formats: ["image", "pdf"], maxBytes: 2048, minFiles: 1, maxFiles: 5, papers: [],
    waitingAttemptId: null, canUpload: true, refusal: null,
  });
});

test("reviewUploadBlock: the status table", () => {
  const can = (over: Record<string, unknown>) => {
    const b = mod.reviewUploadBlock(facts(over));
    return [b.canUpload, b.refusal, b.waitingAttemptId];
  };
  assert.deepEqual(can({ status: "changes_requested" }), [true, null, null]);
  assert.deepEqual(can({ status: "submitted", waitingAttemptId: "a-9" }), [true, null, "a-9"]);
  assert.deepEqual(can({ status: "submitted" }), [false, null, null], "submitted with no waiting attempt");
  assert.deepEqual(can({ status: "locked" }), [false, null, null]);
  assert.deepEqual(can({ status: "completed" }), [false, null, null]);
  assert.deepEqual(can({ stepKey: "tb-test" }), [false, "HOSPITAL_REQUIRED", null], "open TB without a hospital");
  assert.deepEqual(can({ stepKey: "tb-test", hospital: true }), [true, null, null]);
  assert.deepEqual(can({ stepKey: "tb-test", status: "locked" }), [false, null, null], "locked TB: hidden, no refusal");
  assert.deepEqual(can({ stepKey: "tb-test", status: "completed" }), [false, null, null]);
});

test("reviewUploadBlock: papers pass through with Myanmar falling back to English; minimumFiles", () => {
  const b = mod.reviewUploadBlock(facts({
    config: { formats: ["pdf"], minimumFiles: 2 },
    papers: [
      { code: "letter", requirement: "required", config: { title: { en: "Letter", mm: null } } },
      { code: "extra", requirement: "optional", config: null },
    ],
  }));
  assert.equal(b.minFiles, 2);
  assert.deepEqual(b.papers, [
    { code: "letter", title: { en: "Letter", mm: "Letter" }, required: true },
    { code: "extra", title: { en: "extra", mm: "extra" }, required: false },
  ]);
});
