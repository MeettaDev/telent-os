import type { ChecklistStep, LatestAttempt } from "@/features/students/types/checklist";

export type StageSubtitle =
  | "sent"
  | "sentBack"
  | "approved"
  | "notSent"
  | "progress";

const hasPapers = (steps: ChecklistStep[]): boolean =>
  steps.some((step) => step.papers.length > 0 || hasPapers(step.steps));

/**
 * Which line sits under a stage task's title. A reviewable attempt decides it. "Not sent yet" only
 * fits a current task whose steps ask the student for papers; any other current task (staff record
 * its steps, like the University application) reads as its step progress instead.
 */
export function stageSubtitle(input: {
  attempt: LatestAttempt | null;
  group: string;
  status: string;
  steps: ChecklistStep[];
}): StageSubtitle {
  const { attempt, group, status, steps } = input;
  if (attempt?.status === "submitted") return "sent";
  if (attempt?.status === "changes_requested") return "sentBack";
  if (attempt?.status === "approved" && group === "done") return "approved";
  return group === "todo" && status === "current" && hasPapers(steps)
    ? "notSent"
    : "progress";
}

/** The open work: each current step, or its current sub-steps when it has some (to any depth). */
const openSteps = (steps: ChecklistStep[]): ChecklistStep[] =>
  steps
    .filter((step) => step.status === "current")
    .flatMap((step) => {
      const open = openSteps(step.steps);
      return open.length > 0 ? open : [step];
    });

/**
 * Whose turn a current task is: Meetta's when every open step is one staff or the school acts on
 * (application sent, the school's result, the certificate), else the student's.
 */
export function staffTurn(steps: ChecklistStep[]): boolean {
  const open = openSteps(steps);
  return open.length > 0 && open.every((step) => step.actor !== "student");
}
