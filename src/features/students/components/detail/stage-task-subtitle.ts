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
