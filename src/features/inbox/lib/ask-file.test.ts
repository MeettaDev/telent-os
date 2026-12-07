import assert from "node:assert/strict";
import test from "node:test";
import type { RequestableFile } from "../queries";
import { byState, dueRange, groupByStage, matchesQuery } from "./ask-file";

const file = (over: Partial<RequestableFile>): RequestableFile => ({
  taskId: "t",
  taskStepId: "s",
  paperId: null,
  paperCode: "p",
  title: { en: "Father's NRC", mm: "" },
  taskTitle: { en: "Legalized papers", mm: "" },
  stepTitle: { en: "Step 1", mm: "" },
  stage: "documents",
  paperIndex: 1,
  paperCount: 2,
  state: "to_send",
  current: true,
  reason: null,
  stepDueAt: null,
  sentAt: null,
  ...over,
});

test("byState puts needs_fix before to_send before disabled", () => {
  const order = byState([file({ state: "approved", reason: { kind: "approved" } }), file({ state: "to_send" }), file({ state: "needs_fix" })]).map((f) => f.state);
  assert.deepEqual(order, ["needs_fix", "to_send", "approved"]);
});

test("matchesQuery reads paper and task names", () => {
  assert.equal(matchesQuery(file({}), "nrc"), true);
  assert.equal(matchesQuery(file({}), "legalized"), true);
  assert.equal(matchesQuery(file({}), "passport"), false);
});

test("groupByStage keeps stage order", () => {
  const groups = groupByStage([file({ stage: "visa" }), file({ stage: "documents" }), file({ stage: "visa" })]);
  assert.deepEqual(groups.map(([stage, rows]) => [stage, rows.length]), [["visa", 2], ["documents", 1]]);
});

test("due range is tomorrow to 60 days", () => {
  assert.deepEqual(dueRange("2026-12-07"), { min: "2026-12-08", max: "2027-02-05" });
});
