import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { isLegalizedStage } from "@/shared/evidence/stage-status";
import {
  planStatuses,
  type ConfirmationMethod,
  type ConfirmCode,
} from "@/features/students/types/plan";
import {
  requirementSchema,
  stageSchema,
} from "@/features/task-templates/schemas";
import { selectForPlan } from "@/features/task-templates/select";
import {
  stagesOf,
  templateTreeSchema,
  type TemplateTree,
} from "@/features/task-templates/tree-schema";
import { Prisma } from "./generated/prisma/client";
import {
  currentStageOf,
  laterStage,
  prerequisitesMet,
  stageColumns,
  stagesSchema,
  type OutcomeOf,
  type StageInfo,
  type StoredStage,
} from "./checklist-status";
import {
  carryPaperAttempt,
  PAPER_ATTEMPTS,
  paperAttemptSchema,
  paperStatus,
  writeCarriedPapers,
  type CarriedPaper,
  type CarriedStatus,
} from "./plan-confirmation-papers";
import { dbTransact, type RunSql } from "./sql";
import { topikScoreOutcome } from "@/shared/checklist/status";
import {
  bankTarget,
  bankTargetMet,
  levelReached,
  topikTarget,
} from "@/shared/goals/targets";
import { OUTCOME_KINDS, PROGRAM_SCOPED_TASKS } from "@/shared/steps/record-kinds";
import { inRun, sameApplicationRun } from "./step-records";
import { assertJourneyStudentActive } from "./student-active";

/**
 * A change request is pending on the current plan version of journey `j` (alias required). It blocks
 * Confirm here and is the plan page's `changePending`. (Any pending request on the journey is a
 * separate rule: the plan page's box and the Students `changes=1` filter.)
 */
export const PENDING_ON_CURRENT_VERSION = Prisma.sql`EXISTS (SELECT 1 FROM route_change_requests rc
  JOIN student_plans sp ON sp.journey_id = rc.journey_id
  WHERE rc.journey_id = j.id AND rc.status = 'pending' AND rc.source_plan_version = sp.version)`;

// 05.1 plan confirmation: one transaction confirms the sent plan version and copies the
// published master template, as selectForPlan picks it for the plan, into a new checklist.

type Task = TemplateTree["tasks"][number];
type Step = Task["steps"][number];
type Paper = Step["papers"][number];

/** `submitted` only on a carried step (07.1); `changes_requested` only on a carried paper-scope step (08.2). */
export type InitialStatus =
  "locked" | "current" | "submitted" | "changes_requested" | "completed";

export type ConfirmInput = {
  journeyId: string;
  expectedPlanVersion: number;
  /** The journey's owner: from the verified Expo session, or the staff page's student. */
  studentId: number;
  method: ConfirmationMethod;
  /** users.id recorded as confirmed_by and assigned_by: the student, or the staff member. */
  confirmerId: number;
};

/** `created` is false when the version's checklist already existed (a retry or a lost race). */
export type ConfirmResult =
  | {
      ok: true;
      created: boolean;
      checklistId: string;
      planVersion: number;
      templateRevision: number;
    }
  | { ok: false; code: ConfirmCode };

const journeyStateSchema = z.object({
  studentId: z.number().int(),
  /** student_journeys.status = 'active'. */
  active: z.boolean(),
  activeChecklistId: z.string().nullable(),
  /** The checklist already made for the expected version, if any. */
  checklist: z
    .object({ id: z.string(), templateRevision: z.number().int() })
    .nullable(),
  /** A pending change request on the plan's current version. */
  changePending: z.boolean(),
  /** student_journeys.current_stage: a confirm never moves it back (28.1). */
  currentStage: stageSchema,
  /** 35.5: current_stage_key (a staff stage; null = the built-in). */
  currentStageKey: z.string().nullable(),
  plan: z
    .object({
      version: z.number().int(),
      status: z.enum(planStatuses),
      bookingId: z.string().nullable(),
      /** The plan's booking is completed on this journey. */
      bookingCompleted: z.boolean(),
      routeId: z.string().nullable(),
      visaId: z.string().nullable(),
      universityProgramId: z.string().nullable(),
      /** The program's university when the offering is live; else null (see sqlConfirmTx). */
      universityId: z.string().nullable(),
      /** The plan row as stored, kept on the checklist. */
      snapshot: z.unknown(),
    })
    .nullable(),
});
export type JourneyState = z.infer<typeof journeyStateSchema>;

const timestamp = z.string().min(1);

/**
 * A step of the previous checklist with its latest attempt (07.1 carry-over) and, when it is
 * paper scope, every attempt in order (08.2).
 */
const carriedStepSchema = z.object({
  taskKey: z.string(),
  stepKey: z.string(),
  status: z.enum([
    "locked",
    "current",
    "submitted",
    "changes_requested",
    "completed",
  ]),
  submittedAt: timestamp.nullable(),
  completedAt: timestamp.nullable(),
  recordedBy: z.number().int().nullable(),
  attempt: z
    .object({
      id: z.string(),
      status: z.enum(["submitted", "changes_requested", "approved"]),
      acknowledgments: z.array(z.unknown()),
      submittedAt: timestamp,
      submittedBy: z.number().int(),
      files: z.array(
        z.object({ evidenceFileId: z.string(), sortOrder: z.number().int() }),
      ),
    })
    .nullable(),
  /** Empty unless the previous step is paper scope. */
  attempts: z.array(paperAttemptSchema),
  /** 09.0 (Security B4): the previous step's task_papers as last saved (absent reads as none). */
  papers: z
    .array(
      z.object({
        code: z.string(),
        requirement: requirementSchema,
        reason: z.string().nullable(),
      }),
    )
    .optional(),
});
export type CarriedStep = z.infer<typeof carriedStepSchema>;
type Attempt = NonNullable<CarriedStep["attempt"]>;

type TaskRow = {
  id: string;
  taskKey: string;
  /** 35.5: the host; stageKey is the staff stage (null = built-in). */
  stage: z.infer<typeof stageSchema>;
  stageKey: string | null;
  sortOrder: number;
  actor: Task["actor"];
  completion: Task["completion"];
  required: boolean;
  content: Task["content"];
  config: Task["config"];
  prerequisites: Task["prerequisites"];
  status: InitialStatus;
};
type StepRow = {
  id: string;
  taskId: string;
  stepKey: string;
  parentStepId: string | null;
  sortOrder: number;
  kind: Step["kind"];
  actor: Step["actor"];
  completion: Step["completion"];
  required: boolean;
  content: Step["content"];
  config: Step["config"];
  prerequisites: Step["prerequisites"];
  status: InitialStatus;
  /** Set only when carried; the insert stamps now() on any other completed row. */
  submittedAt: string | null;
  completedAt: string | null;
  recordedBy: number | null;
};
/**
 * A carried attempt: attempt 1 of its new step (attempt scope), or the same attempt number
 * (paper scope) with its papers mapped to the new step's papers.
 */
type SubmissionRow = Omit<Attempt, "id"> & {
  id: string;
  attempt: number;
  taskId: string;
  taskStepId: string;
  requestId: string;
  carriedFromId: string;
  /** submission_papers and submission_file_paper; empty for attempt scope. */
  papers: CarriedPaper[];
};
type PaperRow = {
  id: string;
  taskId: string;
  taskStepId: string;
  paperCode: string;
  requirement: Paper["requirement"];
  /** Kept from the previous copy with its requirement (savedRequirement); else null. */
  requirementReason: string | null;
  config: Paper["config"];
};

export type CopyRows = {
  journeyId: string;
  checklist: {
    id: string;
    bookingId: string;
    planVersion: number;
    routeId: string;
    visaId: string;
    universityProgramId: string;
    templateRevision: number;
    planSnapshot: unknown;
    /** 35.5: the revision's stage list; null when the tree has none (the six built-ins). */
    stages: StageInfo[] | null;
    assignedBy: number;
    assignmentReason: "plan_confirmed" | "plan_replacement";
  };
  tasks: TaskRow[];
  steps: StepRow[];
  papers: PaperRow[];
  submissions: SubmissionRow[];
  confirm: { version: number; confirmerId: number; method: ConfirmationMethod };
  /** student_journeys.current_stage and current_stage_key after this confirm (see currentStageOf). */
  currentStage: StoredStage;
};

/** One transaction's reads and writes. */
export type ConfirmTx = {
  /** Locks the journey and its plan row, then reads their state (null when the journey doesn't exist). */
  journey(journeyId: string, planVersion: number): Promise<JourneyState | null>;
  /** Takes the template lock (shared with the publisher) and reads the published revision. */
  published(): Promise<{ revision: number; tree: unknown }>;
  /** Every step of checklist `checklistId`, with its latest attempt and that attempt's files. */
  carried(journeyId: string, checklistId: string): Promise<CarriedStep[]>;
  /** 09.0: what the carry rules read, for a replacement onto `plan` from `previousChecklistId`. */
  carryFacts(
    journeyId: string,
    previousChecklistId: string,
    plan: { universityProgramId: string; routeId: string },
  ): Promise<CarryFacts>;
  /** Inserts the checklist and its rows, confirms the plan, moves the journey pointers. */
  write(rows: CopyRows): Promise<void>;
};

export type ConfirmStore = {
  /** Runs `fn` in one transaction; a throw rolls it back. */
  transact<T>(fn: (tx: ConfirmTx) => Promise<T>): Promise<T>;
};

/**
 * 09.0 carry rules' inputs (feature doc 09 "Carry-over on plan confirm"), computed by the caller
 * against the new checklist under the journey lock.
 */
export type CarryContext = {
  /** Rule 1: the new checklist's university_program_id differs from the previous one's. */
  newProgram: boolean;
  /** Rule 2: the latest topik_score level reaches the new target (false with no score). */
  scoreMet: boolean;
  /**
   * Rule 2: the latest bank report meets the new MMK target, or the target is source none. Null
   * when the target is unknown (no MMK rate): Save and the later bank steps carry as they were.
   */
  saveMet: boolean | null;
  /** Outcomes for prerequisites, as on the new checklist (TOPIK derived against the new target). */
  outcomeOf: OutcomeOf;
  /** 28.1: the journey's skipped task keys; they count as met on the copy. */
  skipped?: ReadonlySet<string>;
};

/** The rows the carry rules read (09.0). */
export type CarryFacts = {
  previousProgramId: string | null;
  /** The new targets' inputs: the plan's TOPIK text, the new program, route and region, the rate. */
  planTopik: string | null;
  programMinTopik: number | null;
  routeMinTopik: number | null;
  programKrw: number | null;
  routeCapitalKrw: number | null;
  routeRegionalKrw: number | null;
  region: string | null;
  mmkPerKrw: number | null;
  /** Latest topik_score level, latest bank report (journey-wide). */
  scoreLevel: number | null;
  reportMmk: number | null;
  /**
   * Latest stored outcome per OUTCOME_KINDS step key, application and visa ones only from
   * checklists of the new program.
   */
  outcomes: Record<string, string | null>;
  /** 28.1: task keys whose newest task_skip_events row on the journey is a skip. */
  skipped: string[];
};

/** The carry rules' context from the facts (targets of the new checklist, Q19). */
export function carryContextOf(facts: CarryFacts, newProgramId: string): CarryContext {
  const topik = topikTarget({
    planTopik: facts.planTopik,
    programMinTopik: facts.programMinTopik,
    routeMinTopik: facts.routeMinTopik,
  });
  const bank = bankTarget({
    programKrw: facts.programKrw,
    routeCapitalKrw: facts.routeCapitalKrw,
    routeRegionalKrw: facts.routeRegionalKrw,
    region: facts.region,
    mmkPerKrw: facts.mmkPerKrw,
  });
  return {
    newProgram: facts.previousProgramId !== newProgramId,
    scoreMet: facts.scoreLevel !== null && levelReached(facts.scoreLevel, topik),
    saveMet:
      bank !== null && bank.source !== "none" && bank.mmk === null
        ? null
        : facts.reportMmk !== null && bankTargetMet(facts.reportMmk, bank),
    outcomeOf: (key) =>
      key === "topik:score"
        ? facts.scoreLevel === null
          ? null
          : topikScoreOutcome(facts.scoreLevel, topik)
        : (facts.outcomes[key] ?? null),
    skipped: new Set(facts.skipped),
  };
}

/** Rule 2's re-checked steps, by task. */
const RECHECKED: Record<string, { step: string; met: keyof Pick<CarryContext, "scoreMet" | "saveMet"> }> = {
  topik: { step: "topik:score", met: "scoreMet" },
  "bank-balance": { step: "bank-balance:save", met: "saveMet" },
};

/**
 * The checklist copy with new ids, parents remapped, and each row's starting status.
 *
 * Carry-over first (07.1, the 06 rule; 35.2: by step key alone when the task key changed): a step whose previous-checklist step (same task key and
 * step key) is submitted or completed keeps that status, its dates and recorded_by, and its latest
 * attempt becomes attempt 1 here. Then "children" parent steps, bottom-up, and "children" tasks
 * are completed when every required child is; a "children" task whose required steps are all
 * completed or submitted, at least one submitted, is submitted (and, like an open task, doesn't
 * satisfy prerequisites).
 *
 * Paper scope (08.2, the new step's `config.reviewScope` is "paper"): when the previous step has
 * attempts, every attempt is copied in order with its papers mapped by paper_code (a code the new
 * step lacks is dropped with its files; a new code starts To do). Reviews stay on the originals,
 * read through carried_from_id. The status comes from the new step's papers (see paperStatus).
 *
 * Then 05.1 "Initial status": consultation tasks and their steps are completed; anything else is
 * current when its parent (task or parent step) is open and every prerequisite is met, that is
 * completed or left out of this copy; otherwise locked.
 */
export function copyRows(
  selected: TemplateTree,
  previous: CarriedStep[] = [],
  context?: CarryContext,
  /** 35.5: the published tree's stage order (selectForPlan keeps tasks only); confirmPlan checked every task's stage is in it. */
  order: readonly string[] = stagesOf(selected).map((s) => s.key),
): Pick<CopyRows, "tasks" | "steps" | "papers" | "submissions"> {
  const copied = new Set(
    selected.tasks.flatMap((t) => [t.key, ...t.steps.map((s) => s.key)]),
  );
  const previousOf = new Map(
    previous.map((p) => [`${p.taskKey}\0${p.stepKey}`, p]),
  );
  // 35.2: a step moved to another stage keeps its key but changes task; step keys are unique
  // across the master, so the step key alone finds it then.
  const previousByStep = new Map(previous.map((p) => [p.stepKey, p]));
  const isPaper = (s: Step) => s.config.reviewScope === "paper";
  /**
   * Security B4 on the copy: a paper decided per send (config.requiredWhenAccountOwner) keeps the
   * requirement and reason the previous copy saved, since that decision belongs to the attempt
   * that was sent; the template value stays only when the previous step lacks the paper.
   */
  const savedPapers = (t: Task, s: Step): Step["papers"] =>
    s.papers.map((p) => {
      const saved = p.config.requiredWhenAccountOwner
        ? previousStep(t, s)?.papers?.find((x) => x.code === p.code)
        : undefined;
      return saved ? { ...p, requirement: saved.requirement } : p;
    });
  const savedReason = (t: Task, s: Step, code: string) =>
    s.papers.find((p) => p.code === code)?.config.requiredWhenAccountOwner
      ? (previousStep(t, s)?.papers?.find((x) => x.code === code)?.reason ?? null)
      : null;
  const previousStep = (t: Task, s: Step) =>
    previousOf.get(`${t.key}\0${s.key}`) ?? previousByStep.get(s.key);
  /** Rules 1 and 4's exception: an approved, completed TB carries under any program. */
  const approvedTb = (t: Task, s: Step) => {
    const p = previousStep(t, s);
    return (
      t.key === "visa-application" &&
      s.key === "tb-test" &&
      p?.status === "completed" &&
      p.attempt?.status === "approved"
    );
  };
  /** Rule 4: tasks whose task prerequisites are unmet on the new checklist carry nothing. */
  const unmetTasks = new Set<string>();
  /** 09.0 rules 1–4: whether anything of step `s` may carry. */
  const mayCarry = (t: Task, s: Step): boolean => {
    if (!context) return true;
    if (approvedTb(t, s)) return true;
    // 35.2: a step moved between tasks is program-scoped when its old or its new task is.
    const scoped = [t.key, previousStep(t, s)?.taskKey];
    if (context.newProgram && scoped.some((key) => (PROGRAM_SCOPED_TASKS as readonly (string | undefined)[]).includes(key))) return false;
    if (unmetTasks.has(t.key)) return false;
    // Rule 3: after a re-checked step that doesn't complete, nothing later in its task carries.
    const rechecked = RECHECKED[t.key];
    const gate = rechecked && t.steps.find((x) => x.key === rechecked.step);
    if (gate && s.sortOrder > gate.sortOrder && rechecks(t) && !recheckedDone(t, gate)) return false;
    return true;
  };
  /** Rule 2 applies to task `t` (a re-checked task whose target is known on the new checklist). */
  const rechecks = (t: Task) =>
    !!context && !!RECHECKED[t.key] && context[RECHECKED[t.key].met] !== null;
  /**
   * Rule 2: Score / Save complete on the copy only when the latest record meets the new target,
   * and only when the step was reached on the previous checklist (completed or current; a locked
   * one, not reached yet or reset by a retake, starts by the 05.1 rule).
   */
  const recheckedDone = (t: Task, s: Step) => {
    const status = previousStep(t, s)?.status;
    return (
      !!context &&
      (status === "completed" || status === "current") &&
      context[RECHECKED[t.key].met] === true
    );
  };
  /** The status a step carries, or undefined when it starts by the 05.1 rule. */
  const carriedStatusOf = (t: Task, s: Step): CarriedStatus | undefined => {
    const p = previousStep(t, s);
    if (!p || !mayCarry(t, s)) return undefined;
    if (rechecks(t) && RECHECKED[t.key].step === s.key)
      return recheckedDone(t, s) ? "completed" : undefined;
    if (isPaper(s) && p.attempts.length > 0)
      return paperStatus({ ...s, papers: savedPapers(t, s) }, p.attempts);
    // A paper step without paper attempts: only a staff-recorded completion carries.
    if (isPaper(s)) return p.status === "completed" ? "completed" : undefined;
    // A submitted step with no attempt has nothing to review: it starts fresh.
    if (p.status === "completed") return "completed";
    return p.status === "submitted" && p.attempt !== null
      ? "submitted"
      : undefined;
  };

  const completed = new Set<string>();
  // Tasks whose required steps are all completed or submitted, at least one submitted.
  const submitted = new Set<string>();
  const outcomeOf = context?.outcomeOf;
  const met = (prerequisites: Task["prerequisites"]) =>
    prerequisitesMet(prerequisites, completed, copied, outcomeOf, context?.skipped);
  const settleCarry = () => {
    completed.clear();
    submitted.clear();
    for (const t of selected.tasks) {
      if (t.stage === "consultation") {
        [t.key, ...t.steps.map((s) => s.key)].forEach((k) => completed.add(k));
        continue;
      }
      const allDone = (children: Step[]) => {
        const required = children.filter((c) => c.required);
        return required.length > 0 && required.every(done);
      };
      const done = (s: Step): boolean =>
        carriedStatusOf(t, s) === "completed" ||
        (s.completion === "children" &&
          allDone(t.steps.filter((c) => c.parentKey === s.key)));
      for (const s of t.steps) if (done(s)) completed.add(s.key);
      if (
        t.completion === "children" &&
        allDone(t.steps.filter((s) => s.parentKey === null))
      )
        completed.add(t.key);
      else {
        const required = t.steps.filter(
          (s) => s.parentKey === null && s.required,
        );
        const sent = (s: Step) => carriedStatusOf(t, s) === "submitted";
        if (
          t.completion === "children" &&
          required.some(sent) &&
          required.every((s) => sent(s) || completed.has(s.key))
        )
          submitted.add(t.key);
      }
    }
  };
  settleCarry();
  // Rule 4 to a fixed point: dropping a task's carry can leave another task's prerequisites unmet.
  for (let changed = !!context; changed; ) {
    changed = false;
    for (const t of selected.tasks)
      if (t.stage !== "consultation" && !unmetTasks.has(t.key) && !met(t.prerequisites)) {
        unmetTasks.add(t.key);
        changed = true;
      }
    if (changed) settleCarry();
  }
  const statusOf = (
    key: string,
    parent: InitialStatus,
    prerequisites: Task["prerequisites"],
  ): InitialStatus =>
    completed.has(key)
      ? "completed"
      : parent !== "locked" && met(prerequisites)
        ? "current"
        : "locked";

  const tasks: TaskRow[] = [];
  const steps: StepRow[] = [];
  const papers: PaperRow[] = [];
  const submissions: SubmissionRow[] = [];
  for (const t of selected.tasks) {
    const taskId = randomUUID();
    const taskStatus = submitted.has(t.key)
      ? "submitted"
      : statusOf(t.key, "current", t.prerequisites);
    tasks.push({
      id: taskId,
      taskKey: t.key,
      ...stageColumns(t.stage, order),
      sortOrder: t.sortOrder,
      actor: t.actor,
      completion: t.completion,
      required: t.required,
      content: t.content,
      config: t.config,
      prerequisites: t.prerequisites,
      status: taskStatus,
    });
    // Parents first: a child takes its parent's new id and status.
    const placed = new Map<string, { id: string; status: InitialStatus }>();
    const ordered = [
      ...t.steps.filter((s) => s.parentKey === null),
      ...t.steps.filter((s) => s.parentKey !== null),
    ];
    for (const s of ordered) {
      const parent = s.parentKey === null ? null : placed.get(s.parentKey);
      if (parent === undefined)
        throw new Error(
          `plan.confirm: step ${s.key} has no parent ${s.parentKey} in the copy`,
        );
      const id = randomUUID();
      const carried = carriedStatusOf(t, s);
      // Dates and attempts come along whenever the step carries anything.
      // Paper attempts carry only where the 09.0 rules let the step carry (mayCarry keeps the
      // approved-TB exception); a step starting fresh gets neither attempts nor saved papers.
      const prev =
        carried ||
        (isPaper(s) && mayCarry(t, s) && previousStep(t, s)?.attempts.length)
          ? previousStep(t, s)
          : undefined;
      const initial = statusOf(s.key, parent?.status ?? taskStatus, s.prerequisites);
      // 08.4 rule 0: a Legalized stage behind an uncompleted stage stays locked.
      const status =
        (carried === "submitted" || carried === "changes_requested") &&
        !(isLegalizedStage(s.key) && initial === "locked")
          ? carried
          : initial;
      placed.set(s.key, { id, status });
      steps.push({
        id,
        taskId,
        stepKey: s.key,
        parentStepId: parent?.id ?? null,
        sortOrder: s.sortOrder,
        kind: s.kind,
        actor: s.actor,
        completion: s.completion,
        required: s.required,
        content: s.content,
        config: s.config,
        prerequisites: s.prerequisites,
        status,
        submittedAt: prev?.submittedAt ?? null,
        completedAt:
          status === "completed" ? (prev?.completedAt ?? null) : null,
        recordedBy: prev?.recordedBy ?? null,
      });
      const paperIds = new Map(s.papers.map((p) => [p.code, randomUUID()]));
      // The saved decision travels only with the attempts it was made for.
      for (const p of prev ? savedPapers(t, s) : s.papers)
        papers.push({
          id: paperIds.get(p.code) ?? randomUUID(),
          taskId,
          taskStepId: id,
          paperCode: p.code,
          requirement: p.requirement,
          requirementReason: prev ? savedReason(t, s, p.code) : null,
          config: p.config,
        });
      if (prev && isPaper(s))
        for (const a of prev.attempts) {
          const carriedAttempt = carryPaperAttempt(a, paperIds);
          if (carriedAttempt)
            submissions.push({
              ...carriedAttempt,
              id: randomUUID(),
              taskId,
              taskStepId: id,
              requestId: randomUUID(),
            });
        }
      else if (prev?.attempt) {
        const { id: carriedFromId, ...attempt } = prev.attempt;
        submissions.push({
          ...attempt,
          id: randomUUID(),
          attempt: 1,
          taskId,
          taskStepId: id,
          requestId: randomUUID(),
          carriedFromId,
          papers: [],
        });
      }
    }
  }
  return { tasks, steps, papers, submissions };
}

/**
 * Confirms `expectedPlanVersion` and copies its checklist, all in one transaction (05.1). An
 * exact retry, or a confirm that waited on another, returns the checklist already made.
 */
export async function confirmPlan(
  input: ConfirmInput,
  store: ConfirmStore = dbConfirmStore,
): Promise<ConfirmResult> {
  const { journeyId, expectedPlanVersion: version } = input;
  return store.transact(async (tx): Promise<ConfirmResult> => {
    const fail = (code: ConfirmCode) => ({ ok: false, code }) as const;
    const journey = await tx.journey(journeyId, version);
    if (!journey || !journey.active || journey.studentId !== input.studentId)
      return fail("NOT_FOUND");
    const { plan } = journey;
    if (!plan) return fail("PLAN_NOT_SENT");
    if (plan.version !== version) return fail("STALE_PLAN");
    if (journey.checklist) {
      // An archived checklist is never reactivated.
      if (journey.checklist.id !== journey.activeChecklistId)
        return fail("STALE_PLAN");
      return {
        ok: true,
        created: false,
        checklistId: journey.checklist.id,
        planVersion: version,
        templateRevision: journey.checklist.templateRevision,
      };
    }
    if (journey.changePending) return fail("CHANGE_PENDING");
    if (plan.status !== "sent") return fail("PLAN_NOT_SENT");
    if (!plan.bookingCompleted || !plan.bookingId)
      return fail("BOOKING_INCOMPLETE");
    const { routeId, visaId, universityProgramId, universityId } = plan;
    if (!routeId || !visaId || !universityProgramId || !universityId)
      return fail("OFFERING_UNAVAILABLE");
    const published = await tx.published();
    const parsed = templateTreeSchema.safeParse(published.tree);
    if (!parsed.success) return fail("TEMPLATE_INVALID");
    const tree = parsed.data;
    // 35.5: the stage list as the checklist keeps it, checked again with the app's rules.
    const stageList = stagesOf(tree).map((s) => ({
      key: s.key,
      title: s.custom?.title ?? null,
      icon: s.custom?.icon ?? null,
    }));
    const order = stageList.map((s) => s.key);
    if (
      !stagesSchema.safeParse(stageList).success ||
      tree.tasks.some((t) => !order.includes(t.stage))
    )
      return fail("TEMPLATE_INVALID");
    const selected = selectForPlan(tree, {
      routeId,
      visaId,
      universityId,
      universityProgramId,
    });
    const checklistId = randomUUID();
    const previous = journey.activeChecklistId
      ? await tx.carried(journeyId, journey.activeChecklistId)
      : [];
    // 09.0 carry rules apply to a replacement (a first confirm has nothing to carry).
    const context = journey.activeChecklistId
      ? carryContextOf(
          await tx.carryFacts(journeyId, journey.activeChecklistId, {
            universityProgramId,
            routeId,
          }),
          universityProgramId,
        )
      : undefined;
    const rows = copyRows(selected, previous, context, order);
    await tx.write({
      journeyId,
      checklist: {
        id: checklistId,
        bookingId: plan.bookingId,
        planVersion: version,
        routeId,
        visaId,
        universityProgramId,
        templateRevision: published.revision,
        planSnapshot: plan.snapshot,
        stages: tree.stages ? stageList : null,
        assignedBy: input.confirmerId,
        assignmentReason: journey.activeChecklistId
          ? "plan_replacement"
          : "plan_confirmed",
      },
      ...rows,
      confirm: {
        version,
        confirmerId: input.confirmerId,
        method: input.method,
      },
      // 28.1: skipped tasks hold no stage open; 35.5: never back, by position in the new order (a
      // current staff stage the order lacks counts at its host).
      currentStage: stageColumns(
        laterStage(
          { stage: journey.currentStage, stageKey: journey.currentStageKey },
          currentStageOf(
            rows.tasks.map((t) => ({ ...t, key: t.taskKey, stage: t.stageKey ?? t.stage })),
            context?.skipped,
            order,
          ),
          order,
        ),
        order,
      ),
    });
    return {
      ok: true,
      created: true,
      checklistId,
      planVersion: version,
      templateRevision: published.revision,
    };
  });
}

const sql = Prisma.sql;
const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

/** The SQL for one transaction. To prove it by hand, run it on Neon and throw at the end. */
export function sqlConfirmTx(run: RunSql): ConfirmTx {
  return {
    async journey(journeyId, version) {
      // A lock we can't get in 5 s fails the transaction (503, retryable) instead of hanging.
      await run(
        sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`,
      );
      const locked = await run(
        sql`SELECT 1 AS locked FROM student_journeys WHERE id = ${journeyId} FOR UPDATE`,
      );
      if (locked.length === 0) return null;
      // Staff send updates the plan row without the journey lock: lock it too, so a send either
      // committed first (we read its version: STALE_PLAN) or waits for this confirmation.
      await run(
        sql`SELECT 1 AS locked FROM student_plans WHERE journey_id = ${journeyId} FOR UPDATE`,
      );
      // 16.1: after the journey lock, a deactivated student's plan can't be confirmed.
      await assertJourneyStudentActive(run, journeyId);
      // Its own statement after the locks, so it sees what a transaction we waited on committed.
      const [row] = await run(sql`
        SELECT j.student_id AS "studentId", j.status = 'active' AS active,
          j.current_stage::text AS "currentStage", j.current_stage_key AS "currentStageKey",
          j.active_checklist_id::text AS "activeChecklistId",
          (SELECT json_build_object('id', c.id, 'templateRevision', c.template_revision)
            FROM student_checklists c WHERE c.journey_id = j.id AND c.plan_version = ${version}::int) AS checklist,
          ${PENDING_ON_CURRENT_VERSION} AS "changePending",
          (SELECT json_build_object('version', sp.version, 'status', sp.status,
              'bookingId', sp.booking_id,
              'bookingCompleted', EXISTS (SELECT 1 FROM booking b WHERE b.id = sp.booking_id
                AND b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation'),
              'routeId', sp.route_id, 'visaId', sp.visa_id,
              'universityProgramId', sp.university_program_id,
              'universityId', (SELECT up.university_id::text FROM university_programs up
                  JOIN routes r ON r.id = up.route_id AND r.active
                  JOIN visas v ON v.id = sp.visa_id AND v.active
                WHERE up.id = sp.university_program_id AND up.retired_at IS NULL
                  AND up.route_id = sp.route_id
                  -- Staff pick the visa (04); a program visa, when set, must agree with it.
                  AND (up.visa_id IS NULL OR up.visa_id = sp.visa_id)),
              'snapshot', to_jsonb(sp))
            FROM student_plans sp WHERE sp.journey_id = j.id) AS plan
        FROM student_journeys j WHERE j.id = ${journeyId}`);
      return journeyStateSchema.parse(row);
    },
    async published() {
      await run(
        sql`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('meetta-task-template'))) l`,
      );
      const [row] = await run(sql`
        SELECT m.revision, r.tree FROM task_template_master m
          JOIN task_template_revisions r ON r.revision = m.revision
        WHERE m.id = 1`);
      return z
        .object({ revision: z.number().int(), tree: z.unknown() })
        .parse(row);
    },
    async carryFacts(journeyId, previousChecklistId, plan) {
      const num = z.union([z.number(), z.string(), z.bigint()]).transform(Number).nullable();
      const [row] = await run(sql`
        SELECT (SELECT c.university_program_id FROM student_checklists c
            WHERE c.id = ${previousChecklistId}::uuid AND c.journey_id = ${journeyId})
            AS "previousProgramId",
          (SELECT sp.topik FROM student_plans sp WHERE sp.journey_id = ${journeyId}) AS "planTopik",
          up.min_topik::float8 AS "programMinTopik", ro.min_topik::float8 AS "routeMinTopik",
          up.bank_proof_krw AS "programKrw", ro.bank_proof_capital_krw AS "routeCapitalKrw",
          ro.bank_proof_regional_krw AS "routeRegionalKrw", un.region,
          (SELECT cr.per_krw::float8 FROM currency_rates cr WHERE cr.currency = 'MMK') AS "mmkPerKrw",
          (SELECT (r.details->>'level')::int FROM step_records r
            WHERE r.journey_id = ${journeyId} AND r.kind = 'topik_score'
            ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1) AS "scoreLevel",
          -- 28.2: removed reports never count.
          (SELECT b.amount_mmk FROM bank_balance_reports b WHERE b.journey_id = ${journeyId} AND b.removed_at IS NULL
            ORDER BY b.reported_at DESC, b.id DESC LIMIT 1) AS "reportMmk",
          -- 28.1: the journey's skipped task keys (newest event per key is a skip).
          ARRAY(SELECT k.task_key FROM (SELECT DISTINCT ON (e.task_key) e.task_key, e.action
              FROM task_skip_events e WHERE e.journey_id = ${journeyId}
              ORDER BY e.task_key, e.acted_at DESC, e.id DESC) k WHERE k.action = 'skip') AS skipped
        FROM routes ro
          LEFT JOIN university_programs up ON up.id = ${plan.universityProgramId}::text
          LEFT JOIN universities un ON un.id = up.university_id
        WHERE ro.id = ${plan.routeId}::text`);
      // Latest outcome per step key. Application and visa records only from the run the new checklist
      // joins: the previous checklist's same-application run when the program stays, else none.
      // 35.2: the program filter uses the record's stored task key, right only because outcome steps are protected and can't move; if one becomes movable, check its new task key too.
      const kinds = Object.entries(OUTCOME_KINDS).filter(([key]) => key !== "topik:score");
      const outcomes = await run(sql`
        WITH ${sameApplicationRun(journeyId)}
        SELECT DISTINCT ON (s.step_key) s.step_key AS key, r.outcome
        FROM step_records r
          JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id
          JOIN tasks t ON t.id = r.task_id AND t.journey_id = r.journey_id
        WHERE r.journey_id = ${journeyId}
          AND (s.step_key, r.kind) IN (${Prisma.join(kinds.map(([k, kind]) => sql`(${k}::text, ${kind}::text)`))})
          AND (t.task_key <> ALL(${[...PROGRAM_SCOPED_TASKS]}::text[]) OR (
            (SELECT a.university_program_id FROM active a) IS NOT DISTINCT FROM ${plan.universityProgramId}::text
            AND ${inRun}))
        ORDER BY s.step_key, r.recorded_at DESC, r.id DESC`);
      const facts = z
        .object({
          previousProgramId: z.string().nullable(),
          planTopik: z.string().nullable(),
          programMinTopik: z.number().nullable(),
          routeMinTopik: z.number().nullable(),
          programKrw: num,
          routeCapitalKrw: num,
          routeRegionalKrw: num,
          region: z.string().nullable(),
          mmkPerKrw: z.number().nullable(),
          scoreLevel: z.number().int().nullable(),
          reportMmk: num,
          skipped: z.array(z.string()),
        })
        .parse(row);
      return {
        ...facts,
        outcomes: Object.fromEntries(
          z
            .array(z.object({ key: z.string(), outcome: z.string().nullable() }))
            .parse(outcomes)
            .map((o) => [o.key, o.outcome]),
        ),
      };
    },
    async carried(journeyId, checklistId) {
      // One json value per row, so timestamps come back as ISO strings.
      const rows = await run(sql`
        SELECT json_build_object('taskKey', t.task_key, 'stepKey', s.step_key, 'status', s.status,
          'submittedAt', s.submitted_at, 'completedAt', s.completed_at, 'recordedBy', s.recorded_by,
          'attempt', (SELECT json_build_object('id', a.id, 'status', a.status,
              'acknowledgments', a.acknowledgments, 'submittedAt', a.submitted_at,
              'submittedBy', a.submitted_by,
              'files', COALESCE((SELECT json_agg(json_build_object('evidenceFileId', f.evidence_file_id,
                  'sortOrder', f.sort_order) ORDER BY f.sort_order)
                FROM submission_file f WHERE f.submission_id = a.id), '[]'::json))
            FROM submission a WHERE a.task_step_id = s.id ORDER BY a.attempt DESC LIMIT 1),
          'attempts', ${PAPER_ATTEMPTS},
          'papers', COALESCE((SELECT json_agg(json_build_object('code', tp.paper_code,
              'requirement', tp.requirement, 'reason', tp.requirement_reason))
            FROM task_papers tp WHERE tp.task_step_id = s.id), '[]'::json)) AS step
        FROM student_checklist_tasks ct
          JOIN tasks t ON t.id = ct.task_id
          JOIN task_steps s ON s.task_id = t.id
        WHERE ct.checklist_id = ${checklistId}::uuid AND ct.journey_id = ${journeyId}`);
      return z
        .array(z.object({ step: carriedStepSchema }))
        .parse(rows)
        .map((r) => r.step);
    },
    async write({
      journeyId,
      checklist: c,
      tasks,
      steps,
      papers,
      submissions,
      confirm,
      currentStage,
    }) {
      await run(sql`
        INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, visa_id,
          university_program_id, template_revision, plan_snapshot, stages, assigned_by, assignment_reason)
        VALUES (${c.id}::uuid, ${journeyId}, ${c.bookingId}::uuid, ${c.planVersion}::int, ${c.routeId},
          ${c.visaId}, ${c.universityProgramId}, ${c.templateRevision}::int, ${json(c.planSnapshot)},
          ${c.stages === null ? null : json(c.stages)}, ${c.assignedBy}::int, ${c.assignmentReason})`);
      const completedAt = sql`CASE WHEN x.status = 'completed' THEN now() END`;
      await run(sql`
        INSERT INTO tasks (id, journey_id, task_key, template_revision, stage, stage_key, sort_order, actor,
          completion, required, content, config, prerequisites, status, completed_at)
        SELECT x.id, ${journeyId}, x."taskKey", ${c.templateRevision}::int, x.stage::journey_stage, x."stageKey",
          x."sortOrder", x.actor::workflow_actor, x.completion::completion_mode, x.required,
          x.content, x.config, x.prerequisites, x.status::workflow_status, ${completedAt}
        FROM jsonb_to_recordset(${json(tasks)}) AS x(id uuid, "taskKey" text, stage text, "stageKey" text,
          "sortOrder" int, actor text, completion text, required boolean, content jsonb,
          config jsonb, prerequisites jsonb, status text)`);
      await run(sql`
        INSERT INTO task_steps (id, task_id, step_key, parent_step_id, sort_order, kind, actor,
          completion, required, content, config, prerequisites, status, submitted_at, completed_at,
          recorded_by)
        SELECT x.id, x."taskId", x."stepKey", x."parentStepId", x."sortOrder",
          x.kind::workflow_kind, x.actor::workflow_actor, x.completion::completion_mode,
          x.required, x.content, x.config, x.prerequisites, x.status::workflow_status,
          x."submittedAt", COALESCE(x."completedAt", ${completedAt}), x."recordedBy"
        FROM jsonb_to_recordset(${json(steps)}) AS x(id uuid, "taskId" uuid, "stepKey" text,
          "parentStepId" uuid, "sortOrder" int, kind text, actor text, completion text,
          required boolean, content jsonb, config jsonb, prerequisites jsonb, status text,
          "submittedAt" timestamptz, "completedAt" timestamptz, "recordedBy" int)`);
      if (papers.length > 0)
        await run(sql`
          INSERT INTO task_papers (id, task_id, task_step_id, paper_code, requirement,
            requirement_reason, config)
          SELECT x.id, x."taskId", x."taskStepId", x."paperCode", x.requirement::paper_requirement,
            x."requirementReason", x.config
          FROM jsonb_to_recordset(${json(papers)}) AS x(id uuid, "taskId" uuid, "taskStepId" uuid,
            "paperCode" text, requirement text, "requirementReason" text, config jsonb)`);
      // Carried attempts (attempt 1, or every attempt of a paper step), files pointing at the same
      // evidence_files.
      if (submissions.length > 0) {
        await run(sql`
          INSERT INTO submission (id, task_id, task_step_id, attempt, status, acknowledgments,
            request_id, submitted_by, submitted_at, carried_from_id)
          SELECT x.id, x."taskId", x."taskStepId", x.attempt, x.status::submission_status,
            x.acknowledgments, x."requestId", x."submittedBy", x."submittedAt", x."carriedFromId"
          FROM jsonb_to_recordset(${json(submissions)}) AS x(id uuid, "taskId" uuid,
            "taskStepId" uuid, attempt int, status text, acknowledgments jsonb, "requestId" uuid,
            "submittedBy" int, "submittedAt" timestamptz, "carriedFromId" uuid)`);
        await run(sql`
          INSERT INTO submission_file (submission_id, task_id, journey_id, evidence_file_id, sort_order)
          SELECT x.id, x."taskId", ${journeyId}, f."evidenceFileId", f."sortOrder"
          FROM jsonb_to_recordset(${json(submissions)}) AS x(id uuid, "taskId" uuid, files jsonb),
            jsonb_to_recordset(x.files) AS f("evidenceFileId" uuid, "sortOrder" int)`);
        // Paper scope (08.2): each paper sent, and each file's paper and side.
        await writeCarriedPapers(run, submissions);
      }
      await run(sql`
        INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
        SELECT ${c.id}::uuid, ${journeyId}, x."taskKey", x.id
        FROM jsonb_to_recordset(${json(tasks)}) AS x(id uuid, "taskKey" text)`);
      const confirmed = await run(sql`
        UPDATE student_plans SET status = 'confirmed', confirmed_at = now(),
          confirmed_by = ${confirm.confirmerId}::int, confirmation_method = ${confirm.method},
          updated_at = now()
        WHERE journey_id = ${journeyId} AND version = ${confirm.version}::int AND status = 'sent'
        RETURNING version`);
      // The plan row is locked since the read, so this can't miss; never commit half a confirmation.
      if (confirmed.length !== 1)
        throw new Error("plan.confirm: plan changed under its row lock");
      await run(sql`
        UPDATE student_journeys SET previous_checklist_id = active_checklist_id,
          active_checklist_id = ${c.id}::uuid, revision = revision + 1,
          current_stage = ${currentStage.stage}::journey_stage, current_stage_key = ${currentStage.stageKey}
        WHERE id = ${journeyId}`);
    },
  };
}

export const dbConfirmStore: ConfirmStore = {
  transact: (fn) => dbTransact((run) => fn(sqlConfirmTx(run))),
};
