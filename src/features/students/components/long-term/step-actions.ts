import type { TopikGoals } from "@/features/students/components/detail/long-term/types";
import type { ChecklistStep, ChecklistTask } from "@/features/students/types/checklist";

export type ActionName =
  | "markStudy"
  | "held"
  | "register"
  | "changeSession"
  | "markTest"
  | "recordScore"
  | "retake"
  | "confirmPlan"
  | "addReport"
  | "confirmHold"
  | "uploadCertificate"
  | "uploadBank";

/** The buttons on a step: only the current one has any (Change session sits on a done Register while the test waits;
 * Add report stays on Save from Plan done until the task completes, as in the app). */
export function stepActions(
  task: ChecklistTask,
  step: ChecklistStep,
  topik: TopikGoals | null,
): ActionName[] {
  const status = (key: string) => task.steps.find((s) => s.stepKey === key)?.status;
  switch (step.stepKey) {
    case "topik:study":
      return step.status === "current" ? (topik?.canHold ? ["markStudy", "held"] : ["markStudy"]) : [];
    case "topik:register":
      if (step.status === "current") return ["register"];
      return step.status === "completed" && status("topik:test") === "current" && topik?.session
        ? ["changeSession"]
        : [];
    case "topik:test":
      return step.status === "current" ? (topik?.canRetake ? ["markTest", "retake"] : ["markTest"]) : [];
    case "topik:score":
      return step.status === "current" ? (topik?.canRetake ? ["recordScore", "retake"] : ["recordScore"]) : [];
    case "topik:upload": {
      // Upload: current, changes_requested, or a waiting student send (asks first).
      const open = step.status === "current" || step.status === "changes_requested" || step.status === "submitted";
      const retake = topik?.canRetake && (step.status === "current" || step.status === "changes_requested");
      return [...(open ? ["uploadCertificate" as const] : []), ...(retake ? ["retake" as const] : [])];
    }
    case "bank-balance:plan":
      return step.status === "current" ? ["confirmPlan"] : [];
    case "bank-balance:save":
      return status("bank-balance:plan") === "completed" && task.status !== "completed" ? ["addReport"] : [];
    case "bank-balance:hold":
      return step.status === "current" ? ["confirmHold"] : [];
    case "bank-balance:upload":
      return step.status === "current" || step.status === "changes_requested" || step.status === "submitted"
        ? ["uploadBank"]
        : [];
    default:
      return [];
  }
}
