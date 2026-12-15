import "server-only";
import { after } from "next/server";
import { z } from "zod";
import { canRemind } from "@/features/students/lib/stage-tasks";
import type { ChecklistTask } from "@/features/students/types/checklist";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import type { Staff } from "./staff";
import { buildChecklistPage, sqlChecklistStore } from "./student-checklist";
import { deferPush, pushStudentNotification, type Defer, type PushStudent } from "./student-push";

// 27.2 Remind (admin doc 27, Server): staff send a task_reminder row to a student about one To do
// task of the student's active checklist, read the way the page reads it, then push that row. Title
// and target come from the database. requestKey makes a double click or retry one row (replay first).

// Lowercase: the stored taskId and the dedupe key CHECK are lowercase, so an uppercase uuid replays the same row.
const uuid = z.uuid().transform((value) => value.toLowerCase());
export const remindTaskInputSchema = z
  .object({ studentId: z.number().int().positive().max(2147483647), taskId: uuid, requestKey: uuid })
  .strict();
export const taskReminderInfoInputSchema = remindTaskInputSchema.omit({ requestKey: true }).strict();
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

export type TaskReminderStore = {
  /** The taskId of this student's row under the key ('' for a row that isn't a reminder); null when none. */
  replayTaskId(studentId: number, dedupeKey: string): Promise<string | null>;
  /** null: not a student. task null: not on the active checklist. */
  activeTask(studentId: number, taskId: string): Promise<{ deactivated: boolean; task: ChecklistTask | null } | null>;
  /** The inserted row's id; null when the key already holds a row. */
  insert(row: ReminderRow): Promise<string | null>;
  info(studentId: number, taskId: string): Promise<TaskReminderInfo>;
};

/** At most 200 code points (the payload-title CHECK, char_length), ending in "…" when cut. */
const TITLE_MAX = 200;
const cut = (text: string) => {
  const points = Array.from(text);
  return points.length <= TITLE_MAX ? text : points.slice(0, TITLE_MAX - 1).join("") + "…";
};

/** The reminder row for a task: stepKey = the first step not approved, else the first; none without steps. */
function reminderRow(task: ChecklistTask, studentId: number, actorId: number, requestKey: string): ReminderRow {
  const step = task.steps.find((s) => s.status !== "completed") ?? task.steps[0];
  return {
    studentId,
    actorId,
    dedupeKey: `remind-${requestKey}`,
    payload: { taskId: task.id, title: { en: cut(task.content.title.en), mm: cut(task.content.title.mm) } },
    target: { kind: "task", id: task.id, stageKey: task.stage, ...(step ? { stepKey: step.stepKey } : {}) },
  };
}

/** The error's code as a log token, never its message (a database message can quote values). */
const codeOf = (error: unknown) => {
  const code = prop(error, "code");
  return typeof code === "string" && /^\w{1,10}$/.test(code) ? code : "-";
};

export function createTaskReminderActions({
  getStaff,
  store = sqlTaskReminderStore(db),
  defer = after,
  pushStudent = pushStudentNotification,
  log = (line) => console.error(line),
}: {
  getStaff: () => Promise<Pick<Staff, "userId"> | null>;
  store?: TaskReminderStore;
  defer?: Defer;
  pushStudent?: PushStudent;
  log?: (line: string) => void;
}) {
  const push = deferPush(defer, pushStudent);

  async function remind(staffId: number, { studentId, taskId, requestKey }: z.output<typeof remindTaskInputSchema>): Promise<RemindTaskResult> {
    const dedupeKey = `remind-${requestKey}`;
    const replay = (stored: string): RemindTaskResult =>
      stored === taskId ? { ok: true } : { ok: false, error: "INVALID" };
    const stored = await store.replayTaskId(studentId, dedupeKey);
    if (stored !== null) return replay(stored);
    const found = await store.activeTask(studentId, taskId);
    if (!found) return { ok: false, error: "NOT_FOUND" };
    if (found.deactivated) return { ok: false, error: "STUDENT_DEACTIVATED" };
    if (!found.task) return { ok: false, error: "NOT_FOUND" };
    if (!canRemind(found.task)) return { ok: false, error: "NOT_TODO" };
    const id = await store.insert(reminderRow(found.task, studentId, staffId, requestKey));
    if (id === null) return replay((await store.replayTaskId(studentId, dedupeKey)) ?? "");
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
      log(`task_reminders.remind_failed code=${codeOf(error)}`);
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
      return { ok: true, ...(await store.info(parsed.data.studentId, parsed.data.taskId)) };
    } catch (error) {
      log(`task_reminders.info_failed code=${codeOf(error)}`);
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
    async replayTaskId(studentId, dedupeKey) {
      const row = one(
        z.object({ taskId: z.string() }),
        await run(sql`SELECT COALESCE(payload->>'taskId', '') AS "taskId" FROM notifications
          WHERE student_id = ${studentId}::int AND audience = 'student' AND dedupe_key = ${dedupeKey}`),
      );
      return row?.taskId ?? null;
    },
    async activeTask(studentId, taskId) {
      const user = one(
        z.object({ deactivated: z.boolean() }),
        await run(sql`SELECT ("deactivatedAt" IS NOT NULL) AS deactivated FROM users
          WHERE id = ${studentId}::int AND role = 'student'`),
      );
      if (!user) return null;
      // Deactivated wins over any checklist state (no active journey included).
      if (user.deactivated) return { deactivated: true, task: null };
      // The page's read of the active checklist, so the answer matches the pill.
      const header = await checklists.header(studentId, "active");
      if (!header) return null;
      const tree =
        header.journey_id && header.checklist_id ? await checklists.tree(header.checklist_id, header.journey_id) : null;
      const task = buildChecklistPage(header, tree).checklist?.tasks.find((t) => t.id === taskId) ?? null;
      return { deactivated: false, task };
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
    async info(studentId, taskId) {
      const [found] = await run(sql`SELECT r.created_at AS "lastAt", r.name AS "lastByName",
              COALESCE((SELECT notify_tasks FROM user_preferences WHERE user_id = ${studentId}::int), true) AS "notifyTasks"
            FROM (SELECT 1) x
            LEFT JOIN LATERAL (SELECT n.created_at, NULLIF(btrim(u.name), '') AS name FROM notifications n
                LEFT JOIN users u ON u.id = n.actor_id
              WHERE n.student_id = ${studentId}::int AND n.audience = 'student' AND n.event_code = 'task_reminder'
                AND n.payload->>'taskId' = ${taskId}
              ORDER BY n.created_at DESC, n.id DESC LIMIT 1) r ON true`);
      const row = infoRow.parse(found);
      return { lastAt: row.lastAt?.toISOString() ?? null, lastByName: row.lastByName, notifyTasks: row.notifyTasks };
    },
  };
};
