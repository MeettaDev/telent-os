import "server-only";
import { isLegalizedStage } from "@/shared/evidence/stage-status";
import {
  fixReasonChecks,
  paperChecksOf,
  paperDecisionIssue,
  type DecideCode,
  type DecideResult,
  type ParsedPaperReviewInput,
} from "@/features/students/types/review";
import { historyOf, paperOutcome, paperStatusOf } from "./evidence-review-papers";
import type {
  AttemptState,
  DecideWrite,
  PaperStepState,
  ReviewAt,
} from "./evidence-review-tx";

// Paper-scope decision rules (08.3 rules 1–4, 08.4 Legalized), pure, under the journey lock.
// Statuses come from evidence-review-papers.ts. Feature doc 08.3 "Decide", 08.4.

export const fail = (code: DecideCode): DecideResult => ({ ok: false, code });

export const alreadyDecided = (made: ReviewAt): DecideResult => ({
  ok: false,
  code: "ALREADY_DECIDED",
  decidedBy: {
    name: made.reviewerName,
    status: made.status,
    reviewedAt: made.reviewedAt,
  },
});

/** What a valid paper decision writes, before the checklist roll-up. */
export type PaperPlan = Pick<DecideWrite, "attemptStatus" | "stepStatus"> & {
  review: Omit<DecideWrite["review"], "sequence">;
};

/**
 * Rules 1–4 for one paper decision, under the journey lock. `own` is this paper's reviews on this
 * attempt only (carried decisions count for status, not for expectedPaperCount). Intent "decide"
 * needs the attempt open; "reopen" needs an approved paper on a closed attempt of an open stage.
 */
export function paperDecision({
  input,
  reviewerId,
  attempt,
  state,
  own,
  activeChecklistId,
}: {
  input: ParsedPaperReviewInput;
  reviewerId: number;
  attempt: AttemptState;
  state: PaperStepState;
  own: ReviewAt[];
  activeChecklistId: string | null;
}): DecideResult | PaperPlan {
  const attempts = state.attempts.map(historyOf);
  const paper = state.papers.find((p) => p.id === input.paperId);
  const mine = attempts.find((a) => a.id === attempt.id);
  if (!paper || !mine?.papers.includes(paper.code))
    return fail("PAPER_NOT_IN_ATTEMPT");
  const legalized = isLegalizedStage(attempt.stepKey);
  // 08.4 (security B1): a paper in an open attempt can't be reopened; decide it there.
  if (
    legalized &&
    input.intent === "reopen" &&
    attempts.some((a) => a.status === "submitted" && a.papers.includes(paper.code))
  )
    return fail("PAPER_CHECKING");
  // A decision goes to the newest attempt holding the paper.
  const target = attempts
    .filter((a) => a.papers.includes(paper.code))
    .reduce((a, b) => (b.attempt > a.attempt ? b : a));
  const current = attempt.active && activeChecklistId !== null && target.id === attempt.id;

  if (own.length !== input.expectedPaperCount) {
    const made = own[input.expectedPaperCount];
    // A retry of the decision this reviewer already made (e.g. after a timeout) succeeds.
    if (made && made.reviewerId === reviewerId && made.status === input.decision)
      return { ok: true, reviewId: made.id, sequence: made.sequence };
    return made && current ? alreadyDecided(made) : fail("STALE_ATTEMPT");
  }
  if (!current) return fail("STALE_ATTEMPT");
  // 39.1 (L8): the paper's own What we check (its task_papers row, read under the lock), else the stage's;
  // an unreadable list fails closed.
  const paperChecks = paperChecksOf(paper.config)?.map((c) => c.id);
  if (!paperChecks) return fail("INVALID");
  const issue = paperDecisionIssue(input, fixReasonChecks(paperChecks, attempt.reasonIds));
  if (issue) return fail(issue);

  if (input.intent === "decide" && attempt.status !== "submitted")
    return fail("STALE_ATTEMPT");
  if (input.intent === "reopen") {
    if (attempt.status === "submitted") return fail("STALE_ATTEMPT");
    if (attempt.stepStatus === "completed") return fail("STAGE_COMPLETED");
    if (
      input.decision !== "changes_requested" ||
      paperStatusOf(paper.code, attempts) !== "approved"
    )
      return fail("STALE_ATTEMPT");
  }

  const approve = input.decision === "approved";
  return {
    ...paperOutcome(
      attempts,
      attempt.id,
      paper.code,
      input.decision,
      state.papers,
      attempt.stepStatus,
      legalized,
    ),
    review: {
      paperId: paper.id,
      status: input.decision,
      checks: {},
      reasons: approve ? [] : input.reasons,
      feedback: approve ? null : (input.feedback ?? null),
      staffNote: input.staffNote ?? null,
      reviewerId,
    },
  };
}
