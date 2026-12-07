import "server-only";
import { ownerRuleRequirement } from "@/shared/goals/targets";
import {
  paperDecisionIssue,
  type attemptStatuses,
  type DecideCode,
  type DecideResult,
  type ParsedPaperReviewInput,
  type PaperStatus,
  type reviewStatuses,
  type ReviewPaper,
} from "@/features/students/types/review";
import type { WorkflowStatus } from "./checklist-status";
import type {
  AttemptState,
  DecideWrite,
  PaperStepState,
  ReviewAt,
} from "./evidence-review-tx";
import type { PaperAttempt } from "./plan-confirmation-papers";

// Paper-scope review rules (08.3), pure: a paper's derived status, when a stage is complete, when
// an attempt closes, the decision rules 1–4, and the read's paper list. The carry-over
// (plan-confirmation-papers.ts) uses the same rules. Feature doc 08.3 "Decide".

type AttemptStatus = (typeof attemptStatuses)[number];
type ReviewStatus = (typeof reviewStatuses)[number];

/** One attempt as the rules read it: the codes it holds, its decisions (its originals' first). */
export type PaperHistory = {
  id: string;
  attempt: number;
  status: AttemptStatus;
  papers: readonly string[];
  reviews: readonly { paperCode: string | null; status: ReviewStatus }[];
};

/**
 * task_papers.requirement as a stage sees it (mobile paperRequirement): only `required` blocks;
 * `pending_decision` acts as optional; `not_required` (or anything unknown) is not in the stage.
 */
export function stageRequirement(
  r: string,
  config: unknown,
): "required" | "optional" | null {
  if (r === "required") return "required";
  // 09.0 (Security B4): an owner-rule paper (config.requiredWhenAccountOwner, parent support) is
  // decided at each send (required / not_required, saved by the mobile send); before any send it
  // is not part of the stage.
  if (r === "pending_decision" && ownerRuleRequirement(config, null) !== null) return null;
  if (r === "optional" || r === "pending_decision") return "optional";
  return null;
}

/**
 * A paper's status on its stage (mobile 08.2 rule, staff side: every review counts): Checking
 * when the open attempt holds it undecided; else its latest decision over the attempts in order;
 * else To do.
 */
export function paperStatusOf(
  code: string,
  attempts: readonly Omit<PaperHistory, "id">[],
): PaperStatus {
  const ordered = [...attempts].sort((a, b) => a.attempt - b.attempt);
  const open = ordered.find((a) => a.status === "submitted");
  if (
    open?.papers.includes(code) &&
    !open.reviews.some((r) => r.paperCode === code)
  )
    return "checking";
  let status: PaperStatus = "to_do";
  for (const a of ordered)
    for (const r of a.reviews) if (r.paperCode === code) status = r.status;
  return status;
}

/** Rule 2's stage test: the stage has required papers and every one is Approved. */
export function stageComplete(
  papers: readonly { code: string; requirement: string; config?: unknown }[],
  attempts: readonly Omit<PaperHistory, "id">[],
): boolean {
  const required = papers.filter(
    (p) => stageRequirement(p.requirement, p.config) === "required",
  );
  return (
    required.length > 0 &&
    required.every((p) => paperStatusOf(p.code, attempts) === "approved")
  );
}

/**
 * Rule 2's attempt test: an open attempt with every paper decided closes approved when each
 * paper's latest decision in it is approved, else changes_requested. Others keep their status.
 */
export function closedStatus(a: Omit<PaperHistory, "id">): AttemptStatus {
  if (a.status !== "submitted") return a.status;
  const latest = new Map<string, ReviewStatus>();
  for (const r of a.reviews) if (r.paperCode) latest.set(r.paperCode, r.status);
  if (a.papers.some((p) => !latest.has(p))) return "submitted";
  return a.papers.every((p) => latest.get(p) === "approved")
    ? "approved"
    : "changes_requested";
}

/** A PAPER_ATTEMPTS row as the rules read it. */
export const historyOf = (a: PaperAttempt): PaperHistory => ({
  id: a.id,
  attempt: a.attempt,
  status: a.status,
  papers: [
    ...new Set(a.files.flatMap((f) => (f.paperCode ? [f.paperCode] : []))),
  ],
  reviews: a.reviews,
});

/**
 * The attempt and step statuses after `code` got `decision` on attempt `id` (rules 1–3); null is
 * unchanged. Open attempt: nothing until it closes (closedStatus); then the step is completed by
 * stageComplete, else changes_requested. Closed attempt (a reopen): with another attempt open, the
 * review only (the student reads attempt statuses unfiltered; that attempt's close reads the
 * derived statuses); else an approved attempt and the step move to changes_requested.
 */
export function paperOutcome(
  attempts: readonly PaperHistory[],
  id: string,
  code: string,
  decision: ReviewStatus,
  papers: readonly { code: string; requirement: string; config?: unknown }[],
  stepStatus: WorkflowStatus,
): Pick<DecideWrite, "attemptStatus" | "stepStatus"> {
  const after = attempts.map((a) =>
    a.id === id
      ? { ...a, reviews: [...a.reviews, { paperCode: code, status: decision }] }
      : a,
  );
  const target = after.find((a) => a.id === id);
  if (!target) throw new Error("paperOutcome: unknown attempt");
  const moveStep = (to: WorkflowStatus) => (to === stepStatus ? null : to);

  if (target.status !== "submitted") {
    if (after.some((a) => a.status === "submitted"))
      return { attemptStatus: null, stepStatus: null };
    return {
      attemptStatus: target.status === "approved" ? "changes_requested" : null,
      stepStatus: moveStep("changes_requested"),
    };
  }
  const attemptStatus = closedStatus(target);
  if (attemptStatus === "submitted")
    return { attemptStatus: null, stepStatus: null };
  const closed = after.map((a) =>
    a.id === id ? { ...a, status: attemptStatus } : a,
  );
  return {
    attemptStatus,
    stepStatus: moveStep(
      stageComplete(papers, closed) ? "completed" : "changes_requested",
    ),
  };
}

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
  const issue = paperDecisionIssue(input, attempt.reasonIds);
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

/** The read's attempt shape this module needs. */
type ReadAttempt = Pick<PaperHistory, "id" | "attempt" | "status" | "papers"> & {
  reviews: readonly {
    paperCode: string | null;
    status: ReviewStatus;
    carried: boolean;
  }[];
};
type ReadPaper = {
  id: string;
  code: string;
  requirement: string;
  config?: {
    title?: { en?: string | null; mm?: string | null } | null;
    group?: string | null;
    order?: number | null;
    slots?: ("front" | "back")[] | null;
  } | null;
};

/** The read's papers (not_required hidden), each with its derived status and decision target. */
export function papersOf(
  rows: readonly ReadPaper[],
  attempts: readonly ReadAttempt[],
): ReviewPaper[] {
  return rows.flatMap((row) => {
    const requirement = stageRequirement(row.requirement, row.config);
    if (!requirement) return [];
    const holding = attempts.filter((a) => a.papers.includes(row.code));
    const newest = holding.reduce<ReadAttempt | null>(
      (n, a) => (n && n.attempt > a.attempt ? n : a),
      null,
    );
    const en = row.config?.title?.en || row.code;
    return [
      {
        id: row.id,
        code: row.code,
        title: { en, mm: row.config?.title?.mm || en },
        requirement,
        group: row.config?.group ?? null,
        order: row.config?.order ?? null,
        slots: row.config?.slots ?? [],
        status: paperStatusOf(row.code, attempts),
        versions: holding.length,
        reusedFrom: null,
        tooOld: null,
        issueDate: null,
        target: newest && {
          submissionId: newest.id,
          attempt: newest.attempt,
          expectedPaperCount: newest.reviews.filter(
            (r) => !r.carried && r.paperCode === row.code,
          ).length,
        },
      },
    ];
  });
}
