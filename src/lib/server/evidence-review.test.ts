import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import {
  fixReasonChecks,
  documentReviewSchema,
  paperDocumentReviewSchema,
} from "@/features/students/types/review";
import { testEnv } from "./auth-test-utils";
import type { VisaFacts } from "./visa-papers";
import type { ReviewReader } from "./evidence-review";
import type { R2Reader } from "./r2";

let mod: typeof import("./evidence-review");
let r2mod: typeof import("./r2");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./evidence-review");
  r2mod = await import("./r2");
});

const guidance = [1, 2, 3, 4].map((n) => ({
  en: `Line ${n}`,
  mm: n === 1 ? "လိုင်း" : "",
}));
const file = (id: string, mimeType = "image/jpeg") => ({
  id,
  name: `${id}.jpg`,
  mimeType,
  sizeBytes: "120334",
  storageKey: `students/13-aye/passport-copy/${id}.jpg`,
});
const review = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  sequence: 1,
  status: "changes_requested",
  checks: { "guidance-1": "ok", "guidance-3": "fix" },
  reasons: ["guidance-3"],
  feedback: "Please send a passport valid for 6 months.",
  staffNote: "Checked with the embassy list",
  reviewerId: 7,
  reviewerName: "Staff Su",
  reviewedAt: "2026-12-02T04:00:00.123+00:00",
  carried: false,
  ...over,
});

let calls: string[];
let missing: Set<string>;
let logs: string[];
let student: unknown;
let step: unknown;
let attempts: unknown[];
/** Paper scope: the stage steps and each stage's attempts and papers. */
let stageSteps: unknown[];
let stageAttempts: Record<string, unknown[]>;
let papers: unknown[];

/** 09.0: the side box and the visa derivation facts the fake returns. */
let side: unknown;
let visaFacts: VisaFacts | null;
/** 36.1: the upload facts the fake returns (null: no upload). */
let uploadFacts: unknown;
/** 36.3: the paper step's upload facts and the Bank page header's upload the fake returns. */
let paperUploadFacts: unknown;
let bankUpload: unknown;
const reader: ReviewReader = {
  async paperUpload() {
    return paperUploadFacts;
  },
  async bankUpload() {
    return bankUpload;
  },
  async upload(id, documentId) {
    calls.push(`upload:${id}:${documentId}`);
    return uploadFacts;
  },
  async side() {
    return side;
  },
  async visaFacts() {
    return visaFacts;
  },
  today: () => "2026-12-03",
  async student(id) {
    calls.push(`student:${id}`);
    return student;
  },
  async steps(id, taskKey, stepKeys) {
    calls.push(`steps:${id}:${taskKey}:${stepKeys.join(",")}`);
    if (taskKey === "legalized-papers") return stageSteps;
    return step ? [step] : [];
  },
  async attempts(stepId) {
    calls.push(`attempts:${stepId}`);
    // 28.3 fields: a student's send unless the fixture says otherwise.
    const rows = stageAttempts[stepId] ?? attempts;
    return rows.map((row) => ({ submittedBy: { role: "student", name: "Aye Aye" }, replaced: false, ...(row as object) }));
  },
  async papers(stepId) {
    calls.push(`papers:${stepId}`);
    return papers;
  },
};
const r2: R2Reader = {
  async exists(key) {
    if (key.includes("boom")) throw new Error("network");
    return !missing.has(key);
  },
  async presignGet(key, contentType) {
    return {
      url: `https://signed/${key}?type=${contentType}`,
      expiresAt: "2026-12-02T04:05:00.000Z",
    };
  },
};

beforeEach(() => {
  uploadFacts = null;
  paperUploadFacts = null;
  bankUpload = null;
  side = null;
  visaFacts = null;
  calls = [];
  missing = new Set();
  logs = [];
  student = { id: 13, name: "Aye Aye" };
  step = {
    id: "step-1",
    key: "passport-copy:upload",
    status: "submitted",
    content: { title: { en: "Passport copy", mm: "" }, guidance },
    config: { reviewScope: "attempt" },
    school: "Hanyang University",
    course: null,
    level: null,
  };
  stageAttempts = {};
  stageSteps = [];
  papers = [];
  attempts = [
    {
      id: "a2",
      attempt: 2,
      status: "submitted",
      submittedAt: "2026-12-02T05:00:00+00:00",
      acknowledgments: ["guidance-1", "guidance-2", "guidance-3", "guidance-4"],
      carriedFrom: null,
      expectedSequence: 0,
      files: [file("f2"), file("f3", "application/pdf")],
      reviews: [],
    },
    {
      id: "a1",
      attempt: 1,
      status: "changes_requested",
      submittedAt: "2026-12-02T03:00:00+00:00",
      acknowledgments: ["guidance-1"],
      carriedFrom: { attempt: 3 },
      expectedSequence: 1,
      files: [file("f1")],
      reviews: [
        review({
          id: "r0",
          status: "approved",
          feedback: null,
          staffNote: null,
          carried: true,
        }),
        review(),
      ],
    },
  ];
});

const get = (
  id = "13",
  document = "passport",
  staff: { userId: number } | null = { userId: 7 },
) =>
  mod.documentReviewResponse(id, document, {
    getStaff: async () => staff,
    reader,
    r2: () => r2,
    logError: (line) => logs.push(line),
  });

test("read: non-staff get 401 JSON without reading", async () => {
  const response = await get("13", "passport", null);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, []);
});

test("read: non-numeric, out-of-range id and unknown document are 404 without reading", async () => {
  for (const [id, document] of [
    ["abc", "passport"],
    ["0", "passport"],
    ["13.5", "passport"],
    ["99999999999", "passport"],
    ["13", "photo"],
    ["13", "passport-copy"],
    ["13", "toString"],
  ]) {
    const response = await get(id, document);
    assert.equal(response.status, 404, `${id} ${document}`);
  }
  assert.deepEqual(calls, []);
});

test("read: unknown or non-student user is 404", async () => {
  student = null;
  const response = await get();
  assert.equal(response.status, 404);
  assert.deepEqual(calls, ["student:13"]);
});

test("read: no Passport step on the active checklist gives step null", async () => {
  step = null;
  const response = await get();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    student: { id: 13, name: "Aye Aye" },
    scope: "attempt",
    step: null,
    decide: true,
    side: null,
    upload: null,
  });
  assert.deepEqual(calls, [
    "student:13",
    "steps:13:passport-copy:passport-copy:upload",
  ]);
});

test("read: the step, its checks from the copied guidance, attempts newest first with signed files and decisions", async () => {
  const response = await get();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = documentReviewSchema.parse(await response.json());
  assert.ok(body.step);
  assert.equal(body.step.title.en, "Passport copy");
  assert.deepEqual(
    body.step.checks.map((c) => c.id),
    ["guidance-1", "guidance-2", "guidance-3", "guidance-4"],
  );
  assert.deepEqual(body.step.checks[0].label, { en: "Line 1", mm: "လိုင်း" });
  const [latest, first] = body.step.attempts;
  assert.equal(latest.attempt, 2);
  assert.equal(latest.submittedAt, "2026-12-02T05:00:00.000Z");
  assert.deepEqual(latest.files[1], {
    id: "f3",
    name: "f3.jpg",
    mimeType: "application/pdf",
    sizeBytes: 120334,
    url: "https://signed/students/13-aye/passport-copy/f3.jpg?type=application/pdf",
    expiresAt: "2026-12-02T04:05:00.000Z",
    paperCode: null,
    side: null,
  });
  // Storage keys never leave the server.
  assert.ok(!JSON.stringify(body).includes("storageKey"));
  assert.deepEqual(first.carriedFrom, { attempt: 3 });
  assert.equal(first.expectedSequence, 1);
  assert.deepEqual(
    first.reviews.map((r) => [r.id, r.carried]),
    [
      ["r0", true],
      ["r1", false],
    ],
  );
  assert.deepEqual(first.reviews[1], {
    id: "r1",
    sequence: 1,
    status: "changes_requested",
    checks: { "guidance-1": "ok", "guidance-3": "fix" },
    reasons: ["guidance-3"],
    feedback: "Please send a passport valid for 6 months.",
    staffNote: "Checked with the embassy list",
    reviewer: { id: 7, name: "Staff Su" },
    reviewedAt: "2026-12-02T04:00:00.123Z",
    carried: false,
    paperCode: null,
    replacement: false,
  });
});

test("read: a missing object or a storage error gives url null (File unavailable) and logs the file id only", async () => {
  missing.add("students/13-aye/passport-copy/f2.jpg");
  (attempts[1] as { files: unknown[] }).files = [
    { ...file("f1"), storageKey: "students/13-aye/boom.jpg" },
  ];
  const body = documentReviewSchema.parse(await (await get()).json());
  assert.ok(body.step);
  assert.equal(body.step.attempts[0].files[0].url, null);
  assert.equal(body.step.attempts[0].files[0].expiresAt, null);
  assert.ok(body.step.attempts[0].files[1].url);
  assert.equal(body.step.attempts[1].files[0].url, null);
  assert.deepEqual(logs.sort(), [
    "evidence.file_link_failed file=f1",
    "evidence.file_missing file=f2",
  ]);
});

test("read: a reader failure is a 500 logged with the student id only", async () => {
  attempts = [{ broken: true }];
  const response = await get();
  assert.equal(response.status, 500);
  assert.deepEqual(logs, ["review.read_failed student=13"]);
});

test("read: R2 not configured gives File unavailable for every file, not an error", async () => {
  const response = await mod.documentReviewResponse("13", "passport", {
    getStaff: async () => ({ userId: 7 }),
    reader,
    r2: () => {
      throw new Error("R2_BUCKET is required");
    },
    logError: (line) => logs.push(line),
  });
  assert.equal(response.status, 200);
  const body = documentReviewSchema.parse(await response.json());
  assert.ok(body.step);
  assert.deepEqual(
    body.step.attempts.flatMap((a) => a.files.map((f) => f.url)),
    [null, null, null],
  );
  assert.equal(logs.length, 3);
});

test("read: no files means R2 is never configured or called", async () => {
  attempts = [];
  const response = await mod.documentReviewResponse("13", "passport", {
    getStaff: async () => ({ userId: 7 }),
    reader,
    r2: () => {
      throw new Error("R2 not needed");
    },
    logError: (line) => logs.push(line),
  });
  assert.equal(response.status, 200);
});

const r2Env = {
  R2_ACCOUNT_ID: "acct",
  R2_ACCESS_KEY_ID: "AKIDEXAMPLE",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET: "meetta-evidence-dev",
};

test("r2: a view link is a 5-minute presigned GET, inline with the stored type and no file name", async () => {
  const reader = r2mod.createR2Reader(r2Env, () =>
    Date.parse("2026-12-02T04:00:00.000Z"),
  );
  const link = await reader.presignGet(
    "students/13-aye aye/passport-copy/f 1.jpg",
    "image/jpeg",
  );
  const url = new URL(link.url);
  assert.equal(url.origin, "https://acct.r2.cloudflarestorage.com");
  assert.equal(
    url.pathname,
    "/meetta-evidence-dev/students/13-aye%20aye/passport-copy/f%201.jpg",
  );
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(url.searchParams.get("X-Amz-Date"), "20261202T040000Z");
  assert.equal(url.searchParams.get("response-content-type"), "image/jpeg");
  assert.equal(url.searchParams.get("response-content-disposition"), "inline");
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "host");
  assert.match(url.searchParams.get("X-Amz-Signature") ?? "", /^[0-9a-f]{64}$/);
  assert.equal(link.expiresAt, "2026-12-02T04:05:00.000Z");
});

test("r2: a missing setting throws naming the variable, never its value", () => {
  assert.throws(
    () => r2mod.createR2Reader({ ...r2Env, R2_BUCKET: undefined }),
    /R2_BUCKET is required/,
  );
});

// ---------- 08.3: Photo, Application form, Legalized papers ----------

test("read: photo-x2 and application-form use the attempt page; copied text is filled with the plan's school", async () => {
  step = {
    ...(step as object),
    key: "application-form:upload",
    content: {
      title: { en: "Application form", mm: "လျှောက်လွှာ" },
      guidance: [{ en: "{{school}}’s form", mm: "{{school}} ပုံစံ" }],
    },
  };
  const body = documentReviewSchema.parse(
    await (await get("13", "application-form")).json(),
  );
  assert.deepEqual(body.step?.checks[0].label, {
    en: "Hanyang University’s form",
    mm: "Hanyang University ပုံစံ",
  });
  assert.equal(calls[1], "steps:13:application-form:application-form:upload");
  await get("13", "photo-x2");
  assert.equal(calls.at(-3), "steps:13:photo-x2:photo-x2:upload", "then attempts and (36.1) upload");
});

const stage = (id: string, key: string, status: string, title: string) => ({
  id,
  key: `legalized-papers:${key}`,
  status,
  content: { title: { en: title, mm: "" } },
  config: {
    reviewScope: "paper",
    preparationChecks: [
      { id: `check-${id}-1`, label: "Names match your NRC" },
      { id: `check-${id}-2`, label: { en: "At {{school}}", mm: "" } },
    ],
  },
  school: "Hanyang University",
  course: null,
  level: null,
});
const paper = (id: string, code: string, requirement: string, config: object = {}) => ({
  id,
  code,
  requirement,
  config,
});
const paperFile = (id: string, paperCode: string, side: string | null) => ({
  ...file(id),
  paperCode,
  side,
});
const paperReview = (paperCode: string, status: string, over: object = {}) =>
  review({ id: `r-${paperCode}-${status}`, status, paperCode, checks: {}, ...over });

const legalized = (stageKey?: string) =>
  mod.documentReviewResponse("13", "legalized-papers", {
    stage: stageKey,
    getStaff: async () => ({ userId: 7 }),
    reader,
    r2: () => r2,
    logError: (line) => logs.push(line),
  });

function legalizedFixture() {
  stageSteps = [
    stage("1", "stage-originals", "changes_requested", "Originals + Copies"),
    stage("2", "stage-notary", "locked", "Notary"),
  ];
  papers = [
    paper("p-your", "your-nrc", "required", {
      title: { en: "Your NRC", mm: "သင့်မှတ်ပုံတင်" },
      group: "group-family",
      order: 1,
      slots: ["front", "back"],
    }),
    paper("p-father", "fathers-nrc", "required", { title: { en: "Father’s NRC" }, order: 2 }),
    paper("p-birth", "birth-certificate", "required"),
    paper("p-employ", "employment-letter", "optional"),
    paper("p-gone", "old-paper", "not_required"),
  ];
  stageAttempts["1"] = [
    {
      id: "a2",
      attempt: 2,
      status: "submitted",
      submittedAt: "2026-12-03T05:00:00Z",
      acknowledgments: ["check-1-1"],
      carriedFrom: null,
      expectedSequence: 0,
      papers: ["fathers-nrc"],
      files: [paperFile("f5", "fathers-nrc", "front"), paperFile("f6", "fathers-nrc", "back")],
      reviews: [],
    },
    {
      id: "a1",
      attempt: 1,
      status: "changes_requested",
      submittedAt: "2026-12-02T05:00:00Z",
      acknowledgments: ["check-1-1"],
      carriedFrom: null,
      expectedSequence: 3,
      papers: ["your-nrc", "fathers-nrc"],
      files: [
        paperFile("f1", "your-nrc", "front"),
        paperFile("f2", "your-nrc", "back"),
        paperFile("f3", "fathers-nrc", "front"),
        paperFile("f4", "fathers-nrc", "back"),
      ],
      reviews: [
        paperReview("your-nrc", "approved", { sequence: 1, feedback: null }),
        paperReview("fathers-nrc", "changes_requested", { sequence: 2 }),
        // A reopen of Your NRC (made while attempt 2 is open).
        paperReview("your-nrc", "changes_requested", { sequence: 3 }),
      ],
    },
  ];
}

test("read: legalized-papers shows the stage switcher, the stage with an open attempt, papers with derived status and targets", async () => {
  legalizedFixture();
  stageSteps[0] = { ...(stageSteps[0] as object), status: "submitted" };
  const response = await legalized();
  assert.equal(response.status, 200);
  const body = paperDocumentReviewSchema.parse(await response.json());
  assert.deepEqual(
    body.stages.map((s) => [s.key, s.status, s.title.mm]),
    [
      ["legalized-papers:stage-originals", "submitted", "Originals + Copies"],
      ["legalized-papers:stage-notary", "locked", "Notary"],
    ],
  );
  const step = body.step;
  assert.ok(step);
  assert.equal(step.key, "legalized-papers:stage-originals");
  assert.equal(step.stageIndex, 1);
  assert.equal(step.stageCount, 2);
  assert.deepEqual(step.checks, [
    { id: "check-1-1", label: { en: "Names match your NRC", mm: "Names match your NRC" } },
    { id: "check-1-2", label: { en: "At Hanyang University", mm: "At Hanyang University" } },
  ]);
  // not_required papers are hidden.
  assert.deepEqual(
    step.papers.map((p) => [p.code, p.requirement, p.status, p.versions, p.target]),
    [
      ["your-nrc", "required", "changes_requested", 1, { submissionId: "a1", attempt: 1, expectedPaperCount: 2 }],
      ["fathers-nrc", "required", "checking", 2, { submissionId: "a2", attempt: 2, expectedPaperCount: 0 }],
      ["birth-certificate", "required", "to_do", 0, null],
      ["employment-letter", "optional", "to_do", 0, null],
    ],
  );
  assert.deepEqual(step.papers[0].title, { en: "Your NRC", mm: "သင့်မှတ်ပုံတင်" });
  assert.deepEqual(step.papers[0].slots, ["front", "back"]);
  assert.equal(step.papers[0].group, "group-family");
  assert.deepEqual(step.papers[1].title, { en: "Father’s NRC", mm: "Father’s NRC" });
  assert.deepEqual(step.papers[2].title.en, "birth-certificate");
  assert.deepEqual(
    step.attempts[1].files.map((f) => [f.id, f.paperCode, f.side]),
    [
      ["f1", "your-nrc", "front"],
      ["f2", "your-nrc", "back"],
      ["f3", "fathers-nrc", "front"],
      ["f4", "fathers-nrc", "back"],
    ],
  );
  assert.equal(step.attempts[1].reviews[2].paperCode, "your-nrc");
  // Staff see the staff note; storage keys never leave the server.
  assert.equal(step.attempts[1].reviews[1].staffNote, "Checked with the embassy list");
  assert.ok(!JSON.stringify(body).includes("storageKey"));
  assert.deepEqual(calls, [
    "student:13",
    "steps:13:legalized-papers:legalized-papers:stage-originals,legalized-papers:stage-notary,legalized-papers:stage-mofa,legalized-papers:stage-embassy",
    "attempts:1",
    "papers:1",
  ]);
});

test("read: ?stage picks another stage; an unknown stage is 404; no submitted stage shows the open one", async () => {
  legalizedFixture();
  const notary = paperDocumentReviewSchema.parse(
    await (await legalized("legalized-papers:stage-notary")).json(),
  );
  assert.equal(notary.step?.key, "legalized-papers:stage-notary");
  assert.equal(notary.step?.stageIndex, 2);
  assert.equal((await legalized("legalized-papers:stage-nope")).status, 404);
  const open = paperDocumentReviewSchema.parse(await (await legalized()).json());
  assert.equal(open.step?.key, "legalized-papers:stage-originals");
});

test("read (08.4): the first stage with an open attempt is shown, whatever its step status", async () => {
  legalizedFixture();
  // Originals is current with nothing open; Notary (carried, locked) holds an open attempt.
  stageSteps[0] = { ...(stageSteps[0] as object), status: "current", open: false };
  stageSteps[1] = { ...(stageSteps[1] as object), status: "locked", open: true };
  const body = paperDocumentReviewSchema.parse(await (await legalized()).json());
  assert.equal(body.step?.key, "legalized-papers:stage-notary");
});

test("read: no Legalized steps on the checklist gives stages [] and step null", async () => {
  stageSteps = [];
  assert.deepEqual(await (await legalized()).json(), {
    student: { id: 13, name: "Aye Aye" },
    scope: "paper",
    stages: [],
    step: null,
    side: null,
    bankUpload: null,
  });
});

test("read: a malformed ?stage is 404 without reading; an empty one is ignored", async () => {
  legalizedFixture();
  for (const bad of ["Legalized Papers", "x".repeat(65), "stage';--", "../stage"]) {
    assert.equal((await legalized(bad)).status, 404, bad);
  }
  assert.deepEqual(calls, []);
  assert.equal((await legalized("")).status, 200);
});

test("read: a task with every stage locked shows Originals; every stage completed shows the last", async () => {
  legalizedFixture();
  stageSteps = stageSteps.map((s) => ({ ...(s as object), status: "locked" }));
  let body = paperDocumentReviewSchema.parse(await (await legalized()).json());
  assert.equal(body.step?.key, "legalized-papers:stage-originals");
  stageSteps = stageSteps.map((s) => ({ ...(s as object), status: "completed" }));
  body = paperDocumentReviewSchema.parse(await (await legalized()).json());
  assert.equal(body.step?.key, "legalized-papers:stage-notary");
});

// ---------- 09.0 ----------

test("read: embassy receipt is a read-only attempt page (decide false); the side box passes through", async () => {
  step = { ...(step as object), key: "embassy-submit" };
  side = { kind: "tb", hospital: { id: "nine-star", name: null } };
  const body = documentReviewSchema.parse(await (await get("13", "embassy-receipt")).json());
  assert.equal(body.decide, false);
  assert.deepEqual(body.side, side);
  side = { kind: "topik", target: { level: 3, source: "plan" }, score: null, certificateHeld: true };
  const topik = documentReviewSchema.parse(await (await get("13", "topik")).json());
  assert.equal(topik.decide, true);
  assert.deepEqual(topik.side, side);
});

const paperRows = (...codes: string[]) =>
  codes.map((code, i) => ({ id: `p-${code}`, code, requirement: "required", config: { order: i } }));
const paperAttemptRow = (codes: string[], over: Record<string, unknown> = {}) => ({
  ...(attempts[0] as object),
  id: "a1",
  attempt: 1,
  status: "submitted",
  papers: codes,
  files: [],
  reviews: [],
  ...over,
});

test("read: bank balance is one paper stage; Approve on the certificate needs a date in the last year", async () => {
  step = { ...(step as object), key: "bank-balance:upload", config: { reviewScope: "paper" } };
  papers = paperRows("bank-certificate", "bank-statement");
  attempts = [paperAttemptRow(["bank-certificate", "bank-statement"])];
  const body = paperDocumentReviewSchema.parse(await (await get("13", "bank-balance")).json());
  assert.equal(body.stages.length, 1);
  assert.deepEqual(
    body.step?.papers.map((p) => [p.code, p.issueDate]),
    [
      ["bank-certificate", { min: "2025-12-03", max: "2026-12-03", anchor: null }],
      ["bank-statement", null],
    ],
  );
});

test("read: visa papers show reuse, a stale bank as To do with the renewal line, and the fresh window", async () => {
  step = { ...(step as object), key: "visa-papers", status: "submitted", config: { reviewScope: "paper" } };
  papers = paperRows("form", "passport", "bank");
  attempts = [
    paperAttemptRow(["form"]),
    paperAttemptRow(["bank"], {
      id: "a0",
      attempt: 0,
      status: "approved",
      reviews: [review({ status: "approved", paperCode: "bank", feedback: null })],
    }),
  ];
  visaFacts = {
    today: "2026-12-03",
    anchor: { embassyDate: "2026-12-20" },
    moreDocuments: null,
    config: { form: { reuse: false, fresh: false }, passport: { reuse: true, fresh: false }, bank: { reuse: true, fresh: true } },
    sources: { passport: { approved: true, ref: { attemptId: "pp-1" }, issuedOn: null }, bank: null },
    issuedOn: { "a0:bank": "2026-10-01" },
  };
  const body = paperDocumentReviewSchema.parse(await (await get("13", "visa-papers")).json());
  const byCode = new Map(body.step?.papers.map((p) => [p.code, p]));
  assert.equal(byCode.get("form")?.status, "checking");
  assert.equal(byCode.get("passport")?.status, "approved");
  assert.deepEqual(byCode.get("passport")?.reusedFrom, { source: "passport", documentId: "passport" });
  assert.equal(byCode.get("bank")?.status, "to_do");
  assert.deepEqual(byCode.get("bank")?.tooOld, { issuedOn: "2026-10-01", freshFrom: "2026-11-20", anchorDate: "2026-12-20" });
  assert.deepEqual(byCode.get("bank")?.issueDate, { min: "2026-11-20", max: "2026-12-03", anchor: { kind: "embassy", date: "2026-12-20" } });
});

test("28.4: the replaced text on a review the reader does not flag (null replaced_by column) is an ordinary Fix", async () => {
  step = {
    id: "step-1", key: "bank-balance:upload", status: "changes_requested", content: { title: { en: "Bank papers", mm: "" }, guidance: [] },
    config: { reviewScope: "paper" }, school: null, course: null, level: null,
  };
  papers = [{ id: "p1", code: "bank-statement", requirement: "required", config: null }];
  attempts = [
    {
      id: "a1", attempt: 1, status: "changes_requested", submittedAt: "2026-12-02T05:00:00Z", acknowledgments: [], carriedFrom: null,
      expectedSequence: 1, papers: ["bank-statement"], files: [],
      reviews: [review({ id: "r1", status: "changes_requested", checks: {}, reasons: [], feedback: "Replaced by Meetta's upload.", paperCode: "bank-statement" })],
    },
  ];
  const response = await mod.documentReviewResponse("13", "bank-balance", { getStaff: async () => ({ userId: 7 }), reader, r2: () => r2, logError: () => {} });
  const body = await response.json();
  const [hers] = body.step.attempts;
  assert.deepEqual([hers.replaced, hers.reviews[0].replacement], [false, false]);
  const status = Object.fromEntries(body.step.papers.map((p: { code: string; status: string }) => [p.code, p.status]));
  assert.notEqual(status["bank-statement"], "to_do", "counted as a decision, not skipped");
});

test("28.3: a staff attempt carries submittedBy staff; a replaced one stays in the history; its replacement review is left out of the paper status", async () => {
  step = {
    id: "step-1", key: "bank-balance:upload", status: "completed", content: { title: { en: "Bank papers", mm: "" }, guidance: [] },
    config: { reviewScope: "paper" }, school: null, course: null, level: null,
  };
  papers = [{ id: "p1", code: "bank-statement", requirement: "required", config: null }];
  attempts = [
    {
      id: "a2", attempt: 2, status: "approved", submittedAt: "2026-12-03T05:00:00Z", acknowledgments: [], carriedFrom: null,
      expectedSequence: 1, papers: ["bank-statement"], files: [], submittedBy: { role: "staff", name: "May Zin" }, replaced: false,
      reviews: [review({ id: "r2", status: "approved", feedback: null, paperCode: "bank-statement" })],
    },
    {
      id: "a1", attempt: 1, status: "changes_requested", submittedAt: "2026-12-02T05:00:00Z", acknowledgments: [], carriedFrom: null,
      expectedSequence: 1, papers: ["bank-statement", "parent-support"], files: [], replaced: true,
      reviews: [
        review({ id: "r1", status: "changes_requested", checks: {}, reasons: [], feedback: "Replaced by Meetta's upload.", paperCode: "parent-support", replacement: true }),
      ],
    },
  ];
  papers = [...papers, { id: "p2", code: "parent-support", requirement: "optional", config: null }];
  const response = await mod.documentReviewResponse("13", "bank-balance", { getStaff: async () => ({ userId: 7 }), reader, r2: () => r2, logError: () => {} });
  const body = await response.json();
  const [staffAttempt, replaced] = body.step.attempts;
  assert.deepEqual([staffAttempt.submittedBy, staffAttempt.replaced], [{ role: "staff", name: "May Zin" }, false]);
  assert.deepEqual([replaced.submittedBy, replaced.replaced], [{ role: "student", name: "Aye Aye" }, true]);
  assert.equal(replaced.reviews[0].feedback, "Replaced by Meetta's upload.", "kept in the history");
  assert.equal(replaced.reviews[0].replacement, true, "flagged for the history label");
  assert.equal(staffAttempt.reviews[0].replacement, false);
  const status = Object.fromEntries(body.step.papers.map((p: { code: string; status: string }) => [p.code, p.status]));
  assert.deepEqual(status, { "bank-statement": "approved", "parent-support": "to_do" }, "replacement skipped, not Fix needed");
});

test("35.4: item-<stepKey> opens a staff-added upload step as an attempt page; side null, decide true; read by step key, not task", async () => {
  step = { ...(step as object), key: "uat35-upload", content: { title: { en: "Medical check", mm: "" }, guidance: [] } };
  side = { kind: "tb", hospital: { id: "nine-star", name: null } };
  const body = documentReviewSchema.parse(await (await get("13", "item-uat35-upload")).json());
  assert.equal(body.scope, "attempt");
  assert.equal(body.decide, true);
  assert.equal(body.side, null);
  assert.equal(body.step?.title.en, "Medical check");
  assert.deepEqual(calls.slice(0, 2), ["student:13", "steps:13:null:uat35-upload"]);
});

test("35.4: an item id for a protected key, a malformed key, or a step not on the checklist is 404", async () => {
  for (const document of ["item-passport-copy:upload", "item-", "item-UAT", "item-a b"]) {
    assert.equal((await get("13", document)).status, 404, document);
  }
  assert.deepEqual(calls, []);
  step = null;
  assert.equal((await get("13", "item-uat35-upload")).status, 404);
});

// --- 36.1: the staff upload block -----------------------------------------------------------------

const passportFacts = (over: Record<string, unknown> = {}) => ({
  stepId: "step-1", stepKey: "passport-copy:upload", status: "current",
  config: { formats: ["image", "pdf"], maxFileBytes: 10485760 }, waitingAttemptId: null, hospital: false, papers: [], ...over,
});

test("36.1: Passport current with no attempt gets the upload block", async () => {
  uploadFacts = passportFacts();
  attempts = [];
  const body = documentReviewSchema.parse(await (await get()).json());
  assert.deepEqual(body.upload, {
    stepId: "step-1", formats: ["image", "pdf"], maxBytes: 10485760, minFiles: 1, maxFiles: 5, papers: [],
    waitingAttemptId: null, canUpload: true, refusal: null,
  });
  assert.ok(calls.includes("upload:13:passport"));
});

test("36.1: TB without a hospital: shown off with HOSPITAL_REQUIRED", async () => {
  step = { ...(step as object), key: "tb-test" };
  uploadFacts = passportFacts({ stepKey: "tb-test" });
  const body = documentReviewSchema.parse(await (await get("13", "tb-test")).json());
  assert.deepEqual([body.upload?.canUpload, body.upload?.refusal], [false, "HOSPITAL_REQUIRED"]);
});

test("36.1: upload null when the reader has none (out of scope, deactivated, refused step), on a decide:false page, without a step", async () => {
  assert.equal(documentReviewSchema.parse(await (await get()).json()).upload, null);
  uploadFacts = passportFacts();
  step = { ...(step as object), key: "embassy-submit" };
  calls = [];
  assert.equal(documentReviewSchema.parse(await (await get("13", "embassy-receipt")).json()).upload, null);
  assert.ok(!calls.some((c) => c.startsWith("upload:")), "a decide:false page never reads it");
  step = null;
  calls = [];
  assert.equal(documentReviewSchema.parse(await (await get()).json()).upload, null);
  assert.ok(!calls.some((c) => c.startsWith("upload:")));
});

test("36.1: a staff-added page reads the upload by its item- id", async () => {
  step = { ...(step as object), key: "uat35-upload" };
  uploadFacts = passportFacts({ stepKey: "uat35-upload", papers: [{ code: "letter", requirement: "required", config: { title: { en: "Letter" } } }] });
  const body = documentReviewSchema.parse(await (await get("13", "item-uat35-upload")).json());
  assert.ok(calls.includes("upload:13:item-uat35-upload"));
  assert.deepEqual(body.upload?.papers, [{ code: "letter", title: { en: "Letter", mm: "Letter" }, required: true }]);
});

test("36.1: paper-scope pages carry no upload key", async () => {
  uploadFacts = passportFacts();
  step = { ...(step as object), key: "bank-balance:upload" };
  const raw = await (await get("13", "bank-balance")).json();
  assert.equal("upload" in raw, false);
  assert.ok(!calls.some((c) => c.startsWith("upload:")));
});

// --- 36.3 ---------------------------------------------------------------------------------------

const legalizedUpload = (over: object = {}) => ({
  active: true, taskKey: "legalized-papers", kind: "upload", completion: "review",
  config: { reviewScope: "paper", formats: ["image", "pdf"], maxFileBytes: 10485760 }, ...over,
});

test("36.3: Legalized papers get the upload block by the student's paper status (a Fix on an open send stays Checking)", async () => {
  legalizedFixture();
  paperUploadFacts = legalizedUpload();
  const body = paperDocumentReviewSchema.parse(await (await legalized()).json());
  const byCode = new Map(body.step?.papers.map((p) => [p.code, p.upload]));
  // Your NRC: reopened (Fix needed) on a closed attempt → a front and a back.
  assert.deepEqual(byCode.get("your-nrc"), {
    stepId: "1", paperId: "p-your", slots: ["front", "back"], minFiles: 2, maxFiles: 2,
    formats: ["image", "pdf"], maxFileBytes: 10485760, issueDate: null,
  });
  assert.equal(byCode.get("fathers-nrc"), null, "Checking in the open attempt 2");
  assert.equal(byCode.get("birth-certificate")?.maxFiles, 3);
  assert.equal(byCode.get("employment-letter")?.minFiles, 1, "optional papers too");
});

test("36.3: a Fix decided on a still-open send keeps the paper Checking (no pill); locked stage, read-only student, a refused step: none", async () => {
  legalizedFixture();
  paperUploadFacts = legalizedUpload();
  stageAttempts["1"][0] = { ...(stageAttempts["1"][0] as object), reviews: [paperReview("fathers-nrc", "changes_requested")] };
  let body = paperDocumentReviewSchema.parse(await (await legalized()).json());
  assert.equal(body.step?.papers.find((p) => p.code === "fathers-nrc")?.upload, null);
  for (const facts of [legalizedUpload({ active: false }), legalizedUpload({ kind: "record" }), null]) {
    paperUploadFacts = facts;
    body = paperDocumentReviewSchema.parse(await (await legalized()).json());
    assert.ok(body.step?.papers.every((p) => p.upload === null), JSON.stringify(facts));
  }
  paperUploadFacts = legalizedUpload();
  body = paperDocumentReviewSchema.parse(await (await legalized("legalized-papers:stage-notary")).json());
  assert.ok(body.step?.papers.every((p) => p.upload === null), "locked stage");
});

test("36.3: visa papers: To do and stale bank get the block (the bank with its window); reused and Checking don't; a waiting send hides every pill", async () => {
  step = { ...(step as object), key: "visa-papers", status: "current", config: { reviewScope: "paper" } };
  papers = paperRows("form", "passport", "bank", "plan");
  attempts = [
    paperAttemptRow(["bank"], {
      id: "a0", attempt: 0, status: "approved",
      reviews: [review({ status: "approved", paperCode: "bank", feedback: null })],
    }),
  ];
  visaFacts = {
    today: "2026-12-03",
    anchor: { embassyDate: "2026-12-20" },
    moreDocuments: null,
    config: { form: { reuse: false, fresh: false }, passport: { reuse: true, fresh: false }, bank: { reuse: true, fresh: true }, plan: { reuse: false, fresh: false } },
    sources: { passport: { approved: true, ref: { attemptId: "pp-1" }, issuedOn: null }, bank: null },
    issuedOn: { "a0:bank": "2026-10-01" },
  };
  paperUploadFacts = { active: true, taskKey: "visa-application", kind: "upload", completion: "review", config: { reviewScope: "paper", formats: ["pdf"] } };
  let body = paperDocumentReviewSchema.parse(await (await get("13", "visa-papers")).json());
  const byCode = new Map(body.step?.papers.map((p) => [p.code, p.upload]));
  assert.equal(byCode.get("form")?.issueDate, null);
  assert.equal(byCode.get("passport"), null, "reused");
  assert.deepEqual(byCode.get("bank")?.issueDate, { min: "2026-11-20", max: "2026-12-03", anchor: { kind: "embassy", date: "2026-12-20" } });
  // No anchor yet: the bank paper has no pill (its issueDate.anchor is null for the reason line).
  visaFacts = { ...visaFacts, anchor: null };
  body = paperDocumentReviewSchema.parse(await (await get("13", "visa-papers")).json());
  const bank = body.step?.papers.find((p) => p.code === "bank");
  assert.deepEqual([bank?.status, bank?.upload, bank?.issueDate?.anchor], ["to_do", null, null]);
  // A waiting student send.
  step = { ...(step as object), status: "submitted", open: true };
  attempts = [...attempts, paperAttemptRow(["plan"])];
  body = paperDocumentReviewSchema.parse(await (await get("13", "visa-papers")).json());
  assert.ok(body.step?.papers.every((p) => p.upload === null));
});

test("36.3: the Bank balance page header carries the 28.3 bank upload; other paper pages don't", async () => {
  bankUpload = {
    stepId: "step-1", status: "current", formats: ["pdf"], maxFileBytes: 10485760, waiting: null,
    papers: [{ id: "p-bank-certificate", code: "bank-certificate", title: { en: "Bank certificate", mm: "Bank certificate" }, required: true }],
  };
  step = { ...(step as object), key: "bank-balance:upload", config: { reviewScope: "paper" } };
  papers = paperRows("bank-certificate");
  attempts = [];
  const body = paperDocumentReviewSchema.parse(await (await get("13", "bank-balance")).json());
  assert.deepEqual(body.bankUpload, bankUpload);
  assert.equal(body.step?.papers[0].upload, null, "the bank page has no per-paper pill");
  legalizedFixture();
  assert.equal(paperDocumentReviewSchema.parse(await (await legalized()).json()).bankUpload, null);
});

test("39.1 read: named sides (live label, copy label when the live row is gone, null otherwise), per-paper checks, side-3 files", async () => {
  legalizedFixture();
  papers = [
    // Live row exists: its labels are the only source; its own empty side stays null (UI: Front/Back).
    {
      ...paper("p-income", "income-certificate", "required", {
        title: { en: "Income" }, order: 1, slots: ["front", "back", "side-3"],
        guide: { samples: [{ id: "side-3", label: { en: "Copy label" } }] },
        preparationChecks: [{ id: "check-1", label: { en: "Stamp visible" } }, { id: "check-2", label: "Dated" }],
      }),
      live: true,
      liveGuide: { samples: [{ id: "front", label: { en: "Front page", mm: "" } }, { id: "side-3", label: { en: "Stamp page", mm: "တံဆိပ်" } }] },
    },
    // Live row gone: the copy's label.
    {
      ...paper("p-birth", "birth-certificate", "required", {
        order: 2, slots: ["side-1"], guide: { samples: [{ id: "side-1", label: { en: "Whole page" } }] },
      }),
      live: false,
      liveGuide: null,
    },
    paper("p-employ", "employment-letter", "optional", { order: 3 }),
  ];
  stageAttempts["1"] = [
    {
      id: "a1", attempt: 1, status: "submitted", submittedAt: "2026-12-03T05:00:00Z", acknowledgments: [],
      carriedFrom: null, expectedSequence: 0, papers: ["income-certificate"],
      files: [paperFile("f1", "income-certificate", "front"), paperFile("f2", "income-certificate", "side-3")],
      reviews: [],
    },
  ];
  const body = paperDocumentReviewSchema.parse(await (await legalized()).json());
  const [income, birth, employ] = body.step!.papers;
  assert.deepEqual(income.sides, [
    { id: "front", label: { en: "Front page", mm: "Front page" } },
    { id: "back", label: null },
    { id: "side-3", label: { en: "Stamp page", mm: "တံဆိပ်" } },
  ]);
  assert.deepEqual(income.checks, [
    { id: "check-1", label: { en: "Stamp visible", mm: "Stamp visible" } },
    { id: "check-2", label: { en: "Dated", mm: "Dated" } },
  ]);
  assert.deepEqual(birth.sides, [{ id: "side-1", label: { en: "Whole page", mm: "Whole page" } }]);
  assert.deepEqual([employ.sides, employ.checks, employ.slots], [[], [], []]);
  assert.deepEqual(body.step!.attempts[0].files.map((f) => f.side), ["front", "side-3"]);
  // The reasons to offer: the paper's own list, else the stage's.
  assert.deepEqual(fixReasonChecks(income.checks, body.step!.checks).map((c) => c.id), ["check-1", "check-2"]);
  assert.deepEqual(fixReasonChecks(birth.checks, body.step!.checks).map((c) => c.id), ["check-1-1", "check-1-2"]);
});

test("39.1 read: an unreadable slots value fails the read (500), never shows as no sides", async () => {
  legalizedFixture();
  papers = [paper("p-x", "x", "required", { slots: ["Side_3"] })];
  assert.equal((await legalized()).status, 500);
});

test("39.1 read: a copied paper What we check that can't be read fails the read (500), never shows as none", async () => {
  for (const preparationChecks of [[{ id: 5 }], "check-1", [{ label: "x" }]]) {
    legalizedFixture();
    papers = [paper("p-x", "x", "required", { preparationChecks })];
    assert.equal((await legalized()).status, 500, JSON.stringify(preparationChecks));
  }
});
