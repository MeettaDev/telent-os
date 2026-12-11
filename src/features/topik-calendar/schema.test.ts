import assert from "node:assert/strict";
import { test } from "node:test";
import { yangonToday } from "@/shared/checklist/status";
import {
  retireTopikSessionInputSchema,
  topikSessionFormSchema,
  topikSessionRowSchema,
  updateTopikSessionInputSchema,
} from "./schema";

const day = (offset: number) => {
  const d = new Date(`${yangonToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const valid = {
  label: "  TOPIK 104  ",
  registrationClosesOn: day(10),
  testDate: day(40),
  scoreReleaseOn: day(80),
};

/** The error keys by field path. */
function errors(input: unknown): Record<string, string[]> {
  const result = topikSessionFormSchema.safeParse(input);
  assert.equal(result.success, false, "expected a failure");
  const out: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".");
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

test("a valid session trims the label and keeps the dates", () => {
  assert.deepEqual(topikSessionFormSchema.parse(valid), {
    label: "TOPIK 104",
    registrationClosesOn: day(10),
    testDate: day(40),
    scoreReleaseOn: day(80),
  });
});

test("empty or blank label and registration date become null", () => {
  for (const blank of ["", "   ", null, undefined]) {
    const parsed = topikSessionFormSchema.parse({ ...valid, label: blank, registrationClosesOn: blank });
    assert.equal(parsed.label, null);
    assert.equal(parsed.registrationClosesOn, null);
  }
});

test("label: 80 characters after trim pass, 81 fail with labelTooLong", () => {
  assert.equal(topikSessionFormSchema.parse({ ...valid, label: ` ${"a".repeat(80)} ` }).label?.length, 80);
  assert.deepEqual(errors({ ...valid, label: "a".repeat(81) }), { label: ["labelTooLong"] });
});

test("test date: missing or malformed → testDateRequired", () => {
  for (const testDate of ["", undefined, "2027-02-30", "12/04/2027"])
    assert.deepEqual(errors({ ...valid, testDate }).testDate, ["testDateRequired"], String(testDate));
});

test("test date: today (Asia/Yangon) passes, yesterday → testDatePast", () => {
  assert.equal(
    topikSessionFormSchema.parse({ ...valid, registrationClosesOn: "", testDate: day(0) }).testDate,
    day(0),
  );
  assert.deepEqual(errors({ ...valid, registrationClosesOn: "", testDate: day(-1) }), {
    testDate: ["testDatePast"],
  });
});

test("score release: missing → scoreReleaseRequired; on or before the test date → scoreReleaseAfterTest", () => {
  assert.deepEqual(errors({ ...valid, scoreReleaseOn: "" }), { scoreReleaseOn: ["scoreReleaseRequired"] });
  assert.deepEqual(errors({ ...valid, scoreReleaseOn: valid.testDate }), {
    scoreReleaseOn: ["scoreReleaseAfterTest"],
  });
  assert.deepEqual(errors({ ...valid, scoreReleaseOn: day(39) }), { scoreReleaseOn: ["scoreReleaseAfterTest"] });
  assert.equal(topikSessionFormSchema.parse({ ...valid, scoreReleaseOn: day(41) }).scoreReleaseOn, day(41));
});

test("registration closes: on the test date passes, after → registrationAfterTest", () => {
  assert.equal(
    topikSessionFormSchema.parse({ ...valid, registrationClosesOn: valid.testDate }).registrationClosesOn,
    valid.testDate,
  );
  assert.deepEqual(errors({ ...valid, registrationClosesOn: day(41) }), {
    registrationClosesOn: ["registrationAfterTest"],
  });
});

test("update needs a uuid id and a positive integer expectedVersion; retire needs a uuid id", () => {
  const id = "3f0c9a52-6a51-4c3e-9b1e-2a8d0f7c1e44";
  assert.equal(updateTopikSessionInputSchema.safeParse({ ...valid, id, expectedVersion: 2 }).success, true);
  assert.equal(updateTopikSessionInputSchema.safeParse({ ...valid, id }).success, false);
  assert.equal(updateTopikSessionInputSchema.safeParse({ ...valid, id: "x", expectedVersion: 1 }).success, false);
  assert.equal(updateTopikSessionInputSchema.safeParse({ ...valid, id, expectedVersion: 0 }).success, false);
  assert.equal(retireTopikSessionInputSchema.safeParse({ id }).success, true);
  assert.equal(retireTopikSessionInputSchema.safeParse({ id: "1" }).success, false);
});

test("the list row schema accepts the route's shape", () => {
  const row = {
    id: "3f0c9a52-6a51-4c3e-9b1e-2a8d0f7c1e44",
    label: null,
    registrationClosesOn: null,
    testDate: "2027-04-12",
    scoreReleaseOn: "2027-05-21",
    version: 1,
    status: "upcoming",
    pickedBy: 0,
    datesLocked: false,
  };
  assert.deepEqual(topikSessionRowSchema.parse(row), row);
  assert.equal(topikSessionRowSchema.safeParse({ ...row, status: "open" }).success, false);
});

// --- 09.5 past exams ------------------------------------------------------------------------------

const exam = { studentId: 1240, examLabel: "  TOPIK 91 ", testDate: "2024-04-14", level: 3, totalScore: 152, fileId: null };
const FILE = "00000000-0000-4000-8000-0000000000f1";

async function examErrors(input: unknown): Promise<Record<string, string[]>> {
  const { savePastExamInputSchema } = await import("./schema");
  const result = savePastExamInputSchema.safeParse(input);
  assert.equal(result.success, false, "expected a failure");
  const out: Record<string, string[]> = {};
  for (const issue of result.error.issues) (out[issue.path.join(".")] ??= []).push(issue.message);
  return out;
}

test("past exam: a valid create trims the label; level and total may be null; a file id is lower-cased", async () => {
  const { savePastExamInputSchema } = await import("./schema");
  assert.deepEqual(savePastExamInputSchema.parse(exam), { ...exam, examLabel: "TOPIK 91" });
  assert.deepEqual(
    savePastExamInputSchema.parse({ ...exam, level: null, totalScore: null, fileId: FILE.toUpperCase() }),
    { ...exam, examLabel: "TOPIK 91", level: null, totalScore: null, fileId: FILE },
  );
  const edit = savePastExamInputSchema.parse({ ...exam, id: FILE, expectedVersion: 2 });
  assert.deepEqual([edit.id, edit.expectedVersion], [FILE, 2]);
});

test("past exam rules: name, test date (not future, not before 1997), student, level 1–6, total 0–300 — error keys", async () => {
  assert.deepEqual(await examErrors({ ...exam, examLabel: "   " }), { examLabel: ["examName"] });
  assert.deepEqual(await examErrors({ ...exam, examLabel: "x".repeat(81) }), { examLabel: ["examName"] });
  assert.deepEqual(await examErrors({ ...exam, testDate: "" }), { testDate: ["testDate"] });
  assert.deepEqual(await examErrors({ ...exam, testDate: "1996-12-31" }), { testDate: ["testDate"] });
  assert.deepEqual(await examErrors({ ...exam, testDate: day(1) }), { testDate: ["futureDate"] });
  assert.deepEqual(await examErrors({ ...exam, studentId: null }), { studentId: ["student"] });
  assert.deepEqual(await examErrors({ ...exam, totalScore: 301 }), { totalScore: ["totalRange"] });
  assert.deepEqual(await examErrors({ ...exam, totalScore: 1.5 }), { totalScore: ["totalRange"] });
  assert.deepEqual(await examErrors({ ...exam, totalScore: Number.NaN }), { totalScore: ["totalRange"] });
  assert.deepEqual(await examErrors({ ...exam, totalScore: "152" }), { totalScore: ["totalRange"] });
  assert.ok((await examErrors({ ...exam, level: 7 })).level);
  // Today (Yangon) passes; id and expectedVersion come together; unknown keys refused.
  const { savePastExamInputSchema } = await import("./schema");
  assert.equal(savePastExamInputSchema.safeParse({ ...exam, testDate: day(0) }).success, true);
  assert.equal(savePastExamInputSchema.safeParse({ ...exam, id: FILE }).success, false);
  assert.equal(savePastExamInputSchema.safeParse({ ...exam, expectedVersion: 1 }).success, false);
  assert.equal(savePastExamInputSchema.safeParse({ ...exam, storageKey: "x" }).success, false);
});

test("past exam upload input and error keys", async () => {
  const { createPastExamUploadInputSchema, pastExamErrorKey, pastExamErrors } = await import("./schema");
  const ok = createPastExamUploadInputSchema.parse({ studentId: 1240, name: " report.PDF ", mimeType: "Application/PDF", sizeBytes: 10 });
  assert.deepEqual(ok, { studentId: 1240, name: "report.PDF", mimeType: "application/pdf", sizeBytes: 10 });
  for (const bad of [{ studentId: 0 }, { sizeBytes: 0 }, { name: "" }, { extra: 1 }])
    assert.equal(createPastExamUploadInputSchema.safeParse({ ...ok, ...bad }).success, false);
  assert.deepEqual(
    Object.fromEntries(pastExamErrors.map((e) => [e, pastExamErrorKey[e]])),
    {
      INVALID: "invalid", NOT_FOUND: "notFound", STALE_VERSION: "stale", UNSUPPORTED_TYPE: "unsupportedType",
      FILE_TOO_LARGE: "fileTooLarge", UPLOAD_MISMATCH: "uploadAgain", TOO_MANY_PENDING: "tooManyPending", UNAVAILABLE: "failed",
    },
  );
});
