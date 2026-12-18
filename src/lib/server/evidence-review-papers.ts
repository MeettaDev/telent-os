import "server-only";
import { z } from "zod";
import { paperStatus, stageStatus, type StageStatus } from "@/shared/evidence/stage-status";
import { ownerRuleRequirement } from "@/shared/goals/targets";
import type {
  attemptStatuses,
  PaperStatus,
  reviewStatuses,
  ReviewPaper,
} from "@/features/students/types/review";
import type { WorkflowStatus } from "./checklist-status";
import type { DecideWrite } from "./evidence-review-tx";
import type { PaperAttempt } from "./plan-confirmation-papers";

// Paper-scope status rules (08.3, 08.4 Legalized), pure: a paper's derived status, the stage
// rules, when an attempt closes, a decision's outcome, and the read's paper list. The decision
// rules are evidence-review-paper-decision.ts; the carry-over (plan-confirmation-papers.ts) uses
// these. Feature doc 08.3 "Decide", 08.4.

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
 * when an open attempt holds it undecided (08.4: a stage can have several open); else its latest
 * decision over the attempts in order; else To do.
 */
export function paperStatusOf(
  code: string,
  attempts: readonly Omit<PaperHistory, "id">[],
): PaperStatus {
  const ordered = [...attempts].sort((a, b) => a.attempt - b.attempt);
  if (
    ordered.some(
      (a) =>
        a.status === "submitted" &&
        a.papers.includes(code) &&
        !a.reviews.some((r) => r.paperCode === code),
    )
  )
    return "checking";
  let status: PaperStatus = "to_do";
  for (const a of ordered)
    for (const r of a.reviews) if (r.paperCode === code) status = r.status;
  return status;
}

/**
 * 08.4: the shared stage rule (not_required papers left out) over these attempts, each paper's
 * status by the shared paperStatus. The caller handles locked (rule 0).
 */
export function legalizedStage(
  papers: readonly { code: string; requirement: string; config?: unknown }[],
  attempts: readonly Omit<PaperHistory, "id">[],
): StageStatus {
  const shared = sharedAttempts(attempts);
  return stageStatus({
    previousCompleted: true,
    papers: papers.flatMap((p) => {
      const requirement = stageRequirement(p.requirement, p.config);
      return requirement
        ? [{ requirement, status: paperStatus(p.code, shared) }]
        : [];
    }),
  });
}

const sharedAttempts = (attempts: readonly Omit<PaperHistory, "id">[]) =>
  attempts.map((a) => ({
    attempt: a.attempt,
    status: a.status,
    papers: a.papers,
    paperReviews: a.reviews.flatMap((r) =>
      r.paperCode ? [{ paperCode: r.paperCode, status: r.status }] : [],
    ),
  }));

/** 36.3: a Legalized paper as the student sees it (shared paperStatus: Checking while any open attempt holds it). */
export const studentPaperStatus = (code: string, attempts: readonly Omit<PaperHistory, "id">[]) =>
  paperStatus(code, sharedAttempts(attempts));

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
 * The attempt and step statuses after `code` got `decision` on attempt `id`; null is unchanged.
 * Open attempt: nothing until it closes (closedStatus). Closed attempt (a reopen): an approved
 * attempt moves to changes_requested. Then the step:
 * - 08.4 Legalized (`legalized`): the shared stage rule (legalizedStage); a completed or locked
 *   stage is never moved.
 * - 08.3 (others): a close is completed by stageComplete, else changes_requested; a reopen is
 *   changes_requested, or the review only while another attempt is open (that close reads the
 *   derived statuses).
 */
export function paperOutcome(
  attempts: readonly PaperHistory[],
  id: string,
  code: string,
  decision: ReviewStatus,
  papers: readonly { code: string; requirement: string; config?: unknown }[],
  stepStatus: WorkflowStatus,
  legalized = false,
): Pick<DecideWrite, "attemptStatus" | "stepStatus"> {
  const after = attempts.map((a) =>
    a.id === id
      ? { ...a, reviews: [...a.reviews, { paperCode: code, status: decision }] }
      : a,
  );
  const target = after.find((a) => a.id === id);
  if (!target) throw new Error("paperOutcome: unknown attempt");
  const reopen = target.status !== "submitted";
  if (!legalized && reopen && after.some((a) => a.status === "submitted"))
    return { attemptStatus: null, stepStatus: null };
  const closed = closedStatus(target);
  if (closed === "submitted") return { attemptStatus: null, stepStatus: null };
  const attemptStatus = !reopen
    ? closed
    : target.status === "approved"
      ? "changes_requested"
      : null;
  const now = after.map((a) =>
    a.id === id && attemptStatus ? { ...a, status: attemptStatus } : a,
  );
  if (legalized && (stepStatus === "completed" || stepStatus === "locked"))
    return { attemptStatus, stepStatus: null };
  const to: WorkflowStatus = legalized
    ? legalizedStage(papers, now)
    : !reopen && stageComplete(papers, now)
      ? "completed"
      : "changes_requested";
  return { attemptStatus, stepStatus: to === stepStatus ? null : to };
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
    slots?: string[] | null;
    guide?: unknown;
    preparationChecks?: unknown;
  } | null;
  /** 39.1: the published template row exists; then `liveGuide` is the only source of side names. */
  live?: boolean;
  liveGuide?: unknown;
};

// Stored text: Myanmar may be missing or empty (shown as English).
const storedText = z.object({ en: z.string(), mm: z.string().nullish() });
const shownText = (t: z.infer<typeof storedText>) => ({ en: t.en, mm: t.mm?.trim() ? t.mm : t.en });

/** 39.1 (L3): a side's label from a guide's samples by slot id, or null (the UI shows Front / Back / Side N). */
function sideLabel(guide: unknown, id: string) {
  const samples = z
    .object({ samples: z.array(z.object({ id: z.string(), label: storedText }).loose()) })
    .safeParse(guide).data?.samples;
  const label = samples?.find((s) => s.id === id)?.label;
  return label && label.en.trim() ? shownText(label) : null;
}

/**
 * 39.1 (L8): the copy's own What we check (string labels as English); [] when none. Throws when the list
 * is there but can't be read (the read fails closed, as the decision and the mobile read do).
 */
const paperChecks = (config: unknown) =>
  (
    z
      .object({
        preparationChecks: z
          .array(
            z.object({ id: z.string().min(1), label: z.union([z.string().transform((en) => ({ en })), storedText]) }),
          )
          .nullish(),
      })
      .parse(config ?? {}).preparationChecks ?? []
  ).map((c) => ({ id: c.id, label: shownText(c.label) }));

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
        sides: (row.config?.slots ?? []).map((id) => ({
          id,
          label: sideLabel(row.live ? row.liveGuide : row.config?.guide, id),
        })),
        checks: paperChecks(row.config),
        status: paperStatusOf(row.code, attempts),
        versions: holding.length,
        reusedFrom: null,
        tooOld: null,
        issueDate: null,
        upload: null,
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
