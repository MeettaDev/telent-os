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
  isDecidable,
  readableStepKeys,
  reviewDocumentOfStep,
} from "@/features/students/review-documents";
import { isLegalizedStage } from "@/shared/evidence/stage-status";
import { isProtectedKey } from "@/shared/steps/protected-keys";
import { bankFresh } from "@/shared/visa/reuse";
import {
  settle,
  type OutcomeOf,
  type WorkflowStatus,
} from "./checklist-status";
import { orderOf, stageAfter, stageWrite } from "./step-records";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent } from "./chat-events";
import { afterPush, storedForPush, type StudentPush } from "./student-push";
import { isStudentDeactivated } from "./student-active";
import type { GetStaff } from "./evidence-review";
import { closedStatus, historyOf, legalizedStage } from "./evidence-review-papers";
import {
  alreadyDecided,
  fail,
  paperDecision,
  type PaperPlan,
} from "./evidence-review-paper-decision";
import {
  deriveVisa,
  issueDateWindow,
  visaStepStatus,
  type VisaAttempt,
} from "./visa-papers";
import {
  dbDecideStore,
  type AttemptState,
  type DecideStore,
  type DecideTx,
  type DecideWrite,
  type LockedJourney,
  type PaperStepState,
} from "./evidence-review-tx";

/** A review row written in the transaction, as its 13.3 chat event (posted after the commit). */
type Written = { studentId: number; event: ChatEvent };
/**
 * What a decision hands to after the commit: its chat lines (always silent, 27.1) and the one student
 * row to push: the row this transaction inserted with the tick, or an own replay's stored row.
 */
export type DecideSink = { lines: Written[]; push: { studentId: number; notificationId: string } | null };

/** Collects the chat event of the review just written (inside the transaction, after the write). */
export async function collect(
  sink: DecideSink,
  tx: DecideTx,
  w: { reviewId: string; attemptId: string; paperId: string | null; status: string; actorId: number },
) {
  const facts = await tx.chatFacts(w.attemptId, w.paperId);
  if (!facts) return null;
  sink.lines.push({
    studentId: facts.studentId,
    event: {
      kind: w.status === "approved" ? "paper_approved" : "paper_fix_requested",
      reviewId: w.reviewId,
      attemptId: w.attemptId,
      title: facts.title,
      version: facts.version,
      actorId: w.actorId,
    },
  });
  return facts;
}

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

/** Steps an approval also completes, in the same task (09.0): the bank certificate with the upload. */
const approvalCompletesStep: Record<string, string> = {
  "bank-balance:upload": "bank-balance:certificate",
};

/**
 * The checklist after the decided step moves to `stepStatus`: an approval's companion step
 * (approvalCompletesStep), then roll-up, unlocks (outcome prerequisites read the journey's latest
 * records) and current stage.
 */
export async function settleStep(
  tx: DecideTx,
  journey: LockedJourney,
  checklistId: string,
  stepId: string,
  stepStatus: WorkflowStatus | null,
): Promise<Pick<DecideWrite, "tasks" | "steps" | "currentStage">> {
  if (!stepStatus) return { tasks: [], steps: [], currentStage: null };
  const done = stepStatus === "completed";
  const before = await tx.checklist(checklistId);
  const decidedStep = before.steps.find((s) => s.id === stepId);
  const companion =
    done && decidedStep
      ? before.steps.find(
          (s) =>
            s.taskId === decidedStep.taskId &&
            s.key === approvalCompletesStep[decidedStep.key],
        )
      : undefined;
  const decided = {
    ...before,
    steps: before.steps.map((s) =>
      s.id === stepId || s.id === companion?.id
        ? { ...s, status: s.id === stepId ? stepStatus : ("completed" as const) }
        : s,
    ),
  };
  const outcomeOf: OutcomeOf = await tx.outcomes(journey.journeyId, checklistId);
  const settled = companion
    ? settle(decided, companion.id, { unlock: true, outcomeOf })
    : decided;
  let after = settle(settled, stepId, { unlock: done, outcomeOf });
  // 08.4: a Legalized stage this unlocks takes the stage rule over its (carried) papers; a
  // completed one settles again so the next stage opens.
  const opened = new Set<string>();
  for (;;) {
    const next = after.steps.find(
      (s) =>
        isLegalizedStage(s.key) &&
        s.status === "current" &&
        !opened.has(s.id) &&
        before.steps.find((b) => b.id === s.id)?.status === "locked",
    );
    if (!next) break;
    opened.add(next.id);
    const { papers, attempts } = await tx.paperStep(next.id);
    const status = legalizedStage(papers, attempts.map(historyOf));
    if (status === "current" || status === "locked") continue;
    after = settle(
      { ...after, steps: after.steps.map((s) => (s.id === next.id ? { ...s, status } : s)) },
      next.id,
      { unlock: status === "completed", outcomeOf },
    );
  }
  return {
    tasks: changed(before.tasks, after.tasks, stepId),
    steps: changed(before.steps, after.steps, stepId),
    currentStage: done
      ? stageWrite(journey, stageAfter(journey, after, orderOf(before), checklistId), orderOf(before))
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
  if (!attempt) return fail("NOT_FOUND");
  // 35.4: a staff-added upload step has its own review page ("item-<stepKey>") and is decided here.
  const staffUpload = !isProtectedKey(attempt.stepKey) && attempt.stepKind === "upload";
  if (!staffUpload) {
    if (!readableStepKeys.includes(attempt.stepKey)) return fail("NOT_FOUND");
    const document = reviewDocumentOfStep(attempt.stepKey);
    if (!document || !isDecidable(document)) return fail("NOT_REVIEWABLE");
  }
  // Its page is attempt scope only (security N1): no paper decisions on a staff-added upload.
  if (staffUpload && scope !== "attempt") return fail("NOT_REVIEWABLE");
  if (attempt.reviewScope !== scope) return fail("PAPER_SCOPE_MISMATCH");
  return { journey, attempt };
}

/** The decision rules inside one transaction. `reviewerId` is the session user. */
export async function decide(
  raw: unknown,
  reviewerId: number,
  store: DecideStore,
  sink: DecideSink = { lines: [], push: null },
): Promise<DecideResult> {
  if (typeof raw === "object" && raw !== null && "paperId" in raw)
    return decidePaper(raw, reviewerId, store, sink);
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
      ) {
        // 19.3: re-post its line (same id), only while it is still the newest state: no later
        // review, the attempt still active and the step's latest. 27.1: its stored row again (the
        // sender pushes it only when the original was ticked, never by the retry's tick).
        if (attempt.reviewCount === next && attempt.active && attempt.latest) {
          const facts = await collect(sink, tx, {
            reviewId: made.id, attemptId: attempt.id, paperId: null, status: made.status, actorId: reviewerId,
          });
          const stored = facts ? await storedForPush(() => tx.notificationId(attempt.id, `review-${made.id}`)) : null;
          if (facts && stored) sink.push = { studentId: facts.studentId, notificationId: stored };
        }
        return { ok: true, reviewId: made.id, sequence: next };
      }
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
    if (input.decision === "changes_requested" && reopen) {
      const guard = await reopenGuard(tx, journey.journeyId, checklistId, attempt.stepKey);
      if (guard) return fail(guard);
    }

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
        notifyStudent: input.notifyStudent,
      },
      attemptStatus: input.decision,
      stepStatus,
      ...(await settleStep(tx, journey, checklistId, attempt.stepId, stepStatus)),
      issuedOn: null,
    });
    const facts = await collect(sink, tx, {
      reviewId, attemptId: attempt.id, paperId: null, status: input.decision, actorId: reviewerId,
    });
    // 19.1: the student's row, in this transaction. 27.1: pushed when this call inserted it (the sender checks notified).
    if (facts) {
      const id = await tx.notify({
        attemptId: attempt.id,
        eventCode: approve ? "review_approved" : "review_fix",
        actorId: reviewerId,
        notified: input.notifyStudent,
        dedupeKey: `review-${reviewId}`,
        payload: {
          reviewId,
          title: facts.title,
          attempt: facts.version,
          ...(approve ? {} : { reasonIds: reasonsOf(input, checkIds) }),
        },
      });
      if (id) sink.push = { studentId: facts.studentId, notificationId: id };
    }
    return { ok: true, reviewId, sequence: next };
  });
}

/** Paper scope (08.3 Decide rules 1–5) inside one transaction. */
async function decidePaper(
  raw: unknown,
  reviewerId: number,
  store: DecideStore,
  sink: DecideSink,
): Promise<DecideResult> {
  const parsed = paperReviewInputSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  return store.transact(async (tx): Promise<DecideResult> => {
    const locked = await lockedAttempt(tx, input, "paper");
    if ("ok" in locked) return locked;
    const { journey, attempt } = locked;
    const state = await tx.paperStep(attempt.stepId);
    const plan = paperDecision({
      input,
      reviewerId,
      attempt,
      state,
      own: await tx.paperReviews(attempt.id, input.paperId),
      activeChecklistId: journey.activeChecklistId,
    });
    if ("ok" in plan) {
      // 19.3: a replay of the decision that closed the attempt (decide intent, the attempt's last
      // review, attempt now closed and still the step's latest) re-posts the close's lines. 27.1:
      // its stored papers_closed row again (the sender pushes it only when the close was ticked).
      if (
        plan.ok &&
        input.intent === "decide" &&
        plan.sequence === attempt.reviewCount &&
        attempt.status !== "submitted" &&
        attempt.latest
      ) {
        await closeLines(sink, tx, attempt.id, state, input.paperId, null);
        const found = await storedForPush(async () => {
          const step = await tx.chatFacts(attempt.id, null);
          const id = step && (await tx.notificationId(attempt.id, `attempt-${attempt.id}-close-${plan.sequence}`));
          return step && id ? { studentId: step.studentId, notificationId: id } : null;
        });
        if (found) sink.push = found;
      }
      return plan;
    }
    const checklistId = journey.activeChecklistId;
    if (!checklistId) return fail("STALE_ATTEMPT");
    const code = state.papers.find((p) => p.id === input.paperId)?.code ?? "";
    const visa = attempt.stepKey === "visa-papers";
    const attempts: VisaAttempt[] = state.attempts.map((a) => ({
      ...historyOf(a),
      submittedAt: a.submittedAt,
    }));
    const facts = visa
      ? await tx.visaFacts(
          { journeyId: journey.journeyId, checklistId, stepId: attempt.stepId },
          attempts,
        )
      : null;

    // One issue-date rule (09.0): approving a bank certificate needs its issue date.
    let issuedOn: DecideWrite["issuedOn"] = null;
    const needsDate =
      (attempt.stepKey === "bank-balance:upload" && code === "bank-certificate") ||
      (visa && code === "bank");
    if (needsDate && input.intent === "decide" && input.decision === "approved") {
      if (!input.issuedOn) return fail("ISSUE_DATE_REQUIRED");
      const today = tx.today();
      const { min, max } = issueDateWindow(today, null);
      if (input.issuedOn > max || input.issuedOn < min)
        return fail("ISSUE_DATE_INVALID");
      if (facts && !bankFresh(input.issuedOn, facts.anchor, today))
        return fail("EVIDENCE_TOO_OLD");
      // A file's issue date is set once (evidence_files_fixed): a different typed date is refused.
      const set = await tx.filesIssuedOn(attempt.id, input.paperId);
      if (set.some((d) => d !== input.issuedOn)) return fail("ISSUE_DATE_INVALID");
      issuedOn = { paperId: input.paperId, date: input.issuedOn };
    }

    const stepStatus = facts
      ? visaClose(plan, state.papers, attempts, attempt, code, input.intent, {
          ...facts,
          issuedOn: issuedOn
            ? { ...facts.issuedOn, [`${attempt.id}:${code}`]: issuedOn.date }
            : facts.issuedOn,
        })
      : plan.stepStatus;
    const sequence = attempt.reviewCount + 1;
    const reviewId = await tx.write({
      journeyId: journey.journeyId,
      attempt,
      review: { ...plan.review, sequence, notifyStudent: input.notifyStudent },
      attemptStatus: plan.attemptStatus,
      stepStatus,
      ...(await settleStep(tx, journey, checklistId, attempt.stepId, stepStatus)),
      issuedOn,
    });
    // Chat (B1): only the decision that closes the attempt posts, one line per paper of the
    // attempt from its final review on it (this one for the decided paper). A decision on an open
    // attempt and a reopen post nothing.
    // 19.1: one papers_closed row, notified when any paper's final review in the attempt was
    // ticked. 27.1: that row is pushed when this call inserted it (id taken in this transaction).
    if (input.intent === "decide" && plan.attemptStatus !== null) {
      const { finals, ticked } = await closeLines(sink, tx, attempt.id, state, input.paperId, {
        id: reviewId, status: plan.review.status, reviewerId, notifyStudent: input.notifyStudent,
      });
      const step = await tx.chatFacts(attempt.id, null);
      if (step) {
        const id = await tx.notify({
          attemptId: attempt.id,
          eventCode: "papers_closed",
          actorId: reviewerId,
          notified: ticked,
          dedupeKey: `attempt-${attempt.id}-close-${sequence}`,
          payload: {
            title: step.title,
            attempt: step.version,
            approved: finals.filter((f) => f.status === "approved").length,
            fix: finals.filter((f) => f.status !== "approved").length,
          },
        });
        if (id) sink.push = { studentId: step.studentId, notificationId: id };
      }
    }
    return { ok: true, reviewId, sequence };
  });
}

type FinalReview = { id: string; status: string; reviewerId: number; notifyStudent?: boolean };

/**
 * The close's chat lines: one per paper of the attempt from its final review (`decided` stands in
 * for the closing paper's review written in this transaction; null on a replay, read back).
 * `ticked`: any final review was ticked (the papers_closed row's notified).
 */
async function closeLines(
  sink: DecideSink,
  tx: DecideTx,
  attemptId: string,
  state: PaperStepState,
  closingPaperId: string,
  decided: FinalReview | null,
) {
  const sent = state.attempts.find((a) => a.id === attemptId);
  const codes = sent ? historyOf(sent).papers : [];
  const finals: (FinalReview & { paperId: string; notifyStudent: boolean })[] = [];
  for (const paper of state.papers.filter((p) => codes.includes(p.code))) {
    const last =
      paper.id === closingPaperId && decided
        ? decided
        : (await tx.paperReviews(attemptId, paper.id)).at(-1);
    if (last) finals.push({ ...last, paperId: paper.id, notifyStudent: last.notifyStudent ?? false });
  }
  const ticked = finals.some((f) => f.notifyStudent);
  for (const f of finals)
    await collect(sink, tx, { reviewId: f.id, attemptId, paperId: f.paperId, status: f.status, actorId: f.reviewerId });
  return { finals, ticked };
}

/**
 * Reopen guards (09.0): a writing piece can't get Request a new copy once the application is sent
 * (10.2), nor TB once visa papers has an attempt (11.2).
 */
async function reopenGuard(
  tx: DecideTx,
  journeyId: string,
  checklistId: string,
  stepKey: string,
): Promise<"RECORD_LOCKED" | "LATER_STEP_STARTED" | null> {
  if (
    (stepKey === "self-introduction" || stepKey === "study-plan") &&
    (await tx.hasRecord(journeyId, "application-submit", "application_sent"))
  )
    return "RECORD_LOCKED";
  if (stepKey === "tb-test" && (await tx.attemptCount(checklistId, "visa-papers")) > 0)
    return "LATER_STEP_STARTED";
  return null;
}

/**
 * visa-papers close (09.0): when a decision closes the attempt, the step status comes from the
 * derived papers (reuse and freshness included): all required Approved → completed, a required To
 * do → current. A reopen and an undecided attempt keep the 08 outcome.
 */
function visaClose(
  plan: PaperPlan,
  papers: readonly { id: string; code: string; requirement: string }[],
  attempts: readonly VisaAttempt[],
  attempt: AttemptState,
  code: string,
  intent: "decide" | "reopen",
  facts: Parameters<typeof deriveVisa>[2],
): WorkflowStatus | null {
  if (intent !== "decide" || plan.attemptStatus === null) return plan.stepStatus;
  const after = attempts.map((a) => {
    if (a.id !== attempt.id) return a;
    const decided = {
      ...a,
      reviews: [...a.reviews, { paperCode: code, status: plan.review.status }],
    };
    return { ...decided, status: closedStatus(decided) };
  });
  const status = visaStepStatus(papers, deriveVisa(papers, after, facts, false), after);
  return status === attempt.stepStatus ? null : status;
}

/**
 * decideSubmission for the "use server" file: staff session first; reviewer = session user. After
 * the transaction commits, the chat events (13.3; paper scope: only when the decision closes the
 * attempt, one per paper), all silent; then the student row's push is scheduled (27.1). 19.3: a
 * replay re-posts the same lines and pushes its stored row (sent only if it was ticked); a refusal posts none.
 */
export async function decideSubmission(
  input: unknown,
  {
    getStaff,
    store = dbDecideStore,
    postEvent = postChatEvent,
    push = afterPush,
  }: {
    getStaff: GetStaff;
    store?: DecideStore;
    postEvent?: typeof postChatEvent;
    /** 27.1: schedules the push of the row this decision inserted (or its own replay's); the sender checks notified. */
    push?: (p: StudentPush) => void;
  },
): Promise<DecideResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const sink: DecideSink = { lines: [], push: null };
  let result: DecideResult;
  try {
    result = await decide(input, staff.userId, store, sink);
  } catch (error) {
    // 16.1: thrown under the journey lock; the transaction rolled back, so nothing is posted.
    if (isStudentDeactivated(error)) return fail("STUDENT_DEACTIVATED");
    throw error;
  }
  // Each post has its own timeout and never throws.
  await Promise.all(sink.lines.map((w) => postEvent(w.studentId, w.event)));
  if (sink.push) push({ ...sink.push, actorId: staff.userId });
  return result;
}
