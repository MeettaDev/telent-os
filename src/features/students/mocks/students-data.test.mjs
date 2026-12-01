import assert from "node:assert/strict";
import test from "node:test";
import en from "../../../common/i18n/dictionaries/en.json" with { type: "json" };
import my from "../../../common/i18n/dictionaries/my.json" with { type: "json" };
import {
  createWorkspace,
  createPapers,
  students,
  documentRows,
  paperKeys,
  journeyStages,
} from "./students-data.ts";
import {
  reviewCanDecide,
  dateLabel,
} from "../lib/student-workflow.ts";
import { workspaceSchema } from "../types/student.ts";

test("Eight reference students have complete plans, documents, and valid stored data", () => {
  const data = createWorkspace();
  assert.equal(students.length, 8);
  assert.equal(new Set(students.map((student) => student.id)).size, 8);
  assert.equal(
    workspaceSchema.safeParse(JSON.parse(JSON.stringify(data))).success,
    true,
  );
  for (const student of students) {
    for (const { id } of documentRows)
      assert.ok(data.reviews[student.id + ":" + id]?.length);
  }
  assert.equal(
    workspaceSchema.safeParse({ ...data, students: [{ name: "broken" }] })
      .success,
    false,
  );
});

test("Approval requires every check OK; fixes require a reason or nonempty note", () => {
  const paper = createPapers("legalized")[0];
  assert.equal(reviewCanDecide(paper, "approved"), true);
  assert.equal(
    reviewCanDecide({ ...paper, checks: ["ok", "fix", "ok"] }, "approved"),
    false,
  );
  assert.equal(
    reviewCanDecide({ ...paper, reasons: [], note: "   " }, "fix"),
    false,
  );
  assert.equal(
    reviewCanDecide(
      { ...paper, reasons: [], note: "Please resend both sides" },
      "fix",
    ),
    true,
  );
  assert.equal(
    reviewCanDecide({ ...paper, reasons: ["missingBack"] }, "fix"),
    true,
  );
});

test("Every reference label exists in English and Myanmar; fixed date stays deterministic", () => {
  for (const dictionary of [en, my]) {
    const t = dictionary.studentWorkspace;
    for (const student of students) {
      assert.ok(t.contacts[student.contact]);
      assert.ok(t.now[student.now].title);
    }
    for (const { id } of documentRows) assert.ok(t.documents[id].title);
    for (const key of paperKeys) assert.ok(t.review.papers[key]);
    for (const key of journeyStages) assert.ok(t.stages[key]);
  }
  assert.equal(dateLabel("2026-10-01", "en", "Today", "No date"), "Today");
  assert.equal(dateLabel(null, "en", "Today", "No date"), "No date");
});

test("Dates reject invalid calendar values and formatting recovers safely", () => {
  for (const date of [
    "bad-date",
    "2026-02-30",
    "2026-13-01",
    "",
    "10000-01-01",
  ]) {
    const data = structuredClone(createWorkspace());
    data.students[0].nextCheck = date;
    assert.equal(workspaceSchema.safeParse(data).success, false);
    for (const locale of ["en", "my"])
      assert.equal(dateLabel(date, locale, "Today", "No date"), "No date");
  }
  assert.notEqual(dateLabel("2028-02-29", "en", "Today", "No date"), "No date");
});
