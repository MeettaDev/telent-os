import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChecklistStep, ChecklistTask, WorkflowStatus } from "../types/checklist";
import { groupStageTasks, taskGroup, taskStatus } from "./stage-tasks";

const text = (en: string) => ({ en, mm: "" });
const item = { latestRecordId: null, appointment: null, doneOn: null, latestAttempt: null };
const step = (id: string, status: WorkflowStatus, staff: boolean, steps: ChecklistStep[] = []): ChecklistStep => ({
  id,
  stepKey: id,
  kind: "confirmation",
  actor: "student",
  status,
  dueAt: null,
  completedAt: null,
  content: { title: text(id) },
  papers: [],
  opensOn: null,
  item: staff ? item : null,
  steps,
});
const task = (id: string, status: WorkflowStatus, steps: ChecklistStep[]): ChecklistTask => ({
  id,
  taskKey: id,
  stage: "stage-uat-35",
  status,
  dueAt: null,
  completedAt: null,
  content: { title: text(id) },
  steps,
  latestAttempt: null,
  skip: null,
});

describe("taskStatus (35.5)", () => {
  it("a staff item with one step shows that step's status, not the stuck task status", () => {
    const row = task("confirm", "current", [step("s", "completed", true)]);
    assert.equal(taskStatus(row), "completed");
    assert.equal(taskGroup(row), "done");
    assert.equal(groupStageTasks([row], "stage-uat-35")[0].rows[0].status, "completed");
  });

  it("a staff item with sub-items, or a built-in task, keeps the task's own status", () => {
    const sub = task("many", "current", [step("a", "completed", true, [step("b", "completed", true)])]);
    assert.equal(taskStatus(sub), "current");
    const builtIn = task("passport-copy", "current", [step("p", "completed", false)]);
    assert.equal(taskStatus(builtIn), "current");
    // A built-in task with one staff-added sub-step is not an item.
    const mixed = task("photo", "current", [step("p", "current", false, [step("x", "completed", true)])]);
    assert.equal(taskStatus(mixed), "current");
  });
});
