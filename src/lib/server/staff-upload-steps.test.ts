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

// 36.2: the six complete-on-send steps a staff send may target (staffSendStep), never a review upload.
const sendStep = (taskKey: string, stepKey: string, over: Record<string, unknown> = {}) =>
  step({ taskKey, stepKey, completion: "submission", ...over });
const SEND_PAIRS: [string, string][] = [
  ["topik", "topik:register"],
  ["university-application", "tuition-receipt"],
  ["visa-application", "embassy-submit"],
  ["arrival", "book-flight"],
  ["arrival", "school-check-in"],
  ["arrival", "alien-registration"],
];

test("staffSendStep: the six (task, step) pairs, kind upload, completion submission", () => {
  for (const [taskKey, stepKey] of SEND_PAIRS) {
    assert.equal(mod.staffSendStep(sendStep(taskKey, stepKey)), true, stepKey);
    assert.equal(mod.staffUploadStep(sendStep(taskKey, stepKey)), false, `${stepKey} is never an approve-at-once upload`);
  }
});

test("staffSendStep: wrong task, wrong kind or completion, review steps and staff-added steps are refused", () => {
  for (const s of [
    sendStep("arrival", "tuition-receipt"),
    sendStep("visa-application", "book-flight"),
    sendStep("topik", "topik:upload"),
    sendStep("arrival", "book-flight", { completion: "review" }),
    sendStep("arrival", "book-flight", { kind: "confirmation" }),
    sendStep("visa-application", "visa-papers"),
    sendStep("passport-copy", "passport-copy:upload"),
    sendStep("my-task", "police-letter"),
    sendStep("arrival", "toString"),
  ])
    assert.equal(mod.staffSendStep(s), false, `${s.taskKey}/${s.stepKey}/${s.kind}/${s.completion}`);
});

test("sendBlock: shown only while current and the rules allow a type; guidance with Myanmar falling back", () => {
  const f = (over: Record<string, unknown> = {}) => ({
    stepId: "s-2", status: "current", config: { formats: ["image", "pdf"], maxFileBytes: 10485760, minimumFiles: 1 },
    content: { guidance: [{ en: "Show the paid amount", mm: "" }, { en: "Whole page", mm: "စာမျက်နှာ" }] }, ...over,
  });
  assert.deepEqual(mod.sendBlock(f()), {
    stepId: "s-2", formats: ["image", "pdf"], maxBytes: 10485760, minFiles: 1, maxFiles: 5,
    guidance: [{ en: "Show the paid amount", mm: "Show the paid amount" }, { en: "Whole page", mm: "စာမျက်နှာ" }],
  });
  for (const status of ["locked", "submitted", "changes_requested", "completed"]) assert.equal(mod.sendBlock(f({ status })), null, status);
  assert.equal(mod.sendBlock(f({ config: {} })), null, "no formats (the arrival copies before the data fix): no pill");
  assert.equal(mod.sendBlock(f({ config: null })), null);
  assert.deepEqual(mod.sendBlock(f({ content: null }))?.guidance, []);
});

// --- 36.3 per-paper steps ------------------------------------------------------------------------

const paperStep = (stepKey: string, over: Record<string, unknown> = {}) => ({
  taskKey: stepKey === "visa-papers" ? "visa-application" : "legalized-papers",
  stepKey, kind: "upload", completion: "review", config: { reviewScope: "paper" }, ...over,
});
const PAPER_STEPS = [
  "legalized-papers:stage-originals", "legalized-papers:stage-notary", "legalized-papers:stage-mofa",
  "legalized-papers:stage-embassy", "visa-papers",
];

test("staffPaperUploadStep: the five steps on their own task, kind upload, completion review, paper scope", () => {
  for (const key of PAPER_STEPS) assert.equal(mod.staffPaperUploadStep(paperStep(key)), true, key);
  for (const s of [
    paperStep("visa-papers", { taskKey: "legalized-papers" }),
    paperStep("legalized-papers:stage-notary", { taskKey: "visa-application" }),
    paperStep("visa-papers", { kind: "record" }),
    paperStep("visa-papers", { completion: "submission" }),
    paperStep("visa-papers", { config: {} }),
    paperStep("legalized-papers:stage-other"),
    paperStep("bank-balance:upload", { taskKey: "bank-balance" }),
  ])
    assert.equal(mod.staffPaperUploadStep(s), false, `${s.taskKey}/${s.stepKey}/${s.kind}/${s.completion}`);
});

test("staffPaperUploadStep: staffUploadStep and the 36.1 resolver stay unchanged for the paper documents", () => {
  for (const key of PAPER_STEPS) assert.equal(mod.staffUploadStep(paperStep(key)), false, key);
  for (const id of ["legalized-papers", "visa-papers", "item-legalized-papers:stage-notary", "item-visa-papers"])
    assert.equal(mod.uploadDocumentOf(id), null, id);
});

const paperFacts = (over: Record<string, unknown> = {}, paper: Record<string, unknown> = {}) => ({
  stepId: "s1", stepKey: "legalized-papers:stage-notary", stepStatus: "current", open: false, active: true,
  config: { reviewScope: "paper", formats: ["image", "pdf"], maxFileBytes: 10485760 },
  paper: { id: "p1", code: "birth-certificate", slots: [], status: "to_do", reused: false, ...paper },
  issueDate: null, ...over,
});

test("paperUploadBlock: Legalized To do / Fix needed on an open stage; slot papers take a front and a back", () => {
  assert.deepEqual(mod.paperUploadBlock(paperFacts()), {
    stepId: "s1", paperId: "p1", slots: [], minFiles: 1, maxFiles: 3, formats: ["image", "pdf"], maxFileBytes: 10485760, issueDate: null,
  });
  assert.deepEqual(
    mod.paperUploadBlock(paperFacts({ stepStatus: "submitted", open: true }, { code: "your-nrc", slots: ["front", "back"], status: "changes_requested" })),
    { stepId: "s1", paperId: "p1", slots: ["front", "back"], minFiles: 2, maxFiles: 2, formats: ["image", "pdf"], maxFileBytes: 10485760, issueDate: null },
  );
});

test("39.1 paperUploadBlock and paperFileCounts: one file per copied slot, any number of sides", () => {
  assert.deepEqual(mod.paperFileCounts(["front", "back", "side-3"]), { min: 3, max: 3 });
  assert.deepEqual(mod.paperFileCounts(["side-1"]), { min: 1, max: 1 });
  assert.deepEqual(mod.paperFileCounts([]), { min: 1, max: 3 });
  const block = mod.paperUploadBlock(paperFacts({}, { slots: ["front", "back", "side-3"] }));
  assert.deepEqual([block?.slots, block?.minFiles, block?.maxFiles], [["front", "back", "side-3"], 3, 3]);
});

test("paperUploadBlock: the status table's hidden rows", () => {
  const hidden: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["Checking", {}, { status: "checking" }],
    ["Approved", {}, { status: "approved" }],
    ["locked stage", { stepStatus: "locked" }, {}],
    ["completed stage", { stepStatus: "completed" }, {}],
    ["read-only", { active: false }, {}],
    ["visa reused", { stepKey: "visa-papers" }, { status: "approved", reused: true }],
    ["visa submitted", { stepKey: "visa-papers", stepStatus: "submitted", open: true }, {}],
    ["visa current with a waiting send", { stepKey: "visa-papers", open: true }, {}],
    ["visa completed", { stepKey: "visa-papers", stepStatus: "completed" }, {}],
    ["visa bank with no anchor", { stepKey: "visa-papers", issueDate: { min: "2025-12-16", max: "2026-12-16", anchor: null } }, { code: "bank" }],
  ];
  for (const [name, over, paper] of hidden) assert.equal(mod.paperUploadBlock(paperFacts(over, paper)), null, name);
});

test("paperUploadBlock: Visa To do / Fix needed on current or changes_requested; the bank carries its window", () => {
  const window = { min: "2026-12-01", max: "2026-12-16", anchor: { kind: "embassy", date: "2026-12-31" } };
  assert.equal(mod.paperUploadBlock(paperFacts({ stepKey: "visa-papers", stepStatus: "changes_requested" }, { code: "form", status: "changes_requested" }))?.issueDate, null);
  assert.deepEqual(
    mod.paperUploadBlock(paperFacts({ stepKey: "visa-papers", issueDate: window }, { code: "bank" }))?.issueDate,
    window,
  );
  // The window belongs to the bank paper only.
  assert.equal(mod.paperUploadBlock(paperFacts({ stepKey: "visa-papers", issueDate: window }, { code: "form" }))?.issueDate, null);
});

// 36.2 UAT: the send dialog's guidance had raw {{school}}; the caller passes the checklist filler.
test("sendBlock: guidance placeholders are filled by the caller's fill (plan value, fallback, Myanmar from English)", async () => {
  const { fillPlaceholders } = await import("./student-checklist");
  const f = {
    stepId: "s-1", status: "current", config: { formats: ["pdf"], maxFileBytes: 1000 },
    content: { guidance: [{ en: "A receipt that names {{school}} as the recipient", mm: "" }, { en: "x", mm: "{{course}} ပြေစာ" }] },
  };
  const filled = mod.sendBlock(f, fillPlaceholders({ school: "Busan University", course: "", level: null }));
  assert.deepEqual(filled?.guidance, [
    // Myanmar falls back to the English text, then fills with the plan value.
    { en: "A receipt that names Busan University as the recipient", mm: "A receipt that names Busan University as the recipient" },
    // An empty plan value uses each language's fallback.
    { en: "x", mm: "သင့်ဘာသာရပ် ပြေစာ" },
  ]);
  const noPlan = mod.sendBlock(f, fillPlaceholders({ school: null, course: null, level: null }));
  assert.deepEqual(noPlan?.guidance[0], { en: "A receipt that names your school as the recipient", mm: "A receipt that names သင့်ကျောင်း as the recipient" });
  assert.equal(mod.sendBlock(f)?.guidance[0].en, "A receipt that names {{school}} as the recipient", "no fill: unchanged (pure default)");
});
