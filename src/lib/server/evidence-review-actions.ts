import "server-only";
import {
  checkIdOf,
  decisionIssue,
  paperReviewInputSchema,
  reasonsOf,
  reviewInputSchema,
  type DecideResult,
} from "@/features/students/types/review";
import {
  currentStageOf,
  laterStage,
  settle,
  type WorkflowStatus,
} from "./checklist-status";
import { reviewStepKeys, type GetStaff } from "./evidence-review";
import { alreadyDecided, fail, paperDecision } from "./evidence-review-papers";
import {
  dbDecideStore,
  type AttemptState,
  type DecideStore,
  type DecideTx,
  type DecideWrite,
  type LockedJourney,
} from "./evidence-review-tx";

// decideSubmission: one transaction under the journey lock. Attempt scope (07.2): Approve, Request
// fix, and Request a new copy (changes_requested on an approved attempt of a completed step).
// Paper scope (08.3, input with paperId): one paper's decision; the attempt and step change only
// when the attempt closes, or on a reopen (rules in evidence-review-papers.ts).

export {
  dbDecideStore,
  sqlDecideTx,
  type AttemptState,
  type DecideStore,
  type DecideTx,
  type DecideWrite,
  type LockedJourney,
  type PaperStepState,
  type ReviewAt,
} from "./evidence-review-tx";
export { paperOutcome } from "./evidence-review-papers";

/** Only the rows whose status changed, the decided step left out (it is written on its own). */
function changed<R extends { id: string; status: WorkflowStatus }>(
  was: R[],
  now: R[],
  stepId: string,
) {
  return now
    .filter((r, i) => r.status !== was[i].status && r.id !== stepId)
    .map(({ id, status }) => ({ id, status }));
}

/** The checklist after the decided step moves to `stepStatus`: roll-up, unlocks, current stage. */
async function settleStep(
  tx: DecideTx,
  journey: LockedJourney,
  checklistId: string,
  stepId: string,
  stepStatus: WorkflowStatus | null,
): Promise<Pick<DecideWrite, "tasks" | "steps" | "currentStage">> {
  if (!stepStatus) return { tasks: [], steps: [], currentStage: null };
  const done = stepStatus === "completed";
  const before = await tx.checklist(checklistId);
  const decided = {
    ...before,
    steps: before.steps.map((s) =>
      s.id === stepId ? { ...s, status: stepStatus } : s,
    ),
  };
  const after = settle(decided, stepId, { unlock: done });
  return {
    tasks: changed(before.tasks, after.tasks, stepId),
    steps: changed(before.steps, after.steps, stepId),
    currentStage: done
      ? laterStage(journey.currentStage, currentStageOf(after.tasks))
      : null,
  };
}

/**
 * The shared preamble: the journey row lock first (rule 5: before anything is read or written),
 * then the attempt on that journey, a reviewable step, and the scope the input was written for.
 */
async function lockedAttempt(
  tx: DecideTx,
  input: { studentId: number; submissionId: string },
  scope: AttemptState["reviewScope"],
): Promise<DecideResult | { journey: LockedJourney; attempt: AttemptState }> {
  const journey = await tx.lockJourney(input.studentId);
  if (!journey) return fail("NOT_FOUND");
  const attempt = await tx.attempt(journey.journeyId, input.submissionId);
  if (!attempt || !reviewStepKeys.includes(attempt.stepKey))
    return fail("NOT_FOUND");
  if (attempt.reviewScope !== scope) return fail("PAPER_SCOPE_MISMATCH");
  return { journey, attempt };
}

/** The decision rules inside one transaction. `reviewerId` is the session user. */
export async function decide(
  raw: unknown,
  reviewerId: number,
  store: DecideStore,
): Promise<DecideResult> {
  if (typeof raw === "object" && raw !== null && "paperId" in raw)
    return decidePaper(raw, reviewerId, store);
  const parsed = reviewInputSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  return store.transact(async (tx): Promise<DecideResult> => {
    const locked = await lockedAttempt(tx, input, "attempt");
    if ("ok" in locked) return locked;
    const { journey, attempt } = locked;

    const next = input.expectedSequence + 1;
    if (attempt.reviewCount !== input.expectedSequence) {
      const made =
        attempt.reviewCount > input.expectedSequence
          ? await tx.reviewAt(attempt.id, next)
          : null;
      // A retry of the decision this reviewer already made (e.g. after a timeout) succeeds.
      if (
        made &&
        made.reviewerId === reviewerId &&
        made.status === input.decision
      )
        return { ok: true, reviewId: made.id, sequence: next };
      if (!attempt.active || !attempt.latest || !made)
        return fail("STALE_ATTEMPT");
      return alreadyDecided(made);
    }
    const checklistId = journey.activeChecklistId;
    if (!attempt.active || !attempt.latest || !checklistId)
      return fail("STALE_ATTEMPT");

    const reopen =
      attempt.status === "approved" && attempt.stepStatus === "completed";
    const allowed =
      attempt.status === "submitted" ||
      (input.decision === "changes_requested" && reopen);
    if (!allowed) return fail("STALE_ATTEMPT");

    const checkIds = Array.from({ length: attempt.checkCount }, (_, i) =>
      checkIdOf(i),
    );
    const issue = decisionIssue(input, checkIds);
    if (issue) return fail(issue);

    const approve = input.decision === "approved";
    const stepStatus: WorkflowStatus = approve
      ? "completed"
      : "changes_requested";
    const reviewId = await tx.write({
      journeyId: journey.journeyId,
      attempt,
      review: {
        sequence: next,
        paperId: null,
        status: input.decision,
        checks: input.checks,
        reasons: reasonsOf(input, checkIds),
        feedback: approve ? null : (input.feedback ?? null),
        staffNote: input.staffNote ?? null,
        reviewerId,
      },
      attemptStatus: input.decision,
      stepStatus,
      ...(await settleStep(tx, journey, checklistId, attempt.stepId, stepStatus)),
    });
    return { ok: true, reviewId, sequence: next };
  });
}

/** Paper scope (08.3 Decide rules 1–5) inside one transaction. */
async function decidePaper(
  raw: unknown,
  reviewerId: number,
  store: DecideStore,
): Promise<DecideResult> {
  const parsed = paperReviewInputSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  return store.transact(async (tx): Promise<DecideResult> => {
    const locked = await lockedAttempt(tx, input, "paper");
    if ("ok" in locked) return locked;
    const { journey, attempt } = locked;
    const plan = paperDecision({
      input,
      reviewerId,
      attempt,
      state: await tx.paperStep(attempt.stepId),
      own: await tx.paperReviews(attempt.id, input.paperId),
      activeChecklistId: journey.activeChecklistId,
    });
    if ("ok" in plan) return plan;
    const checklistId = journey.activeChecklistId;
    if (!checklistId) return fail("STALE_ATTEMPT");
    const sequence = attempt.reviewCount + 1;
    const reviewId = await tx.write({
      journeyId: journey.journeyId,
      attempt,
      review: { ...plan.review, sequence },
      attemptStatus: plan.attemptStatus,
      stepStatus: plan.stepStatus,
      ...(await settleStep(tx, journey, checklistId, attempt.stepId, plan.stepStatus)),
    });
    return { ok: true, reviewId, sequence };
  });
}

/** decideSubmission for the "use server" file: staff session first; reviewer = session user. */
export async function decideSubmission(
  input: unknown,
  {
    getStaff,
    store = dbDecideStore,
  }: { getStaff: GetStaff; store?: DecideStore },
): Promise<DecideResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  return decide(input, staff.userId, store);
}
