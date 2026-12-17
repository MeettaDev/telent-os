import type { ChecklistStep, ChecklistTask, WorkflowStatus } from "@/features/students/types/checklist";

// What a stage's steps card lists (feature doc 38.1): the student's own checklist, so every step of
// the visa type's template shows, not only the five the cards know. Pure, so node --test covers it.

import type { StepState } from "./StepRow";
export type { StepState };

/** completed: done (check); current, submitted, changes_requested: current (blue number); locked: later (grey). */
export const stepState = (status: WorkflowStatus): StepState =>
  status === "completed" ? "done" : status === "locked" ? "later" : "current";

export type StepEntry = { task: ChecklistTask; step: ChecklistStep };

/** Staff-added steps (`item`, 35.4) at any depth. */
const staffSteps = (steps: ChecklistStep[]): ChecklistStep[] =>
  steps.flatMap((step) => [...(step.item ? [step] : []), ...staffSteps(step.steps)]);

/**
 * The stage's steps in checklist order: each task's top-level built-in steps first, then every
 * staff-added step at any depth (a staff step inside a built-in task too), as the doc's "numbered on".
 */
export function stageStepEntries(tasks: ChecklistTask[], stage: string): { builtIn: StepEntry[]; staff: StepEntry[] } {
  const inStage = tasks.filter((task) => task.stage === stage);
  return {
    builtIn: inStage.flatMap((task) => task.steps.filter((step) => !step.item).map((step) => ({ task, step }))),
    staff: inStage.flatMap((task) => staffSteps(task.steps).map((step) => ({ task, step }))),
  };
}

export type OrderedStep<R> = { kind: "known"; row: R; entry: StepEntry | null } | { kind: "generic"; entry: StepEntry };

/**
 * The card's rows: the checklist's built-in steps in order, a step the card has a rich row for (matched by
 * step id) keeps it, any other step is generic. No checklist yet: the rich rows as given, so the card
 * still shows while the checklist loads. A rich row whose step is not in the checklist is not shown.
 */
export function orderSteps<R extends { stepId: string }>(builtIn: StepEntry[] | null, rows: R[]): OrderedStep<R>[] {
  if (!builtIn) return rows.map((row) => ({ kind: "known", row, entry: null }));
  return builtIn.map((entry) => {
    const row = rows.find((r) => r.stepId === entry.step.id);
    return row ? { kind: "known", row, entry } : { kind: "generic", entry };
  });
}

/** The checklist's step by id, at any depth (Remind finds its step here, never from the card's own case). */
export function findStep(tasks: ChecklistTask[], stepId: string): StepEntry | null {
  const walk = (task: ChecklistTask, steps: ChecklistStep[]): StepEntry | null => {
    for (const step of steps) {
      if (step.id === stepId) return { task, step };
      const inner = walk(task, step.steps);
      if (inner) return inner;
    }
    return null;
  };
  for (const task of tasks) {
    const found = walk(task, task.steps);
    if (found) return found;
  }
  return null;
}
