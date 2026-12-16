import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChecklistStep, ChecklistTask } from "@/features/students/types/checklist";

import { stepActions } from "./step-actions";

const bank = (task: string, plan: string, save: string) => {
  const steps = [
    { stepKey: "bank-balance:plan", status: plan },
    { stepKey: "bank-balance:save", status: save },
  ] as ChecklistStep[];
  return { task: { status: task, steps } as ChecklistTask, save: steps[1] };
};

test("Add report: from Plan done until the bank task completes, whatever Save's status (same as the app)", () => {
  for (const save of ["current", "completed"]) {
    const { task, save: step } = bank("current", "completed", save);
    assert.deepEqual(stepActions(task, step, null), ["addReport"]);
  }
  const before = bank("current", "current", "locked");
  assert.deepEqual(stepActions(before.task, before.save, null), []);
  const done = bank("completed", "completed", "completed");
  assert.deepEqual(stepActions(done.task, done.save, null), []);
});
