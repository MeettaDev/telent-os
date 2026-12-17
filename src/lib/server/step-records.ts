import "server-only";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { stageSchema } from "@/features/task-templates/schemas";
import { prop } from "./pg-errors";
import {
  JOURNEY_STAGES,
  nextStoredStage,
  parseStages,
  prerequisitesMet,
  relock,
  settle,
  TOPIK_RETAKE_LOCKS,
  type Checklist,
  type OutcomeOf,
  type Stage,
  type StoredStage,
  type WorkflowStatus,
} from "./checklist-status";
import { topikTarget, type TopikTarget } from "@/shared/goals/targets";
import { topikScoreOutcome, yangonToday } from "@/shared/checklist/status";
import {
  KIND_STEPS,
  OUTCOME_KINDS,
  parseRecord,
  PROGRAM_SCOPED_TASKS,
  SHARED_KINDS,
  STAFF_CONFIRM_STEPS,
  STAFF_KINDS,
  STAFF_STEP_CONFIRM,
  isSharedKind,
  itemRecordAllowed,
  type SharedKind,
  type StaffKind,
} from "@/shared/steps/record-kinds";
import { Prisma } from "./generated/prisma/client";
import { dbTransact, type RunSql } from "./sql";
import { assertJourneyStudentActive, isStudentDeactivated } from "./student-active";
import { visaPapersStatus } from "./visa-papers";

// Staff step records (09.0, feature doc 09 "Staff records"): the transaction-level core every staff
// record goes through (area 10 actions, area 11 recordStepOutcome, completeBooking's practice_done),
// latestRecord (one SQL, same rule as mobile server/steps/records.ts), and every per-kind effect.
// One owner: areas call recordInTx; they never write step_records themselves.

export type { StaffKind } from "@/shared/steps/record-kinds";

// --- latestRecord -------------------------------------------------------------------------------

const sql = Prisma.sql;

/**
 * The "same application" run (09 Decisions 18, mirrors meetta-v3 server/steps/records.ts
 * latestRecordsSql): CTEs `active`, `run_break`, `run`. `run` holds the consecutive checklists (by
 * assigned_at, then id) that end at the journey's active checklist and share its
 * university_program_id (A -> B -> A: the first A is not in it). Use after WITH.
 */
export const sameApplicationRun = (journeyId: string) => sql`
  active AS (
    SELECT c.id, c.university_program_id, c.assigned_at FROM student_journeys j
    JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
    WHERE j.id = ${journeyId}
  ),
  run_break AS (
    SELECT c.id, c.assigned_at FROM student_checklists c, active a
    WHERE c.journey_id = ${journeyId} AND (c.assigned_at, c.id) < (a.assigned_at, a.id)
      AND c.university_program_id IS DISTINCT FROM a.university_program_id
    ORDER BY c.assigned_at DESC, c.id DESC LIMIT 1
  ),
  run AS (
    SELECT c.id FROM student_checklists c, active a
    WHERE c.journey_id = ${journeyId} AND (c.assigned_at, c.id) <= (a.assigned_at, a.id)
      AND NOT EXISTS (SELECT 1 FROM run_break b WHERE (c.assigned_at, c.id) <= (b.assigned_at, b.id))
  )`;

/** Program-scoped tasks (PROGRAM_SCOPED_TASKS) read only checklists of the `run` CTE; others the journey. */
export const inRun = sql`(t.task_key <> ALL(${[...PROGRAM_SCOPED_TASKS]}::text[]) OR EXISTS (
      SELECT 1 FROM student_checklist_tasks ct
      WHERE ct.task_id = t.id AND ct.journey_id = t.journey_id AND ct.checklist_id IN (SELECT id FROM run)))`;

const RECORD_COLUMNS = sql`r.id::text, r.task_step_id::text AS "stepId", r.kind, r.outcome,
  r.details, r.staff_note AS "staffNote", r.recorded_by AS "recordedBy", r.recorded_at AS "recordedAt",
  r.request_id::text AS "requestId"`;

/**
 * The SQL of latestRecord(journeyId, stepKey, kind): the newest step_records row (max recorded_at,
 * then id) of that kind (35.4: null = any kind) on any copy of that step key in scope: TOPIK and bank (and any other task)
 * across the journey; application and visa only in the same-application run. Selects step_records
 * columns (staff_note included: staff reads only).
 */
export const latestRecordSql = (journeyId: string, stepKey: string, kind: string | null) => sql`
  WITH ${sameApplicationRun(journeyId)}
  SELECT ${RECORD_COLUMNS}
  FROM step_records r
  JOIN task_steps s ON s.id = r.task_step_id AND s.task_id = r.task_id
  JOIN tasks t ON t.id = r.task_id AND t.journey_id = r.journey_id
  WHERE r.journey_id = ${journeyId} AND s.step_key = ${stepKey}
    ${kind === null ? sql`` : sql`AND r.kind = ${kind}`} AND ${inRun}
  ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1`;

/** The oldest checklist's assigned_at of the same-application run (null: no active checklist). */
export const applicationStartSql = (journeyId: string) => sql`
  WITH ${sameApplicationRun(journeyId)}
  SELECT min(c.assigned_at) AS "startedAt" FROM student_checklists c WHERE c.id IN (SELECT id FROM run)`;

export const recordRowSchema = z.object({
  id: z.string(),
  stepId: z.string(),
  kind: z.string(),
  outcome: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  staffNote: z.string().nullable(),
  recordedBy: z.number().int(),
  recordedAt: z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString()),
  requestId: z.string(),
});
export type RecordRow = z.infer<typeof recordRowSchema>;

/** latestRecord on a transaction or the pool (kind null: the newest of any kind). */
export async function latestRecord(
  run: RunSql,
  journeyId: string,
  stepKey: string,
  kind: string | null,
): Promise<RecordRow | null> {
  const [row] = await run(latestRecordSql(journeyId, stepKey, kind));
  return row ? recordRowSchema.parse(row) : null;
}

// --- the transaction seam -----------------------------------------------------------------------

export type StepOnJourney = {
  id: string;
  key: string;
  /** The step's workflow kind (35.4 item records check it). */
  kind: string;
  taskId: string;
  taskKey: string;
  status: WorkflowStatus;
  /** On the journey's active checklist. */
  active: boolean;
  /** 36.4: task_steps.actor and completion (a staff Mark done on a confirmation step checks them). */
  actor?: string;
  completion?: string;
};

export type LockedJourney = JourneyStage & {
  journeyId: string;
  activeChecklistId: string | null;
};

// ---- 35.5: the journey's stage by the checklist's own order ----

/** student_journeys.current_stage (the host) and current_stage_key (a staff stage; null/absent = built-in). */
export type JourneyStage = { currentStage: Stage; currentStageKey: string | null };
/** A checklist with its stage order (student_checklists.stages keys); absent = the six built-ins. */
export type StagedChecklist = Checklist & { order?: readonly string[] };
export const orderOf = (list: StagedChecklist): readonly string[] => list.order ?? JOURNEY_STAGES;
const stored = (j: JourneyStage): StoredStage => ({ stage: j.currentStage, stageKey: j.currentStageKey });
/**
 * The columns to write after a change (shared nextStoredStage: never back from the journey's stage, or
 * from `floor`), or null when unchanged. Fail closed: a task stage outside the order changes nothing
 * and logs the checklist id and the key only.
 */
export function nextStage(
  j: JourneyStage,
  after: Checklist,
  order: readonly string[],
  checklistId: string,
  floor?: string,
): StoredStage | null {
  const unknown = after.tasks.find((t) => !order.includes(t.stage));
  if (unknown) {
    console.warn("checklist.stage_unknown", { checklistId, stage: unknown.stage });
    return null;
  }
  return nextStoredStage(stored(j), after.tasks, new Set(after.skipped), order, floor);
}

export type StepRecordTx = {
  /**
   * Locks the active journey holding step `stepId` (FOR UPDATE); null when none. Then throws
   * StudentDeactivatedError for a deactivated student (16.1) unless `allowDeactivated` (a past
   * booking's completion, the one exception).
   */
  lockJourneyOfStep(
    stepId: string,
    studentId?: number,
    options?: { allowDeactivated?: boolean },
  ): Promise<LockedJourney | null>;
  step(journeyId: string, stepId: string): Promise<StepOnJourney | null>;
  /** The row a requestId wrote, with its step_record_files ids in sort_order. */
  recordByRequest(stepId: string, requestId: string): Promise<(RecordRow & { fileIds: string[] }) | null>;
  /** 35.4: kind null = the newest record of any kind (the item actions' stale check). */
  latestRecord(journeyId: string, stepKey: string, kind: string | null): Promise<RecordRow | null>;
  checklist(checklistId: string): Promise<StagedChecklist>;
  /** Attempts on the active checklist's copy of `stepKey`. */
  attemptCount(checklistId: string, stepKey: string): Promise<number>;
  /** Any step_record, attempt or completed step on these tasks. */
  taskActivity(taskIds: readonly string[]): Promise<boolean>;
  /** Files of `fileIds` that are completed staff uploads on step `stepId`. */
  staffFileCount(stepId: string, fileIds: readonly string[]): Promise<number>;
  /** The TOPIK target of a checklist (plan text, program, route; shared/goals/targets.ts). */
  topikTarget(checklistId: string): Promise<TopikTarget | null>;
  /** The visa-papers status recomputed from its papers (reuse included), or null when no step. */
  visaPapersStatus(checklistId: string, journeyId: string): Promise<WorkflowStatus | null>;
  /** The paper codes of the checklist's visa-papers step (task_papers). */
  visaPaperCodes(checklistId: string): Promise<string[]>;
  insert(row: NewRecord): Promise<RecordRow>;
  apply(change: StatusChange): Promise<void>;
};

export type NewRecord = {
  journeyId: string;
  stepId: string;
  taskId: string;
  kind: StaffKind | SharedKind;
  outcome: string | null;
  details: Record<string, unknown>;
  staffNote: string | null;
  recordedBy: number;
  requestId: string;
  fileIds: readonly string[];
};

export type StatusChange = {
  journeyId: string;
  tasks: { id: string; status: WorkflowStatus }[];
  steps: { id: string; status: WorkflowStatus }[];
  /** 35.5: both stage columns, or null when unchanged. */
  currentStage: StoredStage | null;
};

export type StepRecordStore = { transact<T>(fn: (tx: StepRecordTx) => Promise<T>): Promise<T> };

// --- the core -----------------------------------------------------------------------------------

export const recordCodes = [
  "UNAUTHORIZED",
  // 16.1: the student's account is closed.
  "STUDENT_DEACTIVATED",
  "INVALID",
  "NOT_FOUND",
  "STALE",
  "STEP_NOT_OPEN",
  "REQUEST_REUSED",
  "RECEIPT_MISSING",
  "FILE_REQUIRED",
  "FILE_INVALID",
  "LOCKED_AFTER_HAND_IN",
  "LOCKED_AFTER_ARRIVAL",
  "PAPERS_WAITING",
] as const;
export type RecordCode = (typeof recordCodes)[number];

/** What the admin gets back: never the request id. */
export type RecordedRow = Omit<RecordRow, "requestId">;
export type RecordResult =
  | { ok: true; record: RecordedRow; replayed: boolean }
  | { ok: false; code: RecordCode };

export const recordInputSchema = z.strictObject({
  stepId: z.uuid(),
  kind: z.enum([...STAFF_KINDS, ...SHARED_KINDS]),
  outcome: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/).nullable().default(null),
  details: z.record(z.string(), z.unknown()),
  staffNote: z.string().trim().max(2000).optional().transform((s) => s || null),
  requestId: z.uuid(),
  expectedLatestId: z.uuid().nullable(),
  fileIds: z.array(z.uuid()).max(5).default([]),
  /** Optional: the step must belong to this student (the page's student). */
  studentId: z.number().int().positive().max(2147483647).optional(),
});
export type RecordInput = z.input<typeof recordInputSchema>;

const fail = (code: RecordCode): RecordResult => ({ ok: false, code });
const shown = (row: RecordRow): RecordedRow => {
  const { id, stepId, kind, outcome, details, staffNote, recordedBy, recordedAt } = row;
  return { id, stepId, kind, outcome, details, staffNote, recordedBy, recordedAt };
};

/** Only the rows whose status changed. */
export function diff(before: Checklist, after: Checklist): Omit<StatusChange, "journeyId" | "currentStage"> {
  const pick = <R extends { id: string; status: WorkflowStatus }>(a: R[], b: R[]) =>
    b.filter((r, i) => r.status !== a[i].status).map(({ id, status }) => ({ id, status }));
  return { tasks: pick(before.tasks, after.tasks), steps: pick(before.steps, after.steps) };
}

/**
 * outcomeOf for settle: the latest outcome of each outcome-bearing key on this journey; the TOPIK
 * score's is derived against the active checklist's target now (Q19), not the stored one.
 */
export async function outcomesOf(
  tx: Pick<StepRecordTx, "latestRecord" | "topikTarget">,
  journeyId: string,
  checklistId: string | null,
): Promise<OutcomeOf> {
  const entries = await Promise.all(
    Object.entries(OUTCOME_KINDS).map(async ([key, kind]) => {
      const row = await tx.latestRecord(journeyId, key, kind);
      if (!row) return [key, null] as const;
      if (kind !== "topik_score") return [key, row.outcome] as const;
      const level = z.object({ level: z.number().int() }).safeParse(row.details);
      if (!level.success) return [key, null] as const;
      const target = checklistId ? await tx.topikTarget(checklistId) : null;
      return [key, topikScoreOutcome(level.data.level, target)] as const;
    }),
  );
  const map = new Map(entries);
  return (key) => map.get(key) ?? null;
}

/**
 * One staff record inside the caller's transaction: lock, replay, stale and open checks, the row
 * (+ files), the kind's effect, settle and current_stage. Area actions call it once or twice in
 * one store.transact (result + invoice).
 */
export async function recordInTx(
  tx: StepRecordTx,
  raw: unknown,
  staffId: number,
  {
    fromCompleteBooking = false,
    sharedKind = false,
    today = yangonToday(),
    staffConfirm = false,
  }: {
    fromCompleteBooking?: boolean;
    /** 09.4 staff TOPIK actions only (fixed kinds). */
    sharedKind?: boolean;
    /** Yangon day for date-dependent effects (a scheduled interview); tests inject it. */
    today?: string;
    /**
     * 36.4 confirm-for-student.ts only: step_confirmed on Visa papers, Before flight and Confirm arrival,
     * tb_hospital on tb-test, item_done done on a staff-added confirmation step.
     */
    staffConfirm?: boolean;
  } = {},
): Promise<RecordResult> {
  const parsed = recordInputSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const input = parsed.data;
  const { kind, outcome } = input;
  // practice_done is written only by completeBooking on a practice booking (10 Q9).
  if (kind === "practice_done" && !fromCompleteBooking) return fail("INVALID");
  // The shared TOPIK kinds are written only by the 09.4 actions (topik-sessions.ts), never generically;
  // GENERIC_SHARED kinds (12.1 flight details) go through recordStepOutcome.
  if (isSharedKind(kind) && !sharedKind && !isGenericShared(kind) && !(staffConfirm && (kind === "step_confirmed" || kind === "tb_hospital"))) return fail("INVALID");
  // 36.4: tb_hospital only through its own flag (never the TOPIK sharedKind or GENERIC_SHARED).
  if (kind === "tb_hospital" && !staffConfirm) return fail("INVALID");

  const journey = await tx.lockJourneyOfStep(input.stepId, input.studentId, { allowDeactivated: fromCompleteBooking });
  if (!journey) return fail("NOT_FOUND");
  const step = await tx.step(journey.journeyId, input.stepId);
  if (!step) return fail("NOT_FOUND");

  // Shape: its strict { outcome, details } (shared/steps/record-kinds.ts), parsed here so a replay
  // compares the stored row with the same normalized values.
  const shape = parseRecord(kind, { outcome, details: input.details });

  // A repeated requestId replays before any other check, only for the same writer, kind, outcome,
  // details, staff note (normalized as inserted) and file ids in order; anything else is another
  // request reusing the id.
  const replay = await tx.recordByRequest(step.id, input.requestId);
  if (replay)
    return replay.kind === kind &&
      replay.recordedBy === staffId &&
      shape.success &&
      replay.outcome === (shape.data.outcome ?? null) &&
      isDeepStrictEqual(replay.details, shape.data.details) &&
      replay.staffNote === input.staffNote &&
      isDeepStrictEqual(replay.fileIds, input.fileIds.map((id) => id.toLowerCase()))
      ? { ok: true, record: shown(replay), replayed: true }
      : fail("REQUEST_REUSED");

  // The kind's step; staff confirm only Bank Plan and Hold (28.2, as the writer trigger). 35.4 item
  // kinds: on a staff-added step of the matching workflow kind. Only the item actions pass them
  // (recordStepOutcome takes actionKinds; every other caller passes its own fixed kinds).
  const item = isItemKind(kind);
  const itemStep = { ...step, actor: step.actor ?? "", completion: step.completion ?? "" };
  if (item ? !itemRecordAllowed(kind, outcome, itemStep) : !KIND_STEPS[kind].includes(step.key))
    return fail("INVALID");
  // 36.4: Visa papers, Before flight and Confirm arrival only through confirmForStudent.
  const confirmSteps: readonly string[] = staffConfirm ? [...STAFF_CONFIRM_STEPS, ...STAFF_STEP_CONFIRM] : STAFF_CONFIRM_STEPS;
  if (kind === "step_confirmed" && !confirmSteps.includes(step.key)) return fail("INVALID");
  // 36.4: Mark done on a confirmation step only through markItemDoneForStudent (it notifies the student).
  if (kind === "item_done" && outcome === "done" && step.kind === "confirmation" && !staffConfirm) return fail("INVALID");
  if (!shape.success) return fail("INVALID");
  const { details } = shape.data;

  const checklistId = journey.activeChecklistId;
  if (!step.active || !checklistId) return fail("STALE");
  // 35.4: an item write is stale against the newest record of any kind on the step.
  const latest = await tx.latestRecord(journey.journeyId, step.key, item ? null : kind);
  if ((latest?.id ?? null) !== input.expectedLatestId) return fail("STALE");

  const before = await tx.checklist(checklistId);
  const outcomeOf = await outcomesOf(tx, journey.journeyId, checklistId);
  const task = before.tasks.find((t) => t.id === step.taskId);
  const row = before.steps.find((s) => s.id === step.id);
  if (!task || !row) return fail("STALE");
  const present = new Set([...before.tasks, ...before.steps].map((r) => r.key));
  const completedKeys = new Set(
    [...before.tasks, ...before.steps].filter((r) => r.status === "completed").map((r) => r.key),
  );
  // 28.1: a task's prerequisites gate only while it is locked; an open task stays open (an Undo
  // skip never closes University application).
  const open =
    task.status !== "locked" &&
    row.status !== "locked" &&
    prerequisitesMet(row.prerequisites, completedKeys, present, outcomeOf, new Set(before.skipped));
  if (!open) return fail("STEP_NOT_OPEN");
  // 35.4: Undo done only on a completed step; Set appointment and Mark done only on one that isn't.
  if (item && (outcome === "undone") !== (row.status === "completed")) return fail("STEP_NOT_OPEN");

  // Per-kind guards.
  const fileIds = input.fileIds;
  if (fileIds.length > 0 && (await tx.staffFileCount(step.id, fileIds)) !== fileIds.length)
    return fail("FILE_INVALID");
  if (kind === "admission_certificate") {
    const receipt = before.steps.find((s) => s.key === "tuition-receipt" && s.taskId === step.taskId);
    if (receipt && receipt.status !== "completed") return fail("RECEIPT_MISSING");
    if (fileIds.length === 0) return fail("FILE_REQUIRED");
  }
  if (kind === "visa_appointment" && (await tx.attemptCount(checklistId, "embassy-submit")) > 0)
    return fail("LOCKED_AFTER_HAND_IN");
  const arrivalTasks = before.tasks.filter((t) => t.prerequisites.some((p) => p.key === "visa-result"));
  if (kind === "visa_result" && (await tx.taskActivity(arrivalTasks.map((t) => t.id))))
    return fail("LOCKED_AFTER_ARRIVAL");
  // More documents names only papers of this checklist's visa-papers step.
  if (kind === "visa_result" && outcome === "more_documents") {
    const known = new Set(await tx.visaPaperCodes(checklistId));
    const codes = z.object({ paperCodes: z.array(z.string()) }).parse(details).paperCodes;
    if (!codes.every((c) => known.has(c))) return fail("INVALID");
    // A resent visa-papers attempt waits for review: decide it first, so a second request never
    // leaves that attempt open forever (post-UAT fix, 09–11 lead).
    const papers = before.steps.find((s) => s.taskId === step.taskId && s.key === "visa-papers");
    if (papers?.status === "submitted") return fail("PAPERS_WAITING");
  }

  const record = await tx.insert({
    journeyId: journey.journeyId,
    stepId: step.id,
    taskId: step.taskId,
    kind,
    outcome,
    details,
    staffNote: input.staffNote,
    recordedBy: staffId,
    requestId: input.requestId,
    fileIds,
  });

  // The effect, on the checklist as read under the lock.
  const nextOutcomeOf: OutcomeOf = (key) =>
    OUTCOME_KINDS[key] === kind && key === step.key ? outcome : outcomeOf(key);
  const effect = await effectOf(tx, {
    list: before,
    journey,
    checklistId,
    step,
    kind,
    outcome,
    details,
    previous: latest?.outcome ?? null,
    arrivalTaskIds: arrivalTasks.map((t) => t.id),
    outcomeOf: nextOutcomeOf,
    today,
  });
  if (effect) {
    const { list, currentStage } = effect;
    const change = diff(before, list);
    if (change.tasks.length > 0 || change.steps.length > 0 || currentStage)
      await tx.apply({ journeyId: journey.journeyId, ...change, currentStage });
  }
  return { ok: true, record: shown(record), replayed: false };
}

type EffectInput = {
  list: StagedChecklist;
  journey: LockedJourney;
  checklistId: string;
  step: StepOnJourney;
  kind: StaffKind | SharedKind;
  outcome: string | null;
  details: Record<string, unknown>;
  previous: string | null;
  arrivalTaskIds: string[];
  outcomeOf: OutcomeOf;
  today: string;
};

const withStatus = (list: Checklist, stepId: string, status: WorkflowStatus): Checklist => ({
  ...list,
  steps: list.steps.map((s) => (s.id === stepId ? { ...s, status } : s)),
});

/** Steps of the same task by key (ids). */
const stepIds = (list: Checklist, taskId: string, keys: readonly string[]) =>
  list.steps.filter((s) => s.taskId === taskId && keys.includes(s.key)).map((s) => s.id);

/** The kind's status effect; null when nothing changes. */
async function effectOf(
  tx: StepRecordTx,
  e: EffectInput,
): Promise<{ list: Checklist; currentStage: StoredStage | null } | null> {
  const { list, step, journey, outcomeOf } = e;
  const forward = (next: Checklist) => {
    const after = settle(next, step.id, { unlock: true, outcomeOf });
    return { list: after, currentStage: nextStage(journey, after, orderOf(list), e.checklistId) };
  };
  const complete = () =>
    step.status === "completed" ? null : forward(withStatus(list, step.id, "completed"));

  switch (e.kind) {
    case "school_interview":
      // A future interview date is a scheduled interview: the step stays open until staff record it
      // again on or after the day.
      return String(e.details.interviewOn) > e.today ? null : complete();
    case "application_sent":
    case "admission_certificate":
      return complete();
    case "visa_appointment":
      return complete();
    case "practice_done":
    case "tuition_invoice":
      return null;
    // 12.1: flight details only; a staff save never completes book-flight.
    case "arrival_itinerary":
      return null;
    // 36.4: the hospital choice changes no status (as the student's choose-hospital).
    case "tb_hospital":
      return null;
    case "application_result": {
      if (e.outcome === "accepted") return complete();
      if (step.status !== "completed") return null;
      // Accepted → Not accepted: the step reopens and tuition re-locks; current_stage unchanged.
      const reopened = withStatus(list, step.id, "current");
      const locked = relock(reopened, {
        steps: stepIds(list, step.taskId, ["acceptance-tuition", "tuition-receipt", "tuition-invoice"]),
      });
      return { list: settle(locked, step.id, { unlock: false, outcomeOf }), currentStage: null };
    }
    case "visa_result":
      return visaResultEffect(tx, e);
    // 09.4 staff TOPIK writes (same effects as the student's actions).
    case "topik_study":
      return e.details.state === "done" ? complete() : null;
    case "topik_registration":
    case "topik_test":
      return complete();
    // 28.2 staff entries (same effects as the student's retake, already-held and confirm actions).
    case "step_confirmed":
      return complete();
    case "topik_certificate_held": {
      const held = stepIds(list, step.taskId, ["topik:study", "topik:register", "topik:test"]);
      if (list.steps.every((s) => !held.includes(s.id) || s.status === "completed")) return null;
      return forward({ ...list, steps: list.steps.map((s) => (held.includes(s.id) ? { ...s, status: "completed" as const } : s)) });
    }
    case "topik_retake": {
      const [register] = stepIds(list, step.taskId, ["topik:register"]);
      if (!register) return null;
      const locked = relock(list, { steps: stepIds(list, step.taskId, TOPIK_RETAKE_LOCKS) });
      return { list: settle(withStatus(locked, register, "current"), register, { unlock: false, outcomeOf }), currentStage: null };
    }
    // 35.4 staff-added items: an appointment changes no status; Done completes; Undo done reopens the
    // step, its children parent and task (as the application_result reopen); nothing re-locks, the stage stays.
    case "item_appointment":
      return null;
    case "item_done":
      if (e.outcome === "done") return complete();
      return {
        list: settle(withStatus(list, step.id, "current"), step.id, { unlock: false, outcomeOf }),
        currentStage: null,
      };
    case "topik_score": {
      // outcome is derived by the caller against the active checklist's target (Q19).
      if (e.outcome === "target_level_reached") return complete();
      if (step.status !== "completed") return null;
      // Q29: a Passed score corrected below target before the certificate is sent: Score reopens, Upload re-locks.
      const reopened = withStatus(list, step.id, "current");
      const locked = relock(reopened, { steps: stepIds(list, step.taskId, ["topik:upload"]) });
      return { list: settle(locked, step.id, { unlock: false, outcomeOf }), currentStage: null };
    }
  }
}

async function visaResultEffect(
  tx: StepRecordTx,
  e: EffectInput,
): Promise<{ list: Checklist; currentStage: StoredStage | null } | null> {
  const { step, journey, outcomeOf } = e;
  let list = e.list;
  const papers = list.steps.find((s) => s.taskId === step.taskId && s.key === "visa-papers");

  // Away from Issued: visa-result reopens, Arrival re-locks, current_stage recomputed (may go back, never before visa).
  if (e.previous === "issued" && e.outcome !== "issued") {
    list = withStatus(list, step.id, "current");
    list = relock(list, { tasks: e.arrivalTaskIds });
  }
  // To More documents: visa-papers changes_requested (completed_at cleared by apply), task current.
  if (e.outcome === "more_documents" && papers)
    list = withStatus(list, papers.id, "changes_requested");
  // Away from More documents: flags drop, visa-papers recomputed (a submitted attempt stays).
  if (e.previous === "more_documents" && e.outcome !== "more_documents" && papers) {
    const status = await tx.visaPapersStatus(e.checklistId, journey.journeyId);
    if (status) list = withStatus(list, papers.id, status);
  }
  if (e.outcome === "issued") list = withStatus(list, step.id, "completed");

  if (papers) list = settle(list, papers.id, { unlock: false, outcomeOf });
  const after = settle(list, step.id, { unlock: true, outcomeOf });
  const movedBack = e.previous === "issued" && e.outcome !== "issued";
  // "Never before Visa": Visa's position in this checklist's order.
  return {
    list: after,
    currentStage: nextStage(journey, after, orderOf(e.list), e.checklistId, movedBack ? "visa" : undefined),
  };
}

// --- SQL ----------------------------------------------------------------------------------------

const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
const completedAt = sql`CASE WHEN x.status = 'completed' THEN COALESCE(r.completed_at, now()) END`;
const statusRow = z.object({
  id: z.string(),
  key: z.string(),
  required: z.boolean(),
  completion: z.string(),
  prerequisites: z.array(z.object({ key: z.string(), outcome: z.string().optional() }).loose()),
  status: z.enum(["locked", "current", "submitted", "changes_requested", "completed"]),
});

/**
 * The checklist rows as settle reads them (shared with the review decide), with 28.1 `skipped`: the
 * task keys whose newest task_skip_events row on the journey is a skip (same SQL as mobile loadChecklist).
 */
export async function readChecklist(run: RunSql, checklistId: string): Promise<StagedChecklist & { order: readonly string[] }> {
  // 35.5: stage is the effective key; order is the checklist's stages snapshot.
  const tasks = await run(sql`
    SELECT t.id::text, t.task_key AS key, COALESCE(t.stage_key, t.stage::text) AS stage, t.required,
      t.completion::text AS completion, t.prerequisites, t.status::text AS status,
      COALESCE((SELECT e.action = 'skip' FROM task_skip_events e
        WHERE e.journey_id = t.journey_id AND e.task_key = t.task_key
        ORDER BY e.acted_at DESC, e.id DESC LIMIT 1), false) AS skipped
    FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
    WHERE ct.checklist_id = ${checklistId}::uuid ORDER BY t.id`);
  const steps = await run(sql`
    SELECT s.id::text, s.task_id::text AS "taskId", s.parent_step_id::text AS "parentId",
      s.step_key AS key, s.required, s.completion::text AS completion, s.prerequisites,
      s.status::text AS status
    FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
    WHERE ct.checklist_id = ${checklistId}::uuid ORDER BY s.id`);
  const [snapshot] = await run(sql`SELECT stages FROM student_checklists WHERE id = ${checklistId}::uuid`);
  const taskRows = z.array(statusRow.extend({ stage: z.string(), skipped: z.boolean() })).parse(tasks);
  return {
    tasks: z.array(statusRow.extend({ stage: z.string() })).parse(taskRows),
    steps: z.array(statusRow.extend({ taskId: z.string(), parentId: z.string().nullable() })).parse(steps),
    skipped: taskRows.filter((t) => t.skipped).map((t) => t.key),
    order: parseStages(prop(snapshot, "stages")).map((s) => s.key),
  };
}

/** Writes status changes: completed sets completed_at (kept when already set), others clear it. */
export async function applyStatusChange(run: RunSql, c: StatusChange): Promise<void> {
  if (c.steps.length > 0)
    await run(sql`
      UPDATE task_steps r SET status = x.status::workflow_status, completed_at = ${completedAt}
      FROM jsonb_to_recordset(${json(c.steps)}) AS x(id uuid, status text) WHERE r.id = x.id`);
  if (c.tasks.length > 0)
    await run(sql`
      UPDATE tasks r SET status = x.status::workflow_status, completed_at = ${completedAt}
      FROM jsonb_to_recordset(${json(c.tasks)}) AS x(id uuid, status text) WHERE r.id = x.id`);
  if (c.currentStage)
    await run(sql`
      UPDATE student_journeys SET current_stage = ${c.currentStage.stage}::journey_stage,
        current_stage_key = ${c.currentStage.stageKey}
      WHERE id = ${c.journeyId}`);
}

/** A checklist's TOPIK target from its frozen plan text, program and route. */
export async function checklistTopikTarget(run: RunSql, checklistId: string): Promise<TopikTarget | null> {
  const [row] = await run(sql`
    SELECT c.plan_snapshot->>'topik' AS plan, up.min_topik::float8 AS program, ro.min_topik::float8 AS route
    FROM student_checklists c
      LEFT JOIN university_programs up ON up.id = c.university_program_id
      LEFT JOIN routes ro ON ro.id = c.route_id
    WHERE c.id = ${checklistId}::uuid`);
  if (!row) return null;
  const r = z.object({ plan: z.string().nullable(), program: z.number().nullable(), route: z.number().nullable() }).parse(row);
  return topikTarget({ planTopik: r.plan, programMinTopik: r.program, routeMinTopik: r.route });
}

export function sqlStepRecordTx(run: RunSql): StepRecordTx {
  return {
    async lockJourneyOfStep(stepId, studentId, options) {
      await run(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
      const locked = await run(sql`
        SELECT j.id FROM task_steps s JOIN tasks t ON t.id = s.task_id
          JOIN student_journeys j ON j.id = t.journey_id AND j.status = 'active'
          JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE s.id = ${stepId}::uuid
          ${studentId === undefined ? sql`` : sql`AND j.student_id = ${studentId}::int`}
        FOR UPDATE OF j`);
      if (locked.length === 0) return null;
      const { id } = z.object({ id: z.string() }).parse(locked[0]);
      // 16.1: after the journey lock, the student's users row (FOR SHARE).
      if (!options?.allowDeactivated) await assertJourneyStudentActive(run, id);
      // Its own statement after the lock, so it sees what a transaction we waited on committed.
      const [row] = await run(sql`
        SELECT id AS "journeyId", active_checklist_id::text AS "activeChecklistId",
          current_stage::text AS "currentStage", current_stage_key AS "currentStageKey"
        FROM student_journeys WHERE id = ${id}`);
      return z.object({
        journeyId: z.string(),
        activeChecklistId: z.string().nullable(),
        currentStage: stageSchema,
        currentStageKey: z.string().nullable(),
      }).parse(row);
    },
    async step(journeyId, stepId) {
      const [row] = await run(sql`
        SELECT s.id::text, s.step_key AS key, s.kind::text AS kind, s.task_id::text AS "taskId", t.task_key AS "taskKey",
          s.status::text AS status, s.actor::text AS actor, s.completion::text AS completion,
          EXISTS (SELECT 1 FROM student_checklist_tasks ct JOIN student_journeys j
            ON j.id = ct.journey_id AND j.active_checklist_id = ct.checklist_id
            WHERE ct.task_id = t.id) AS active
        FROM task_steps s JOIN tasks t ON t.id = s.task_id
        WHERE s.id = ${stepId}::uuid AND t.journey_id = ${journeyId}`);
      return row
        ? z.object({
            id: z.string(), key: z.string(), kind: z.string(), taskId: z.string(), taskKey: z.string(),
            status: statusRow.shape.status, active: z.boolean(), actor: z.string(), completion: z.string(),
          }).parse(row)
        : null;
    },
    async recordByRequest(stepId, requestId) {
      const [row] = await run(sql`
        SELECT ${RECORD_COLUMNS},
          COALESCE((SELECT array_agg(f.evidence_file_id::text ORDER BY f.sort_order)
            FROM step_record_files f WHERE f.step_record_id = r.id), '{}') AS "fileIds"
        FROM step_records r
        WHERE r.task_step_id = ${stepId}::uuid AND r.request_id = ${requestId}::uuid`);
      return row ? recordRowSchema.extend({ fileIds: z.array(z.string()) }).parse(row) : null;
    },
    latestRecord: (journeyId, stepKey, kind) => latestRecord(run, journeyId, stepKey, kind),
    checklist: (checklistId) => readChecklist(run, checklistId),
    async attemptCount(checklistId, stepKey) {
      const [row] = await run(sql`
        SELECT count(a.id)::int AS n FROM student_checklist_tasks ct
          JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = ${stepKey}
          JOIN submission a ON a.task_step_id = s.id
        WHERE ct.checklist_id = ${checklistId}::uuid`);
      return z.object({ n: z.number().int() }).parse(row).n;
    },
    async taskActivity(taskIds) {
      if (taskIds.length === 0) return false;
      const ids = Prisma.join(taskIds.map((id) => sql`${id}::uuid`));
      const [row] = await run(sql`
        SELECT EXISTS (SELECT 1 FROM step_records r WHERE r.task_id IN (${ids}))
          OR EXISTS (SELECT 1 FROM submission a WHERE a.task_id IN (${ids}))
          OR EXISTS (SELECT 1 FROM task_steps s WHERE s.task_id IN (${ids}) AND s.status = 'completed')
          AS busy`);
      return z.object({ busy: z.boolean() }).parse(row).busy;
    },
    async staffFileCount(stepId, fileIds) {
      const ids = Prisma.join(fileIds.map((id) => sql`${id}::uuid`));
      const [row] = await run(sql`
        SELECT count(*)::int AS n FROM evidence_files e JOIN users u ON u.id = e.uploaded_by
        WHERE e.id IN (${ids}) AND e.task_step_id = ${stepId}::uuid AND e.completed_at IS NOT NULL
          AND u.role IN ('admin', 'super_admin')`);
      return z.object({ n: z.number().int() }).parse(row).n;
    },
    topikTarget: (checklistId) => checklistTopikTarget(run, checklistId),
    visaPapersStatus: (checklistId, journeyId) => visaPapersStatus(run, journeyId, checklistId),
    async visaPaperCodes(checklistId) {
      const rows = await run(sql`
        SELECT p.paper_code AS code FROM student_checklist_tasks ct
          JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = 'visa-papers'
          JOIN task_papers p ON p.task_step_id = s.id
        WHERE ct.checklist_id = ${checklistId}::uuid`);
      return z.array(z.object({ code: z.string() })).parse(rows).map((r) => r.code);
    },
    async insert(r) {
      const [row] = await run(sql`
        INSERT INTO step_records AS r (task_step_id, task_id, journey_id, kind, outcome, details,
          staff_note, recorded_by, request_id)
        VALUES (${r.stepId}::uuid, ${r.taskId}::uuid, ${r.journeyId}, ${r.kind}, ${r.outcome},
          ${json(r.details)}, ${r.staffNote}, ${r.recordedBy}::int, ${r.requestId}::uuid)
        RETURNING ${RECORD_COLUMNS}`);
      const record = recordRowSchema.parse(row);
      if (r.fileIds.length > 0)
        await run(sql`
          INSERT INTO step_record_files (step_record_id, evidence_file_id, task_step_id, sort_order)
          SELECT ${record.id}::uuid, f.id, ${r.stepId}::uuid, (f.n - 1)::int
          FROM unnest(${[...r.fileIds]}::uuid[]) WITH ORDINALITY AS f(id, n)`);
      return record;
    },
    apply: (change) => applyStatusChange(run, change),
  };
}

export const dbStepRecordStore: StepRecordStore = {
  transact: (fn) => dbTransact((run) => fn(sqlStepRecordTx(run))),
};

/** Shared kinds staff write through recordStepOutcome (12.1); the TOPIK shared kinds stay 09.4-only. */
export const GENERIC_SHARED = ["arrival_itinerary"] as const satisfies readonly SharedKind[];
const isGenericShared = (kind: string) => (GENERIC_SHARED as readonly string[]).includes(kind);

/** The kinds recordStepOutcome (the generic Server Action) accepts: area 11's and 12.1's. Area 10 has its own actions. */
export const actionKinds = ["visa_appointment", "visa_result", ...GENERIC_SHARED] as const;

type GetStaff = () => Promise<{ userId: number } | null>;

/** recordStepOutcome for the "use server" file: staff session first; recorder = session user. */
export async function recordStepOutcome(
  input: unknown,
  { getStaff, store = dbStepRecordStore }: { getStaff: GetStaff; store?: StepRecordStore },
): Promise<RecordResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const kind = z.object({ kind: z.enum(actionKinds) }).safeParse(input);
  if (!kind.success) return fail("INVALID");
  try {
    return await store.transact((tx) => recordInTx(tx, input, staff.userId));
  } catch (error) {
    if (isStudentDeactivated(error)) return fail("STUDENT_DEACTIVATED");
    throw error;
  }
}


// --- 35.4 staff-added items ---------------------------------------------------------------------

const ITEM_KINDS = ["item_appointment", "item_done"] as const;
const isItemKind = (kind: string) => (ITEM_KINDS as readonly string[]).includes(kind);

/** Every item action names the page's student and the newest record id of any kind on the step. */
const itemBase = {
  studentId: z.number().int().positive().max(2147483647),
  stepId: z.uuid(),
  requestId: z.uuid(),
  expectedLatestId: z.uuid().nullable(),
};
// Details are checked by the shared recordSchemas (date, HH:MM time, place 1..200; doneOn not after today in Yangon).
const setItemAppointmentInput = z.strictObject({ ...itemBase, date: z.string(), time: z.string(), place: z.string() });
const markItemDoneInput = z.strictObject({ ...itemBase, doneOn: z.string() });
const undoItemDoneInput = z.strictObject(itemBase);

type ItemDeps = { getStaff: GetStaff; store?: StepRecordStore };

async function recordItem<S extends z.ZodType<z.infer<typeof undoItemDoneInput>>>(
  schema: S,
  raw: unknown,
  toRecord: (input: z.infer<S>) => { kind: (typeof ITEM_KINDS)[number]; outcome: string | null; details: Record<string, unknown> },
  { getStaff, store = dbStepRecordStore }: ItemDeps,
): Promise<RecordResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  const { studentId, stepId, requestId, expectedLatestId } = parsed.data;
  const input = { studentId, stepId, requestId, expectedLatestId, ...toRecord(parsed.data) };
  try {
    return await store.transact((tx) => recordInTx(tx, input, staff.userId));
  } catch (error) {
    if (isStudentDeactivated(error)) return fail("STUDENT_DEACTIVATED");
    throw error;
  }
}

/** Set appointment (date, time, place) on a staff-added appointment step that isn't Done. */
export const setItemAppointment = (raw: unknown, deps: ItemDeps) =>
  recordItem(setItemAppointmentInput, raw, ({ date, time, place }) => ({
    kind: "item_appointment", outcome: null, details: { date, time, place },
  }), deps);

/** Mark done (with its date) on a staff-added appointment or milestone step. */
export const markItemDone = (raw: unknown, deps: ItemDeps) =>
  recordItem(markItemDoneInput, raw, ({ doneOn }) => ({ kind: "item_done", outcome: "done", details: { doneOn } }), deps);

/** Undo done on a completed staff-added appointment, milestone or confirmation step. */
export const undoItemDone = (raw: unknown, deps: ItemDeps) =>
  recordItem(undoItemDoneInput, raw, () => ({ kind: "item_done", outcome: "undone", details: {} }), deps);
