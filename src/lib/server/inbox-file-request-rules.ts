import "server-only";
import { z } from "zod";
import type { RequestableFile, RequestableFilesPage, RequestableReason } from "@/features/inbox/lib/inbox-contract";
import type { attemptStatuses, reviewStatuses, PaperStatus } from "@/features/students/types/review";
import { notYetOpen, stepOpensOn, type TopikSessionDates } from "@/shared/checklist/status";
import { paperStatusOf, stageRequirement } from "./evidence-review-papers";
import { fillPlaceholders, type HeaderRow } from "./student-checklist";

// Ask for a file (13.4, mobile doc "Edge-case decisions"). One rule decides what staff can ask
// for, in the drawer read and in askForFile's re-check under the journey lock: a paper of a step
// in the active checklist that is open (current / changes_requested), in the stage, and To send or
// Needs a fix (paper status from evidence-review-papers; visa papers from deriveVisa). The request
// writes task_steps.due_at (23:59:59 Yangon), commits, then posts the staff member's own card.

type Text = { en: string; mm: string };
type RequestableState = RequestableFile["state"];

/** One attempt of a step as the rules read it (reviews without a paper code are attempt scope). */
export type StepAttempt = {
  attempt: number;
  status: (typeof attemptStatuses)[number];
  submittedAt: string;
  papers: string[];
  reviews: { paperCode: string | null; status: (typeof reviewStatuses)[number] }[];
};

/** What the rule reads, in checklist order (tasks by stage and sort order, steps and papers by sort order). */
export type FileRows = {
  /** Yangon date of the server's now. */
  today: string;
  /** The student account is not deactivated. */
  studentActive: boolean;
  currentStage: string | null;
  plan: Pick<HeaderRow, "school" | "course" | "level"> &
    Partial<Pick<HeaderRow, "program_min_topik" | "route_min_topik">>;
  /** null: no active journey or no active checklist. */
  checklist: {
    tasks: { id: string; taskKey: string; stage: string; status: string; title: unknown; prerequisites: unknown }[];
    steps: {
      id: string;
      taskId: string;
      stepKey: string;
      kind: string;
      status: string;
      dueAt: string | null;
      title: unknown;
      opensAt: string | null;
      prerequisites: unknown;
    }[];
    papers: { id: string; stepId: string; taskId: string; code: string; requirement: string; config: unknown }[];
    session: TopikSessionDates | null;
    /** Per unlocked step with papers. */
    attempts: Record<string, StepAttempt[]>;
    /** visa-papers: each paper's derived status (deriveVisa). */
    derived: Record<string, Record<string, PaperStatus>>;
  } | null;
};

export type FileRequestStore = {
  /** null: not a student. */
  read(studentId: number): Promise<FileRows | null>;
  /** Locks the student's active journey (FOR UPDATE), reads under the lock and runs `fn` in that transaction. */
  locked<T>(
    studentId: number,
    fn: (rows: FileRows | null, setDue: (stepId: string, dueAt: string) => Promise<void>) => Promise<T>,
  ): Promise<T>;
  /**
   * Under the journey lock: due_at = previous only while it still equals `expected`.
   * `refuseDeactivated` (staff Undo, 16.1): throws StudentDeactivatedError for a deactivated student.
   */
  restoreDue(
    studentId: number,
    stepId: string,
    expected: string,
    previous: string | null,
    options?: { refuseDeactivated?: boolean },
  ): Promise<boolean>;
};

const OPEN = new Set(["current", "changes_requested"]);
const storedText = z.object({ en: z.string().min(1), mm: z.string().nullish().transform((v) => v ?? "") });
const prerequisites = z.array(z.object({ key: z.string() }).loose()).catch([]);
const paperTitle = z.object({ title: z.object({ en: z.string().nullish(), mm: z.string().nullish() }).nullish() }).loose().nullish().catch(null);
const stateOf: Record<PaperStatus, RequestableState> = {
  to_do: "to_send",
  changes_requested: "needs_fix",
  checking: "checking",
  approved: "approved",
};

/** Why a paper can't be asked for; null = selectable (open step, in the stage, To send or Needs a fix). */
function reasonOf(
  at: {
    locked: boolean;
    opensOn: string | null;
    step: { status: string };
    paper: { requirement: string; config: unknown };
    status: PaperStatus;
  },
  opensAfter: () => Text | null,
): RequestableReason {
  if (at.locked) return at.opensOn ? { kind: "opens_on", date: at.opensOn } : { kind: "locked", opensAfter: opensAfter() };
  if (!stageRequirement(at.paper.requirement, at.paper.config)) return { kind: "not_in_stage" };
  if (at.status === "checking" || at.status === "approved") return { kind: at.status };
  // A sendable paper on a step that takes no papers now (submitted or completed).
  if (!OPEN.has(at.step.status)) return { kind: "not_in_stage" };
  return null;
}

/** paperStatusOf over attempts where an attempt-scope review (no paper code) decides every paper the attempt holds. */
function statusOf(code: string, stepCodes: string[], attempts: StepAttempt[]): { status: PaperStatus; sentAt: string | null } {
  const histories = attempts.map((a) => {
    const papers = a.papers.length > 0 ? a.papers : stepCodes;
    return {
      ...a,
      papers,
      reviews: a.reviews.flatMap((r) => (r.paperCode ? [r] : papers.map((paperCode) => ({ paperCode, status: r.status })))),
    };
  });
  const newest = histories.filter((a) => a.papers.includes(code)).sort((a, b) => b.attempt - a.attempt)[0];
  return { status: paperStatusOf(code, histories), sentAt: newest?.submittedAt ?? null };
}

export function requestableFiles(rows: FileRows): RequestableFilesPage {
  const { today, checklist: c } = rows;
  const studentDeactivated = !rows.studentActive;
  if (!c) return { files: [], noChecklist: true, studentDeactivated, today };
  const fill = fillPlaceholders(rows.plan);
  const text = (raw: unknown, fallback: string): Text => {
    const parsed = storedText.safeParse(raw);
    return fill(parsed.success ? parsed.data : { en: fallback, mm: "" });
  };
  const papersByStep = Map.groupBy(c.papers, (p) => p.stepId);

  const opensAfter = (task: (typeof c.tasks)[number], step: (typeof c.steps)[number]): Text | null => {
    const own = prerequisites.parse(step.prerequisites);
    const list = step.status === "locked" && own.length > 0 ? own : prerequisites.parse(task.prerequisites);
    for (const { key } of list) {
      const row = c.steps.find((s) => s.stepKey === key) ?? c.tasks.find((t) => t.taskKey === key);
      if (row && row.status !== "completed") return text(row.title, key);
    }
    return null;
  };

  const files: RequestableFile[] = [];
  for (const task of c.tasks) {
    for (const step of c.steps.filter((s) => s.taskId === task.id)) {
      // An upload step without paper rows (passport copy, photo…) is one file named by its step.
      const papers =
        papersByStep.get(step.id) ??
        (step.kind === "upload"
          ? [{ id: null, stepId: step.id, taskId: task.id, code: step.stepKey, requirement: "required", config: { title: step.title } }]
          : []);
      if (papers.length === 0) continue;
      const gated = notYetOpen(step.opensAt, c.session, today);
      const locked = gated || step.status === "locked" || task.status === "locked";
      const codes = papers.map((p) => p.code);
      const attempts = c.attempts[step.id] ?? [];
      // "paper N of M" counts only the papers the student sees (mobile); a not-required one gets 0.
      const seen = papers.filter((p) => stageRequirement(p.requirement, p.config));
      papers.forEach((p) => {
        const own = statusOf(p.code, codes, attempts);
        const status = c.derived[step.id]?.[p.code] ?? own.status;
        const reason = reasonOf({ locked, opensOn: gated ? stepOpensOn(step.opensAt, c.session) : null, step, paper: p, status }, () =>
          opensAfter(task, step),
        );
        const title = paperTitle.parse(p.config)?.title;
        files.push({
          taskId: task.id,
          taskStepId: step.id,
          paperId: p.id,
          paperCode: p.code,
          title: fill({ en: title?.en || p.code, mm: title?.mm ?? "" }),
          taskTitle: text(task.title, task.taskKey),
          stepTitle: text(step.title, step.stepKey),
          stage: task.stage,
          paperIndex: seen.indexOf(p) + 1,
          paperCount: seen.length,
          state: locked ? "locked" : stateOf[status],
          reason,
          current: reason === null && task.stage === rows.currentStage,
          stepDueAt: step.dueAt,
          sentAt: own.sentAt,
        });
      });
    }
  }
  const rank = (f: RequestableFile) => (f.reason !== null ? 2 : f.state === "needs_fix" ? 0 : 1);
  return { files: files.toSorted((a, b) => rank(a) - rank(b)), noChecklist: false, studentDeactivated, today };
}
