import type { ReviewAttempt, ReviewDecision, ReviewPaper, PaperStep } from "@/features/students/types/review";

/** How a paper shows in the rail: OK / Fix / new in the open attempt, else its standing from earlier ones. */
export type RailKind =
  | "ok"
  | "fix"
  | "new"
  | "approvedEarlier"
  | "reused"
  | "tooOld"
  | "notSent";

export function targetAttempt(
  step: PaperStep,
  paper: ReviewPaper,
): ReviewAttempt | undefined {
  return step.attempts.find((a) => a.id === paper.target?.submissionId);
}

/** The paper's newest review on an attempt. */
export function latestReview(
  attempt: ReviewAttempt | undefined,
  code: string,
): ReviewDecision | undefined {
  return attempt?.reviews.filter((r) => r.paperCode === code).at(-1);
}

export function railKind(step: PaperStep, paper: ReviewPaper): RailKind {
  // Visa papers approved from an earlier source are never decided here; a too-old bank paper is To do.
  if (paper.reusedFrom) return "reused";
  if (paper.tooOld) return "tooOld";
  const attempt = targetAttempt(step, paper);
  if (!attempt || !paper.target) return "notSent";
  const review = latestReview(attempt, paper.code);
  if (attempt.status === "submitted")
    return !review ? "new" : review.status === "approved" ? "ok" : "fix";
  // Closed attempt: the paper's own status decides (a reopen can mark a paper Fix on an approved attempt).
  if (paper.status === "approved")
    return attempt.id === step.attempts[0]?.id ? "ok" : "approvedEarlier";
  return paper.status === "changes_requested" ? "fix" : "new";
}

export const isOk = (kind: RailKind) =>
  kind === "ok" || kind === "approvedEarlier" || kind === "reused";

/** The paper's files in the newest attempt before its target that holds any, for Compare. */
export function previousUpload(
  step: PaperStep,
  paper: ReviewPaper,
): { attempt: ReviewAttempt; files: ReviewAttempt["files"] } | null {
  const index = step.attempts.findIndex((a) => a.id === paper.target?.submissionId);
  if (index < 0) return null;
  for (const attempt of step.attempts.slice(index + 1)) {
    const files = attempt.files.filter((f) => f.paperCode === paper.code);
    if (files.length > 0) return { attempt, files };
  }
  return null;
}

/** The paper to show first: one still to decide, else one to fix, else the first. */
export function firstPaper(step: PaperStep) {
  return (
    step.papers.find((paper) => railKind(step, paper) === "new") ??
    step.papers.find((paper) => railKind(step, paper) === "fix") ??
    step.papers[0]
  );
}

/** 36.3: the Visa bank paper to do or fix with no upload block and no anchor yet: why staff can't upload it. */
export function noUploadReason(
  documentId: string,
  stepStatus: PaperStep["status"],
  paper: Pick<ReviewPaper, "code" | "status" | "issueDate"> & { upload?: unknown },
): "noAnchor" | null {
  const open = stepStatus === "current" || stepStatus === "changes_requested";
  const todo = paper.status === "to_do" || paper.status === "changes_requested";
  return documentId === "visa-papers" && paper.code === "bank" && open && todo && !paper.upload && paper.issueDate?.anchor === null
    ? "noAnchor"
    : null;
}
