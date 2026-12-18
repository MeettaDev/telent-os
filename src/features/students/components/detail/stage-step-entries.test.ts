import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChecklistStep, ChecklistTask, WorkflowStatus } from "@/features/students/types/checklist";
import { findStep, orderSteps, stageStepEntries, stepState } from "./stage-step-entries";

const item = { latestRecordId: null, appointment: null, doneOn: null, latestAttempt: null };
const step = (id: string, patch: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id,
  stepKey: id,
  kind: "upload",
  actor: "student",
  status: "current",
  dueAt: null,
  completedAt: null,
  content: { title: { en: id, mm: "" } },
  papers: [],
  opensOn: null,
  steps: [],
  ...patch,
});
const task = (id: string, stage: string, steps: ChecklistStep[]): ChecklistTask => ({
  id,
  taskKey: id,
  stage,
  status: "current",
  dueAt: null,
  completedAt: null,
  content: { title: { en: id, mm: "" } },
  steps,
  latestAttempt: null,
  skip: null,
});
const ids = (entries: { task: ChecklistTask; step: ChecklistStep }[]) => entries.map((e) => `${e.task.id}/${e.step.id}`);

describe("stepState", () => {
  it("done, later, or current for every open status", () => {
    const states = (["completed", "locked", "current", "submitted", "changes_requested"] as WorkflowStatus[]).map(stepState);
    assert.deepEqual(states, ["done", "later", "current", "current", "current"]);
  });
});

describe("stageStepEntries", () => {
  it("the stage's built-in top-level steps in order, then every staff step at any depth after them", () => {
    const tasks = [
      task("visa", "visa", [
        step("tb-test"),
        step("papers", { steps: [step("papers:form"), step("staff-inner", { item })] }),
        step("staff-top", { item }),
      ]),
      task("extra", "visa", [step("staff-task", { item })]),
      task("flight", "arrival", [step("book-flight"), step("arrival-staff", { item })]),
    ];
    const { builtIn, staff } = stageStepEntries(tasks, "visa");
    // Nested built-in sub-steps are not rows; staff items are, wherever they sit.
    assert.deepEqual(ids(builtIn), ["visa/tb-test", "visa/papers"]);
    assert.deepEqual(ids(staff), ["visa/staff-inner", "visa/staff-top", "extra/staff-task"]);
  });

  it("an empty or unknown stage has no entries", () => {
    assert.deepEqual(stageStepEntries([task("visa", "visa", [step("a")])], "study"), { builtIn: [], staff: [] });
  });
});

describe("orderSteps", () => {
  const tasks = [task("visa", "visa", [step("tb-test"), step("custom"), step("visa-result")])];
  const builtIn = stageStepEntries(tasks, "visa").builtIn;

  it("follows the checklist's order: rich rows by step id, any other step generic", () => {
    const rows = [{ stepId: "visa-result" }, { stepId: "tb-test" }];
    assert.deepEqual(
      orderSteps(builtIn, rows).map((o) => (o.kind === "known" ? `known:${o.row.stepId}` : `generic:${o.entry.step.id}`)),
      ["known:tb-test", "generic:custom", "known:visa-result"],
    );
  });

  it("drops a rich row whose step the checklist doesn't have", () => {
    const ordered = orderSteps(builtIn, [{ stepId: "tb-test" }, { stepId: "not-in-checklist" }]);
    assert.equal(ordered.length, 3);
    assert.ok(!ordered.some((o) => o.kind === "known" && o.row.stepId === "not-in-checklist"));
  });

  it("no checklist yet: the rich rows as given, with no entry", () => {
    assert.deepEqual(orderSteps(null, [{ stepId: "a" }, { stepId: "b" }]), [
      { kind: "known", row: { stepId: "a" }, entry: null },
      { kind: "known", row: { stepId: "b" }, entry: null },
    ]);
  });
});

describe("findStep", () => {
  const tasks = [
    task("one", "visa", [step("a")]),
    task("two", "visa", [step("b", { steps: [step("b1", { steps: [step("deep", { item })] })] })]),
  ];

  it("finds a step at any depth with its task", () => {
    const found = findStep(tasks, "deep");
    assert.equal(found?.task.id, "two");
    assert.equal(found?.step.id, "deep");
    assert.equal(findStep(tasks, "a")?.task.id, "one");
  });

  it("null for an id the checklist doesn't have", () => {
    assert.equal(findStep(tasks, "gone"), null);
    assert.equal(findStep([], "a"), null);
  });
});
