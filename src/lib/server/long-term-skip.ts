import "server-only";
import { z } from "zod";
import { stageSchema } from "@/features/task-templates/schemas";
import { longTermTaskKeys } from "@/features/students/types/checklist";
import { currentStageOf, laterStage, unlockAll, type Stage, type WorkflowStatus } from "./checklist-status";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation, prop } from "./pg-errors";
import { dbTransact, type RunSql } from "./sql";
import { diff, outcomesOf, sqlStepRecordTx, type StepRecordTx } from "./step-records";
import { assertJourneyStudentActive, isStudentDeactivated } from "./student-active";

// 28.1 Skip for now / Undo skip on a long-term task (TOPIK, Bank balance), staff only. Spec:
// docs/features/28-long-term-tasks.md 28.1. One append-only task_skip_events row per action; a key
// is skipped while its newest row on the journey is a skip (readChecklist reads it). The skip changes
// no step: after the row, the unlock pass opens what now has its prerequisites met (the stage only
// moves forward). An Undo relocks nothing.

export const longTermSkipErrors = [
  "UNAUTHORIZED",
  "INVALID",
  "NOT_FOUND",
  "NOT_LONG_TERM",
  "COMPLETED",
  "ALREADY_SKIPPED",
  "NOT_SKIPPED",
  "READ_ONLY",
  "STALE",
  "REQUEST_REUSED",
] as const;
export type LongTermSkipError = (typeof longTermSkipErrors)[number];
export type LongTermSkipResult = { ok: true } | { ok: false; error: LongTermSkipError };

export const longTermSkipInputSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  taskId: z.uuid(),
  /** The newest skip event id the screen showed (task.skip.lastEventId), or null. */
  expectedEventId: z.uuid().nullable(),
  requestId: z.uuid(),
});
export type LongTermSkipInput = z.input<typeof longTermSkipInputSchema>;

type SkipAction = "skip" | "undo";
export type SkipEvent = { id: string; action: SkipAction; actedBy: number };

/** The task under the journey lock. */
export type SkipTarget = {
  journeyId: string;
  activeChecklistId: string | null;
  currentStage: Stage;
  taskKey: string;
  taskStatus: WorkflowStatus;
  /** On the journey's active checklist. */
  onActive: boolean;
};

export type LongTermSkipTx = Pick<StepRecordTx, "latestRecord" | "topikTarget" | "checklist" | "apply"> & {
  /**
   * Locks the student's active journey holding task `taskId` (FOR UPDATE, the checklist-write lock);
   * null when none. Then throws StudentDeactivatedError for a deactivated student.
   */
  lockTask(studentId: number, taskId: string): Promise<SkipTarget | null>;
  /** The journey's newest event for the key (acted_at DESC, id DESC). */
  lastEvent(journeyId: string, taskKey: string): Promise<SkipEvent | null>;
  eventByRequest(taskId: string, requestId: string): Promise<SkipEvent | null>;
  insertEvent(e: {
    taskId: string;
    journeyId: string;
    taskKey: string;
    action: SkipAction;
    actedBy: number;
    requestId: string;
  }): Promise<void>;
};
export type LongTermSkipStore = { transact<T>(fn: (tx: LongTermSkipTx) => Promise<T>): Promise<T> };

const fail = (error: LongTermSkipError): LongTermSkipResult => ({ ok: false, error });

async function actInTx(
  tx: LongTermSkipTx,
  action: SkipAction,
  input: z.output<typeof longTermSkipInputSchema>,
  staffId: number,
): Promise<LongTermSkipResult & { written?: true }> {
  const target = await tx.lockTask(input.studentId, input.taskId);
  if (!target || !target.onActive || !target.activeChecklistId) return fail("NOT_FOUND");
  if (!(longTermTaskKeys as readonly string[]).includes(target.taskKey)) return fail("NOT_LONG_TERM");

  // A repeated requestId replays before any state check, only for the same action and staff.
  const replay = await tx.eventByRequest(input.taskId, input.requestId);
  if (replay) return replay.action === action && replay.actedBy === staffId ? { ok: true } : fail("REQUEST_REUSED");

  if (target.taskStatus === "completed") return fail("COMPLETED");
  const last = await tx.lastEvent(target.journeyId, target.taskKey);
  if (action === "skip" && last?.action === "skip") return fail("ALREADY_SKIPPED");
  if (action === "undo" && last?.action !== "skip") return fail("NOT_SKIPPED");
  if ((last?.id ?? null) !== input.expectedEventId) return fail("STALE");

  await tx.insertEvent({
    taskId: input.taskId,
    journeyId: target.journeyId,
    taskKey: target.taskKey,
    action,
    actedBy: staffId,
    requestId: input.requestId,
  });

  // The checklist as read after the row (skipped keys included), then the unlock pass.
  const before = await tx.checklist(target.activeChecklistId);
  const outcomeOf = await outcomesOf(tx, target.journeyId, target.activeChecklistId);
  const after = unlockAll(before, { outcomeOf });
  const stage = laterStage(target.currentStage, currentStageOf(after.tasks, new Set(after.skipped)));
  const change = diff(before, after);
  if (change.tasks.length > 0 || change.steps.length > 0 || stage !== target.currentStage)
    await tx.apply({
      journeyId: target.journeyId,
      ...change,
      currentStage: stage === target.currentStage ? null : stage,
    });
  return { ok: true, written: true };
}

/** The writer trigger's refusal (RAISE, P0001), from the adapter cause or a plain driver. */
const isRaised = (error: unknown) =>
  prop(error, "code") === "P0001" ||
  prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalCode") === "P0001";

type GetStaff = () => Promise<{ userId: number } | null>;
type Deps = { getStaff: GetStaff; store?: LongTermSkipStore; log?: (line: string) => void };

async function act(
  action: SkipAction,
  raw: unknown,
  { getStaff, store = dbLongTermSkipStore, log = console.info }: Deps,
): Promise<LongTermSkipResult> {
  const staff = await getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = longTermSkipInputSchema.safeParse(raw);
  if (!parsed.success) return fail("INVALID");
  try {
    const { written, ...result } = await store.transact((tx) => actInTx(tx, action, parsed.data, staff.userId));
    // After the commit, ids only (no names or emails).
    if (written) log(`long_term.${action} actor=${staff.userId} student=${parsed.data.studentId} task=${parsed.data.taskId}`);
    return result;
  } catch (error) {
    if (isStudentDeactivated(error)) return fail("READ_ONLY");
    // Backstops for what the checks above already refuse under the lock: the trigger (state moved)
    // and the (task_id, request_id) key.
    if (isUniqueViolation(error)) return fail("REQUEST_REUSED");
    if (isRaised(error)) return fail("STALE");
    throw error;
  }
}

export const skipLongTermTask = (input: unknown, deps: Deps) => act("skip", input, deps);
export const undoLongTermSkip = (input: unknown, deps: Deps) => act("undo", input, deps);

// --- SQL ----------------------------------------------------------------------------------------

const sql = Prisma.sql;
const eventSchema = z.object({ id: z.string(), action: z.enum(["skip", "undo"]), actedBy: z.number().int() });
const EVENT_COLUMNS = sql`e.id::text, e.action, e.acted_by AS "actedBy"`;

export function sqlLongTermSkipTx(run: RunSql): LongTermSkipTx {
  const base = sqlStepRecordTx(run);
  return {
    latestRecord: base.latestRecord,
    topikTarget: base.topikTarget,
    checklist: base.checklist,
    apply: base.apply,
    async lockTask(studentId, taskId) {
      await run(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
      const locked = await run(sql`
        SELECT j.id FROM tasks t
          JOIN student_journeys j ON j.id = t.journey_id AND j.status = 'active'
          JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE t.id = ${taskId}::uuid AND j.student_id = ${studentId}::int
        FOR UPDATE OF j`);
      if (locked.length === 0) return null;
      const { id } = z.object({ id: z.string() }).parse(locked[0]);
      await assertJourneyStudentActive(run, id);
      // Its own statement after the lock, so it sees what a transaction we waited on committed.
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "activeChecklistId",
          j.current_stage::text AS "currentStage", t.task_key AS "taskKey", t.status::text AS "taskStatus",
          EXISTS (SELECT 1 FROM student_checklist_tasks ct WHERE ct.task_id = t.id
            AND ct.journey_id = j.id AND ct.checklist_id = j.active_checklist_id) AS "onActive"
        FROM student_journeys j JOIN tasks t ON t.journey_id = j.id
        WHERE j.id = ${id} AND t.id = ${taskId}::uuid`);
      return z
        .object({
          journeyId: z.string(),
          activeChecklistId: z.string().nullable(),
          currentStage: stageSchema,
          taskKey: z.string(),
          taskStatus: z.enum(["locked", "current", "submitted", "changes_requested", "completed"]),
          onActive: z.boolean(),
        })
        .parse(row);
    },
    async lastEvent(journeyId, taskKey) {
      const [row] = await run(sql`
        SELECT ${EVENT_COLUMNS} FROM task_skip_events e
        WHERE e.journey_id = ${journeyId} AND e.task_key = ${taskKey}
        ORDER BY e.acted_at DESC, e.id DESC LIMIT 1`);
      return row ? eventSchema.parse(row) : null;
    },
    async eventByRequest(taskId, requestId) {
      const [row] = await run(sql`
        SELECT ${EVENT_COLUMNS} FROM task_skip_events e
        WHERE e.task_id = ${taskId}::uuid AND e.request_id = ${requestId}::uuid`);
      return row ? eventSchema.parse(row) : null;
    },
    async insertEvent(e) {
      // acted_at is set by the trigger (write time).
      await run(sql`
        INSERT INTO task_skip_events (task_id, journey_id, task_key, action, acted_by, request_id)
        VALUES (${e.taskId}::uuid, ${e.journeyId}, ${e.taskKey}, ${e.action}, ${e.actedBy}::int,
          ${e.requestId}::uuid)
        RETURNING id`);
    },
  };
}

export const dbLongTermSkipStore: LongTermSkipStore = {
  transact: (fn) => dbTransact((run) => fn(sqlLongTermSkipTx(run))),
};
