import "server-only";
import { stageSchema } from "@/features/task-templates/schemas";

// Checklist status rules shared by the 05.1 plan confirm (initial statuses, current stage) and the
// 07.2 review decision (task roll-up, unlocks, current stage).

export type Stage = (typeof stageSchema.options)[number];
export type WorkflowStatus =
  "locked" | "current" | "submitted" | "changes_requested" | "completed";

/** A prerequisite is met when its key is completed, or not in this checklist at all. */
export function prerequisitesMet(
  prerequisites: readonly { key: string }[],
  completed: ReadonlySet<string>,
  present: ReadonlySet<string>,
): boolean {
  return prerequisites.every(
    ({ key }) => completed.has(key) || !present.has(key),
  );
}

/**
 * The first stage, in journey_stage order, holding a required task that isn't completed;
 * `study` when there is none (06.2).
 */
export function currentStageOf(
  tasks: readonly { stage: Stage; required: boolean; status: string }[],
): Stage {
  const open = stageSchema.options.find((stage) =>
    tasks.some(
      (t) => t.stage === stage && t.required && t.status !== "completed",
    ),
  );
  return open ?? "study";
}

/** The later of two stages: current_stage never moves back. */
export const laterStage = (a: Stage, b: Stage): Stage =>
  stageSchema.options.indexOf(a) >= stageSchema.options.indexOf(b) ? a : b;

type Row = {
  id: string;
  key: string;
  required: boolean;
  completion: string;
  prerequisites: readonly { key: string }[];
  status: WorkflowStatus;
};
export type ChecklistTask = Row & { stage: Stage };
export type ChecklistStep = Row & { taskId: string; parentId: string | null };
export type Checklist = { tasks: ChecklistTask[]; steps: ChecklistStep[] };

/**
 * A "children" row's status from its required children: completed when all are completed;
 * submitted when all are completed or submitted, at least one submitted (07.1); else open
 * (locked stays locked). No required children: unchanged.
 */
function fromChildren(
  children: readonly Row[],
  current: WorkflowStatus,
): WorkflowStatus {
  const required = children.filter((c) => c.required);
  if (required.length === 0) return current;
  if (required.every((c) => c.status === "completed")) return "completed";
  if (
    required.every(
      (c) => c.status === "completed" || c.status === "submitted",
    ) &&
    required.some((c) => c.status === "submitted")
  )
    return "submitted";
  return current === "locked" ? "locked" : "current";
}

/**
 * After step `stepId` changed status: its "children" parent steps (bottom-up) and its task take
 * their status from their children. With `unlock`, then every locked task whose prerequisites
 * are met, and every locked step whose parent is open and whose prerequisites are met, becomes
 * current (the 05.1 initial-status rule). Returns a new checklist.
 */
export function settle(
  list: Checklist,
  stepId: string,
  { unlock }: { unlock: boolean },
): Checklist {
  const tasks = list.tasks.map((t) => ({ ...t }));
  const steps = list.steps.map((s) => ({ ...s }));
  const changed = steps.find((s) => s.id === stepId);
  if (!changed) throw new Error(`checklist.settle: unknown step ${stepId}`);

  for (let parentId = changed.parentId; parentId !== null;) {
    const parent = steps.find((s) => s.id === parentId);
    if (!parent) break;
    if (parent.completion === "children")
      parent.status = fromChildren(
        steps.filter((s) => s.parentId === parent.id),
        parent.status,
      );
    parentId = parent.parentId;
  }
  const owner = tasks.find((t) => t.id === changed.taskId);
  if (owner?.completion === "children")
    owner.status = fromChildren(
      steps.filter((s) => s.taskId === owner.id && s.parentId === null),
      owner.status,
    );

  if (unlock) {
    const present = new Set([...tasks, ...steps].map((r) => r.key));
    const completed = new Set(
      [...tasks, ...steps]
        .filter((r) => r.status === "completed")
        .map((r) => r.key),
    );
    const statusById = (id: string) =>
      (tasks.find((t) => t.id === id) ?? steps.find((s) => s.id === id))
        ?.status;
    let opened = true;
    while (opened) {
      opened = false;
      for (const r of [...tasks, ...steps]) {
        if (r.status !== "locked") continue;
        const parent =
          "taskId" in r ? statusById(r.parentId ?? r.taskId) : "current";
        if (
          parent === "locked" ||
          !prerequisitesMet(r.prerequisites, completed, present)
        )
          continue;
        r.status = "current";
        opened = true;
      }
    }
  }
  return { tasks, steps };
}
