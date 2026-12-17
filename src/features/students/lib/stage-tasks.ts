import type {
  ChecklistStep,
  ChecklistTask,
  WorkflowStatus,
} from "../types/checklist";
import { reviewDocumentOfStep, taskRowDocuments } from "../review-documents";

// The stage card on the student detail page (feature doc 02.5): one stage's checklist tasks,
// grouped by who has to act. Pure, so it is tested without the UI.

export const taskGroups = [
  "checking",
  "todo",
  "longTerm",
  "later",
  "done",
] as const;
export type TaskGroup = (typeof taskGroups)[number];

export type StageTaskStep = {
  id: string;
  title: ChecklistStep["content"]["title"];
  status: WorkflowStatus;
};

export type StageTaskRow = {
  id: string;
  title: ChecklistTask["content"]["title"];
  status: WorkflowStatus;
  dueAt: string | null;
  /** Top-level steps completed, and how many there are. */
  stepsDone: number;
  stepsTotal: number;
  /** Top-level steps, for the long-term progress bar. */
  steps: StageTaskStep[];
};

export type StageTaskGroup = { group: TaskGroup; rows: StageTaskRow[] };

/** Any step, at any depth, that is a goal check-in (09.0: external milestones are not long-term). */
export function hasLongTermStep(steps: ChecklistStep[]): boolean {
  return steps.some(
    (step) => step.kind === "goal_check_in" || hasLongTermStep(step.steps),
  );
}

/** TOPIK and Bank balance are long-term whatever their steps: matched by the task key, exact or a `-` suffix. */
const longTermKeys = ["topik", "bank-balance"];
const isLongTermKey = (taskKey: string) =>
  longTermKeys.some((key) => taskKey === key || taskKey.startsWith(key + "-"));

/** Staff-added steps (they carry `item`, 35.4) at any depth. */
const staffItemSteps = (steps: ChecklistStep[]): ChecklistStep[] =>
  steps.flatMap((step) => [...(step.item ? [step] : []), ...staffItemSteps(step.steps)]);

/**
 * What a task row shows (35.5): a staff-added item (every top-level step is staff-added, one staff step in all)
 * reads as that step's status, as the app does, since its task stays "current" while no step is required.
 * A built-in task, even one with a staff-added sub-step, keeps its own status.
 */
export function taskStatus(task: ChecklistTask): WorkflowStatus {
  const items = staffItemSteps(task.steps);
  return items.length === 1 && task.steps.every((step) => step.item)
    ? items[0].status
    : task.status;
}

/**
 * completed: Done. locked: Later. Otherwise Long-term when the task is TOPIK or Bank balance or any
 * step is a goal check-in (Long-term wins over Checking and To do; Application and Visa are not
 * Long-term, 09.0), else
 * submitted: Checking, current or changes_requested: To do.
 */
export function taskGroup(task: ChecklistTask): TaskGroup {
  const status = taskStatus(task);
  switch (status) {
    case "completed":
      return "done";
    case "locked":
      return "later";
    case "submitted":
    case "current":
    case "changes_requested":
      if (isLongTermKey(task.taskKey) || hasLongTermStep(task.steps))
        return "longTerm";
      // A multi-stage task stays current while one of its steps is with staff.
      return status === "submitted" ||
        task.latestAttempt?.status === "submitted"
        ? "checking"
        : "todo";
  }
}

/** 27.2: the one To do rule for Remind (the pill and the remindTask action): To do with no attempt yet. */
export const canRemind = (task: ChecklistTask): boolean =>
  taskGroup(task) === "todo" && task.latestAttempt === null;

/** 38.1: the journey's current stage and the checklist's stage order (`checklist.stages` keys). */
export type JourneyStage = { currentStage: string; order: readonly string[] };

const remindKinds: readonly ChecklistStep["kind"][] = ["upload", "confirmation", "choice", "checklist", "task"];
const hasStep = (steps: ChecklistStep[], id: string): boolean =>
  steps.some((s) => s.id === id || hasStep(s.steps, id));

/**
 * 38.1: the one Remind-per-step rule (the step rows and remindTask with a stepId). A top-level step of the
 * task or a staff item at any depth, in a stage at or before the current one (a later staff item may be
 * stored current while the app shows "Coming up"), the student's open turn, and a key the target CHECK fits.
 */
export function canRemindStep(journey: JourneyStage, task: ChecklistTask, step: ChecklistStep): boolean {
  const stageAt = journey.order.indexOf(task.stage);
  return (
    (task.steps.some((s) => s.id === step.id) || (!!step.item && hasStep(task.steps, step.id))) &&
    stageAt !== -1 &&
    stageAt <= journey.order.indexOf(journey.currentStage) &&
    task.status !== "locked" &&
    task.status !== "completed" &&
    step.actor === "student" &&
    openStatus(step.status) &&
    remindKinds.includes(step.kind) &&
    !step.opensOn &&
    step.stepKey.length <= 64
  );
}

/** 36.1 Q7: the review pages staff can upload on from a task row (the others have their own card or step). */
const uploadDocuments: readonly string[] = ["passport", "photo-x2", "application-form", "topik", "tb-test"];

const openStatus = (status: WorkflowStatus) => status === "current" || status === "changes_requested";

function findOpenUpload(steps: ChecklistStep[], rowDocs: readonly string[]): string | null {
  for (const step of steps) {
    const doc = openStatus(step.status) ? reviewDocumentOfStep(step.stepKey) : null;
    if (doc && uploadDocuments.includes(doc) && rowDocs.includes(doc)) return doc;
    const inner = findOpenUpload(step.steps, rowDocs);
    if (inner) return inner;
  }
  return null;
}

/** 36.1 Q7: the review page of an in-scope upload step that is current or changes_requested (Open review shows with no attempt yet). */
export const openUploadDocument = (task: ChecklistTask): string | null =>
  findOpenUpload(task.steps, taskRowDocuments(task.taskKey));

export type Action = "openReview" | "view" | "skip" | "undoSkip";

/** The action pills: Open review (latest attempt not approved), View (approved), Skip or Undo skip (28.1, long-term, not completed; beside a review pill). 38.1: Remind lives on the step rows, not here. */
export function actionsFor(task: ChecklistTask | undefined, readOnly: boolean): Action[] {
  const attempt = task?.latestAttempt ?? null;
  const pills: Action[] = [];
  if (attempt) pills.push(attempt.status === "approved" ? "view" : "openReview");
  else if (task && openUploadDocument(task)) pills.push("openReview");
  // skip is null outside long-term tasks; staff-side, so a deactivated student gets none.
  if (task?.skip && task.status !== "completed" && !readOnly)
    pills.push(task.skip.skipped ? "undoSkip" : "skip");
  return pills;
}

/** The selected stage's tasks as ordered, non-empty groups. */
export function groupStageTasks(
  tasks: ChecklistTask[],
  stage: string,
): StageTaskGroup[] {
  const groups = new Map<TaskGroup, StageTaskRow[]>();
  for (const task of tasks) {
    if (task.stage !== stage) continue;
    const group = taskGroup(task);
    const rows = groups.get(group) ?? [];
    rows.push({
      id: task.id,
      title: task.content.title,
      status: taskStatus(task),
      dueAt: task.dueAt,
      stepsDone: task.steps.filter((step) => step.status === "completed")
        .length,
      stepsTotal: task.steps.length,
      steps: task.steps.map((step) => ({
        id: step.id,
        title: step.content.title,
        status: step.status,
      })),
    });
    groups.set(group, rows);
  }
  return taskGroups.flatMap((group) => {
    const rows = groups.get(group);
    return rows ? [{ group, rows }] : [];
  });
}

/** Each stage's latest task due date (ISO strings compare in time order); stages without one are absent. */
export function stageDueDates(
  tasks: ChecklistTask[],
): Partial<Record<string, string>> {
  const latest: Partial<Record<string, string>> = {};
  for (const task of tasks) {
    if (!task.dueAt) continue;
    const current = latest[task.stage];
    if (!current || Date.parse(task.dueAt) > Date.parse(current))
      latest[task.stage] = task.dueAt;
  }
  return latest;
}
