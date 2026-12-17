import "server-only";
import { z } from "zod";
import { canRemind, canRemindStep, type JourneyStage } from "@/features/students/lib/stage-tasks";
import type { ChecklistStep, ChecklistTask } from "@/features/students/types/checklist";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { errorCodeToken } from "./pg-errors";
import type { Staff } from "./staff";
import { buildChecklistPage, sqlChecklistStore } from "./student-checklist";
import { afterPush, type StudentPush } from "./student-push";

// 27.2 Remind (admin doc 27, Server): staff send a task_reminder row to a student about one To do
// task of the student's active checklist, read the way the page reads it, then push that row. Title
// and target come from the database. requestKey makes a double click or retry one row (replay first).
// 38.1 (admin doc 38, Remind per step): with a stepId the row names and targets that step (canRemindStep).

// Lowercase: the stored taskId and the dedupe key CHECK are lowercase, so an uppercase uuid replays the same row.
const uuid = z.uuid().transform((value) => value.toLowerCase());
const studentId = z.number().int().positive().max(2147483647);
export const remindTaskInputSchema = z
  .object({ studentId, taskId: uuid, stepId: uuid.optional(), requestKey: uuid })
  .strict();
export const taskReminderInfoInputSchema = z
  .object({ studentId, taskId: uuid, stepKey: z.string().trim().min(1).max(64).optional() })
  .strict();
export type RemindTaskInput = z.input<typeof remindTaskInputSchema>;
export type TaskReminderInfoInput = z.input<typeof taskReminderInfoInputSchema>;

export type RemindTaskError = "NOT_TODO" | "NOT_FOUND" | "STUDENT_DEACTIVATED" | "FORBIDDEN" | "INVALID" | "FAILED";
export type RemindTaskResult = { ok: true } | { ok: false; error: RemindTaskError };
export type TaskReminderInfo = { lastAt: string | null; lastByName: string | null; notifyTasks: boolean };
export type TaskReminderInfoResult =
  | ({ ok: true } & TaskReminderInfo)
  | { ok: false; error: "FORBIDDEN" | "INVALID" | "FAILED" };

export type ReminderRow = {
  studentId: number;
  actorId: number;
  dedupeKey: string;
  payload: { taskId: string; title: ChecklistTask["content"]["title"] };
  target: { kind: "task"; id: string; stageKey: string; stepKey?: string };
};

export type StoredReminder = { taskId: string; stepKey: string | null };

export type TaskReminderStore = {
  /** This student's row under the key (taskId '' for a row that isn't a reminder); null when none. */
  replay(studentId: number, dedupeKey: string): Promise<StoredReminder | null>;
  /** The step's key when stepId is a step of this task on any of this student's journeys; else null. */
  stepKeyOf(studentId: number, taskId: string, stepId: string): Promise<string | null>;
  /** null: not a student. task null: not on the active checklist. journey: set with the task. */
  activeTask(
    studentId: number,
    taskId: string,
  ): Promise<{ deactivated: boolean; task: ChecklistTask | null; journey: JourneyStage | null } | null>;
  /** The inserted row's id; null when the key already holds a row. */
  insert(row: ReminderRow): Promise<string | null>;
  /** stepKey: only reminders targeting that step. */
  info(studentId: number, taskId: string, stepKey?: string): Promise<TaskReminderInfo>;
};

/** The notifications_target CHECK caps target.stepKey at 64. */
const STEP_KEY_MAX = 64;

/** At most 200 code points (the payload-title CHECK, char_length), ending in "…" when cut. */
const TITLE_MAX = 200;
const cut = (text: string) => {
  const points = Array.from(text);
  return points.length <= TITLE_MAX ? text : points.slice(0, TITLE_MAX - 1).join("") + "…";
};

/**
 * The reminder row. With a step: that step's title and key. Task-level: the task's title, stepKey = the first
 * step not approved, else the first; none without steps or when that key is over 64 (the tap opens the stage).
 */
function reminderRow(
  task: ChecklistTask,
  step: ChecklistStep | null,
  studentId: number,
  actorId: number,
  requestKey: string,
): ReminderRow {
  const title = (step ?? task).content.title;
  const target = step ?? task.steps.find((s) => s.status !== "completed") ?? task.steps[0];
  const stepKey = target && target.stepKey.length <= STEP_KEY_MAX ? target.stepKey : undefined;
  return {
    studentId,
    actorId,
    dedupeKey: `remind-${requestKey}`,
    payload: { taskId: task.id, title: { en: cut(title.en), mm: cut(title.mm) } },
    target: { kind: "task", id: task.id, stageKey: task.stage, ...(stepKey ? { stepKey } : {}) },
  };
}

const findStep = (steps: ChecklistStep[], id: string): ChecklistStep | null => {
  for (const step of steps) {
    const hit = step.id === id ? step : findStep(step.steps, id);
    if (hit) return hit;
  }
  return null;
};

export function createTaskReminderActions({
  getStaff,
  store = sqlTaskReminderStore(db),
  push = afterPush,
  log = (line) => console.error(line),
}: {
  getStaff: () => Promise<Pick<Staff, "userId"> | null>;
  store?: TaskReminderStore;
  /** 27.1: schedules the push of the inserted row; the sender decides. */
  push?: (p: StudentPush) => void;
  log?: (line: string) => void;
}) {

  async function remind(
    staffId: number,
    { studentId, taskId, stepId, requestKey }: z.output<typeof remindTaskInputSchema>,
  ): Promise<RemindTaskResult> {
    const dedupeKey = `remind-${requestKey}`;
    // Same task, and with a step the same step key (read student-scoped, any checklist, so a late retry still matches).
    const replay = async (stored: StoredReminder | null): Promise<RemindTaskResult> => {
      if (stored?.taskId !== taskId) return { ok: false, error: "INVALID" };
      if (!stepId) return { ok: true };
      const stepKey = await store.stepKeyOf(studentId, taskId, stepId);
      return stepKey !== null && stored.stepKey === stepKey ? { ok: true } : { ok: false, error: "INVALID" };
    };
    const stored = await store.replay(studentId, dedupeKey);
    if (stored !== null) return replay(stored);
    const found = await store.activeTask(studentId, taskId);
    if (!found) return { ok: false, error: "NOT_FOUND" };
    if (found.deactivated) return { ok: false, error: "STUDENT_DEACTIVATED" };
    if (!found.task) return { ok: false, error: "NOT_FOUND" };
    // The step only from the server's read of the active task, never from the client.
    const step = stepId ? findStep(found.task.steps, stepId) : null;
    if (stepId && (!step || !found.journey)) return { ok: false, error: "NOT_FOUND" };
    const allowed = step && found.journey ? canRemindStep(found.journey, found.task, step) : canRemind(found.task);
    if (!allowed) return { ok: false, error: "NOT_TODO" };
    const id = await store.insert(reminderRow(found.task, step, studentId, staffId, requestKey));
    if (id === null) return replay(await store.replay(studentId, dedupeKey));
    push({ studentId, notificationId: id, actorId: staffId });
    return { ok: true };
  }

  /** Any active staff member. The same requestKey again answers ok with no second row or push. */
  async function remindTask(input: unknown): Promise<RemindTaskResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, error: "FORBIDDEN" };
    const parsed = remindTaskInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "INVALID" };
    try {
      return await remind(staff.userId, parsed.data);
    } catch (error) {
      log(`task_reminders.remind_failed code=${errorCodeToken(error)}`);
      return { ok: false, error: "FAILED" };
    }
  }

  /** The task's latest reminder (staff name read now) and the student's Task updates switch. */
  async function taskReminderInfo(input: unknown): Promise<TaskReminderInfoResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, error: "FORBIDDEN" };
    const parsed = taskReminderInfoInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "INVALID" };
    try {
      const { studentId, taskId, stepKey } = parsed.data;
      return { ok: true, ...(await store.info(studentId, taskId, stepKey)) };
    } catch (error) {
      log(`task_reminders.info_failed code=${errorCodeToken(error)}`);
      return { ok: false, error: "FAILED" };
    }
  }

  return { remindTask, taskReminderInfo };
}

const sql = Prisma.sql;
const one = <T extends z.ZodType>(schema: T, rows: unknown[]) => z.array(schema).max(1).parse(rows)[0];
const infoRow = z.object({
  lastAt: z.date().nullable(),
  lastByName: z.string().nullable(),
  notifyTasks: z.boolean(),
});

/** The SQL store on a client (db, or a test's transaction). */
export const sqlTaskReminderStore = (client: Pick<typeof db, "$queryRaw">): TaskReminderStore => {
  const run = (query: Prisma.Sql) => client.$queryRaw<unknown[]>(query);
  const checklists = sqlChecklistStore(client);
  return {
    async replay(studentId, dedupeKey) {
      const row = one(
        z.object({ taskId: z.string(), stepKey: z.string().nullable() }),
        await run(sql`SELECT COALESCE(payload->>'taskId', '') AS "taskId", target->>'stepKey' AS "stepKey" FROM notifications
          WHERE student_id = ${studentId}::int AND audience = 'student' AND dedupe_key = ${dedupeKey}`),
      );
      return row ?? null;
    },
    async stepKeyOf(studentId, taskId, stepId) {
      const row = one(
        z.object({ stepKey: z.string() }),
        await run(sql`SELECT s.step_key AS "stepKey" FROM task_steps s
            JOIN tasks t ON t.id = s.task_id
            JOIN student_journeys j ON j.id = t.journey_id
          WHERE s.id = ${stepId}::uuid AND t.id = ${taskId}::uuid AND j.student_id = ${studentId}::int`),
      );
      return row?.stepKey ?? null;
    },
    async activeTask(studentId, taskId) {
      const user = one(
        z.object({ deactivated: z.boolean() }),
        await run(sql`SELECT ("deactivatedAt" IS NOT NULL) AS deactivated FROM users
          WHERE id = ${studentId}::int AND role = 'student'`),
      );
      if (!user) return null;
      // Deactivated wins over any checklist state (no active journey included).
      if (user.deactivated) return { deactivated: true, task: null, journey: null };
      // The page's read of the active checklist, so the answer matches the pill.
      const header = await checklists.header(studentId, "active");
      if (!header) return null;
      const tree =
        header.journey_id && header.checklist_id ? await checklists.tree(header.checklist_id, header.journey_id) : null;
      const checklist = buildChecklistPage(header, tree).checklist;
      const task = checklist?.tasks.find((t) => t.id === taskId) ?? null;
      if (!checklist || !task || !header.journey_id) return { deactivated: false, task: null, journey: null };
      // 38.1: the journey's current stage as the app reads it (the staff key when in the order, else the host).
      const stage = one(
        z.object({ stage: z.string(), stageKey: z.string().nullable() }),
        await run(sql`SELECT current_stage::text AS stage, current_stage_key AS "stageKey" FROM student_journeys
          WHERE id = ${header.journey_id} AND student_id = ${studentId}::int`),
      );
      if (!stage) return { deactivated: false, task: null, journey: null };
      const order = checklist.stages.map((s) => s.key);
      const currentStage = stage.stageKey !== null && order.includes(stage.stageKey) ? stage.stageKey : stage.stage;
      return { deactivated: false, task, journey: { currentStage, order } };
    },
    async insert(row) {
      const inserted = one(
        z.object({ id: z.string() }),
        await run(sql`INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
          VALUES (${row.studentId}::int, ${row.actorId}::int, 'student', 'task_reminder', ${JSON.stringify(row.payload)}::jsonb,
            ${JSON.stringify(row.target)}::jsonb, ${row.dedupeKey}, true)
          ON CONFLICT (student_id, audience, dedupe_key) DO NOTHING RETURNING id::text AS id`),
      );
      return inserted?.id ?? null;
    },
    async info(studentId, taskId, stepKey) {
      const [found] = await run(sql`SELECT r.created_at AS "lastAt", r.name AS "lastByName",
              COALESCE((SELECT notify_tasks FROM user_preferences WHERE user_id = ${studentId}::int), true) AS "notifyTasks"
            FROM (SELECT 1) x
            LEFT JOIN LATERAL (SELECT n.created_at, NULLIF(btrim(u.name), '') AS name FROM notifications n
                LEFT JOIN users u ON u.id = n.actor_id
              WHERE n.student_id = ${studentId}::int AND n.audience = 'student' AND n.event_code = 'task_reminder'
                AND n.payload->>'taskId' = ${taskId}
                AND (${stepKey ?? null}::text IS NULL OR n.target->>'stepKey' = ${stepKey ?? null}::text)
              ORDER BY n.created_at DESC, n.id DESC LIMIT 1) r ON true`);
      const row = infoRow.parse(found);
      return { lastAt: row.lastAt?.toISOString() ?? null, lastByName: row.lastByName, notifyTasks: row.notifyTasks };
    },
  };
};
