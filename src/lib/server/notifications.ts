import "server-only";
import { z } from "zod";
import type { InboxThread } from "@/features/inbox/types";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { readThreadRows, sqlInboxStudents } from "./inbox";
import { prop } from "./pg-errors";
import { runDb, type RunSql } from "./sql";

// Staff bell (19.1, admin doc "Staff bell"): stored staff rows (written by meetta-v3) resolved at read
// time to their recipients, plus message rows computed from the Inbox's Waiting read. Every read and
// write goes through forStaff; the staff id always comes from the session.

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;
export type WaitingMessage = { studentId: number; studentName: string; lastAt: string };

export const PAGE_SIZE = 20;
const sql = Prisma.sql;
const headers = { "Cache-Control": "no-store" };
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/**
 * The one recipients rule, on a student id expression: the student is active, and the staff member
 * owns their active journey, or no active staff member owns it (then every active staff member).
 */
export const forStaff = (studentId: Prisma.Sql, staffId: number) => sql`(
  EXISTS (SELECT 1 FROM users rs WHERE rs.id = ${studentId} AND rs.role = 'student' AND rs."deactivatedAt" IS NULL)
  AND (
    EXISTS (SELECT 1 FROM student_journeys rj WHERE rj.student_id = ${studentId} AND rj.status = 'active'
      AND rj.owner_id = ${staffId}::int)
    OR NOT EXISTS (SELECT 1 FROM student_journeys rj JOIN users ro ON ro.id = rj.owner_id
        AND ro.role IN ('admin', 'super_admin') AND ro."deactivatedAt" IS NULL
      WHERE rj.student_id = ${studentId} AND rj.status = 'active')))`;

/** A timestamptz as the ISO string payloads carry (UTC, milliseconds, Z). */
export const isoUtc = (at: Prisma.Sql) => sql`to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export type BookingNotification = {
  event:
    | "booking_staff_booked"
    | "booking_completed"
    | "booking_no_show"
    | "booking_staff_moved"
    | "booking_staff_cancelled"
    | "booking_staff_practice";
  actorId: number;
  notified: boolean;
  /** booking_staff_moved: the moved consultation_outcomes row (the dedupe key) and the old start. */
  move?: { id: string; fromStartsAt: string };
  /** 36.5 booking_staff_practice on a move: the old practice's start (payload only; keyed by the new booking). */
  fromStartsAt?: string;
};

/**
 * A booking event's student row (19.1) for the bookings `ids` selects, in the writer's statement or
 * transaction: consultations of an active student only (a past booking of a deactivated student
 * still records, with no row); a replay or a second entry point hits the dedupe key.
 */
const bookingSuffix = {
  booking_staff_booked: "booked",
  booking_completed: "completed",
  booking_no_show: "no_show",
  booking_staff_moved: "moved",
  booking_staff_cancelled: "staff_cancelled",
  booking_staff_practice: "staff_practice",
} as const;

/** 36.5: the two staff events that also cover interview practice; the other four stay consultation-only. */
const ANY_PURPOSE_EVENTS: readonly BookingNotification["event"][] = ["booking_staff_cancelled", "booking_staff_practice"];
const purposeFilter = (event: BookingNotification["event"], b: string) =>
  ANY_PURPOSE_EVENTS.includes(event) ? Prisma.empty : sql`AND ${Prisma.raw(b)}.purpose = 'consultation'`;

/**
 * 36.5 target (edge-cases B1: a `booking` target opens the consultation-call page, consultations only): a
 * practice targets the active checklist's school-interview step; without that step the plan page (a student
 * row may not target `student`, CHECK notifications_target).
 */
const practiceAwareTarget = sql`CASE WHEN nb.purpose = 'consultation' THEN jsonb_build_object('kind', 'booking', 'id', nb.id::text)
      ELSE COALESCE(
        (SELECT jsonb_build_object('kind', 'task', 'id', nt.id::text, 'stageKey', COALESCE(nt.stage_key, nt.stage::text),
            'stepKey', ns.step_key)
          FROM student_checklist_tasks nct JOIN tasks nt ON nt.id = nct.task_id
            JOIN task_steps ns ON ns.task_id = nt.id AND ns.step_key = 'school-interview'
          WHERE nct.checklist_id = nj.active_checklist_id AND nct.journey_id = nj.id
          -- One per checklist (protected key); ORDER BY the step id, the tie-break staff-bookings and student-detail use.
          ORDER BY ns.id LIMIT 1),
        jsonb_build_object('kind', 'plan', 'id', nj.id)) END`;

export const bookingNotification = (ids: Prisma.Sql, { event, actorId, notified, move, fromStartsAt }: BookingNotification) => {
  const suffix = bookingSuffix[event];
  const from = move?.fromStartsAt ?? fromStartsAt;
  return sql`INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
    SELECT nj.student_id, ${actorId}::int, 'student', ${event},
      jsonb_build_object('bookingId', nb.id::text, 'startsAt', ${isoUtc(sql`nb.starts_at`)}, 'mode', nb.mode::text)
        ${from ? sql`|| jsonb_build_object('fromStartsAt', ${from}::text)` : Prisma.empty},
      ${ANY_PURPOSE_EVENTS.includes(event) ? practiceAwareTarget : sql`jsonb_build_object('kind', 'booking', 'id', nb.id::text)`},
      ${move ? sql`${`move-${move.id.toLowerCase()}`}` : sql`'booking-' || nb.id::text || ${`-${suffix}`}`}, ${notified}::boolean
    FROM booking nb JOIN student_journeys nj ON nj.id = nb.journey_id
      JOIN users nu ON nu.id = nj.student_id AND nu.role = 'student' AND nu."deactivatedAt" IS NULL
    WHERE nb.id IN (${ids}) ${purposeFilter(event, "nb")}
    ON CONFLICT DO NOTHING
    RETURNING id::text AS id`;
};

/** 27.1: the one `id` of a notifications INSERT ... RETURNING (null on a conflict) or a lookup (null when none). */
export const insertedNotificationId = (rows: unknown[]) => {
  const parsed = z.object({ id: z.string() }).safeParse(rows[0]);
  return parsed.success ? parsed.data.id : null;
};

const storedRow = z.object({ id: z.string(), actorId: z.number().int(), notified: z.boolean() });
export type StoredBookingNotification = z.infer<typeof storedRow>;

/**
 * 19.3: a booking's stored student row (its id, who wrote it, its notified), or null: a replay
 * re-posts and pushes (27.1) only for the staff member who wrote it, with the tick it stored.
 * `moveId`: booking_staff_moved rows are keyed by the moved consultation_outcomes row.
 */
export async function storedBookingNotification(
  run: RunSql,
  bookingId: string,
  event: BookingNotification["event"],
  moveId?: string,
): Promise<StoredBookingNotification | null> {
  const key =
    event === "booking_staff_moved"
      ? `move-${(moveId ?? "").toLowerCase()}`
      : `booking-${bookingId.toLowerCase()}-${bookingSuffix[event]}`;
  const [row] = await run(sql`
    SELECT n.id::text AS id, n.actor_id AS "actorId", n.notified FROM notifications n
    WHERE n.student_id = (SELECT j.student_id FROM booking b JOIN student_journeys j ON j.id = b.journey_id
        WHERE b.id = ${bookingId}::uuid ${purposeFilter(event, "b")})
      AND n.audience = 'student' AND n.dedupe_key = ${key}`);
  const parsed = storedRow.safeParse(row);
  return parsed.success ? parsed.data : null;
}

const n = Prisma.raw("n.student_id");
const readBy = (staffId: number) =>
  sql`EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = ${staffId}::int)`;

export type NotificationStore = {
  /** Up to `limit` visible rows, newest first, below `before`; `unreadOnly`: none this staff member read. */
  page(staffId: number, before: string | null, limit: number, unreadOnly: boolean): Promise<unknown[]>;
  unread(staffId: number): Promise<number>;
  /** Reads only for visible rows; a repeat is a no-op. */
  markRead(staffId: number, ids: string[]): Promise<void>;
  markAll(staffId: number, upToId: string): Promise<void>;
};

export const sqlNotificationStore = (run: RunSql): NotificationStore => ({
  page: (staffId, before, limit, unreadOnly) =>
    run(sql`
      SELECT n.id::text, n.event_code AS "eventCode", n.student_id AS "studentId", s.name::text AS "studentName",
        n.payload AS params, n.target, n.created_at AS "createdAt", ${readBy(staffId)} AS read
      FROM notifications n JOIN users s ON s.id = n.student_id
      WHERE n.audience = 'staff' AND ${forStaff(n, staffId)}
        ${before ? sql`AND n.id < ${before}::bigint` : Prisma.empty}
        ${unreadOnly ? sql`AND NOT ${readBy(staffId)}` : Prisma.empty}
      ORDER BY n.id DESC LIMIT ${limit}`),
  async unread(staffId) {
    const [row] = await run(sql`
      SELECT count(*)::int AS count FROM notifications n
      WHERE n.audience = 'staff' AND ${forStaff(n, staffId)} AND NOT ${readBy(staffId)}`);
    return z.object({ count: z.number().int() }).parse(row).count;
  },
  async markRead(staffId, ids) {
    await run(sql`
      INSERT INTO notification_reads (notification_id, user_id)
      SELECT n.id, ${staffId}::int FROM notifications n
      WHERE n.audience = 'staff' AND n.id = ANY(${ids}::bigint[]) AND ${forStaff(n, staffId)}
      ON CONFLICT DO NOTHING`);
  },
  async markAll(staffId, upToId) {
    await run(sql`
      INSERT INTO notification_reads (notification_id, user_id)
      SELECT n.id, ${staffId}::int FROM notifications n
      WHERE n.audience = 'staff' AND n.id <= ${upToId}::bigint AND ${forStaff(n, staffId)}
        AND NOT ${readBy(staffId)}
      ON CONFLICT DO NOTHING`);
  },
});
const dbStore = sqlNotificationStore(runDb);

/** 13.6: a message row needs the thread Waiting and student messages this staff member hasn't read. */
export const showsMessage = (t: Pick<InboxThread, "waiting" | "unread" | "lastMessage">) =>
  t.waiting && t.lastMessage !== null && t.unread > 0;

/** Students in the staff member's recipient set whose Inbox thread shows a message row (showsMessage). */
export async function waitingMessages(staffId: number): Promise<WaitingMessage[]> {
  const students = await sqlInboxStudents(db)("");
  const waiting = (await readThreadRows(students, staffId)).filter(showsMessage);
  if (waiting.length === 0) return [];
  const ids = waiting.map((t) => t.studentId);
  const mine = new Set(
    z
      .array(z.object({ id: z.number().int() }))
      .parse(await runDb(sql`SELECT u.id FROM unnest(${ids}::int[]) AS u(id) WHERE ${forStaff(Prisma.raw("u.id"), staffId)}`))
      .map((r) => r.id),
  );
  return waiting
    .filter((t) => mine.has(t.studentId))
    .map((t) => ({ studentId: t.studentId, studentName: t.name, lastAt: t.lastMessage?.at ?? "" }));
}

const id = z.string().regex(/^[1-9]\d{0,17}$/);
const itemSchema = z.object({
  id,
  eventCode: z.string(),
  studentId: z.number().int(),
  studentName: z.string(),
  params: z.record(z.string(), z.unknown()),
  target: z.record(z.string(), z.unknown()),
  createdAt: z.coerce.date().transform((d) => d.toISOString()),
  read: z.boolean(),
});
export type NotificationItem = z.output<typeof itemSchema>;
/** GET /api/notifications. `unreadCount`/`messages` are null when Stream failed (the bell shows "–"). */
export type NotificationsPage = {
  unreadCount: number | null;
  messages: WaitingMessage[] | null;
  items: NotificationItem[];
  nextBefore: string | null;
};

type Deps = {
  getStaff: GetStaff;
  store?: NotificationStore;
  messages?: (staffId: number) => Promise<WaitingMessage[]>;
  logError?: LogError;
};

const query = z.object({ before: id.optional(), show: z.enum(["all", "unread"]).default("all") });

/**
 * GET /api/notifications?before=<id>&show=all|unread → NotificationsPage. Staff only (401). `unread`
 * limits the stored rows only; unreadCount and the message rows are the same in both. They are read
 * on the first page only (no `before`); later pages return them as null.
 */
export async function notificationsResponse(
  params: URLSearchParams,
  { getStaff, store = dbStore, messages = waitingMessages, logError = defaultLogError }: Deps,
): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const parsed = query.safeParse({ before: params.get("before") ?? undefined, show: params.get("show") ?? undefined });
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400, headers });
  const { before, show } = parsed.data;

  const first = before === undefined;
  const [rows, unread, waiting] = await Promise.all([
    store.page(staff.userId, before ?? null, PAGE_SIZE + 1, show === "unread"),
    first ? store.unread(staff.userId) : 0,
    first
      ? messages(staff.userId).catch((error: unknown) => {
          logError(`notifications.messages_failed by=${staff.userId}`, error);
          return null;
        })
      : null,
  ]);
  const items = z.array(itemSchema).parse(rows);
  const shown = items.slice(0, PAGE_SIZE);
  const body: NotificationsPage = {
    unreadCount: waiting ? unread + waiting.length : null,
    messages: waiting,
    items: shown,
    nextBefore: items.length > PAGE_SIZE ? (shown.at(-1)?.id ?? null) : null,
  };
  return Response.json(body, { headers });
}

const markReadInput = z.strictObject({ ids: z.array(id).min(1).max(100) });
const markAllInput = z.strictObject({ upToId: id });
export type MarkReadInput = z.input<typeof markReadInput>;
export type MarkAllReadInput = z.input<typeof markAllInput>;
export type MarkReadResult = { ok: true } | { ok: false; code: "FORBIDDEN" | "INVALID" | "FAILED" };

export function createNotificationActions({ getStaff, store = dbStore, logError = defaultLogError }: Deps) {
  async function write<T>(
    schema: z.ZodType<T>,
    input: unknown,
    apply: (staffId: number, data: T) => Promise<void>,
  ): Promise<MarkReadResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    try {
      await apply(staff.userId, parsed.data);
      return { ok: true };
    } catch (error) {
      logError(`notifications.mark_failed by=${staff.userId}`, error);
      return { ok: false, code: "FAILED" };
    }
  }
  return {
    markNotificationsRead: (input: unknown) => write(markReadInput, input, (s, d) => store.markRead(s, d.ids)),
    markAllNotificationsRead: (input: unknown) => write(markAllInput, input, (s, d) => store.markAll(s, d.upToId)),
  };
}
