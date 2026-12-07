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
