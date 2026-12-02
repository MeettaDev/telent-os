import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { documentReviewSchema } from "@/features/students/types/review";
import { testEnv } from "./auth-test-utils";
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

const reader: ReviewReader = {
  async student(id) {
    calls.push(`student:${id}`);
    return student;
  },
  async step(id, taskKey, stepKey) {
    calls.push(`step:${id}:${taskKey}:${stepKey}`);
    return step;
  },
  async attempts(stepId) {
    calls.push(`attempts:${stepId}`);
    return attempts;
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
  calls = [];
  missing = new Set();
  logs = [];
  student = { id: 13, name: "Aye Aye" };
  step = {
    id: "step-1",
    status: "submitted",
    content: { title: { en: "Passport copy", mm: "" }, guidance },
  };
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
    step: null,
  });
  assert.deepEqual(calls, [
    "student:13",
    "step:13:passport-copy:passport-copy:upload",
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
