import "server-only";
import { z } from "zod";
import {
  bookingActionInputSchema,
  meetingLinkInputSchema,
  type BookingActionError,
  type BookingActionResult,
} from "@/features/consultations/types";
import { postChatEvent } from "./chat-events";
import { bookingNotification, storedBookingNotification, type StoredBookingNotification } from "./notifications";
import { bookingRow, bookingSelect, gridHours } from "./consultations";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { dbTransact, type RunSql } from "./sql";
import { applicationStartSql, latestRecord, recordInTx, sqlStepRecordTx } from "./step-records";
import { guardedWrite, isStudentDeactivated } from "./student-active";
import { after } from "next/server";
import { deferPush, pushStudentNotification, storedForPush, type Defer, type PushStudent } from "./student-push";

// Staff actions on a booking and the My Work tile count (feature doc 03.5). Both purposes take the
// actions; Complete on an interview practice (09.0, 10 Q9) runs completePractice instead.

type GetStaff = () => Promise<{ userId: number } | null>;
export type BookingAction = "complete" | "no_show" | "delayed";

export type BookingStore = {
  /**
   * One conditional UPDATE ... RETURNING; the booking row, or null when no row matched. 27.1: on
   * Complete / No-show the row carries `notificationId`, the student row this statement inserted (null
   * when its key already existed).
   */
  update(
    action: BookingAction | "link",
    bookingId: string,
    userId: number,
    link?: string | null,
    /** 19.1: Complete / No-show write the student's row in the same statement; this is its notified. */
    notify?: boolean,
  ): Promise<unknown>;
  /** The booking row plus `started` (starts_at <= now()), or null. */
  find(bookingId: string): Promise<unknown>;
  /** Open bookings in today's Yangon grid hours. */
  todayOpen(): Promise<unknown>;
  /**
   * Completes an open, started practice booking (journey then booking locked) and writes
   * practice_done when it counts (practiceCounts); the booking row, or null when none matched.
   */
  completePractice(bookingId: string, userId: number): Promise<unknown>;
  /** 19.3: the booking's stored student row for Complete / No-show (id, who wrote it, its notified), or null. */
  notification(
    bookingId: string,
    event: "booking_completed" | "booking_no_show",
  ): Promise<StoredBookingNotification | null>;
};

const YANGON = "Asia/Yangon";
const sql = Prisma.sql;
// startsAt rides along for the 13.3 chat event.
const STARTED = sql`b.starts_at <= now() AS started, b.starts_at AS "startsAt"`;
const OPEN = sql`b.status IN ('scheduled', 'delayed')`;
const ANY_PURPOSE = sql`b.purpose IN ('consultation', 'interview_practice')`;
/**
 * A booking the Consultations count counts (open, either purpose, on the grid hours), on booking `b`;
 * callers add the day window. Shared with the 20.1 dashboard's Consultation and Outcome rows.
 */
export const ANY_PURPOSE_COUNTED = sql`${OPEN} AND ${ANY_PURPOSE}
  AND extract(hour FROM b.starts_at AT TIME ZONE ${YANGON}) BETWEEN ${gridHours.first} AND ${gridHours.last}`;

const change: Record<
  BookingAction | "link",
  (userId: number, link: string | null) => Prisma.Sql
> = {
  // A practice completes through completePractice. A consultation may complete before its start
  // time (user, 2026-12-09); No-show still waits for it.
  complete: (userId) =>
    sql`SET status = 'completed', completed_at = now(), completed_by = ${userId}
      WHERE ${OPEN} AND b.purpose = 'consultation'`,
  no_show: () =>
    sql`SET status = 'no_show' WHERE ${OPEN} AND b.starts_at <= now() AND ${ANY_PURPOSE}`,
  delayed: () => sql`SET status = 'delayed' WHERE b.status = 'scheduled' AND ${ANY_PURPOSE}`,
  link: (_, link) =>
    sql`SET meeting_link = ${link} WHERE ${OPEN} AND b.mode = 'online' AND ${ANY_PURPOSE}`,
};

/** The SQL store on a client; a transaction client lets the SQL be checked against Neon and rolled back. */
export const sqlStore = (
  client: Pick<typeof db, "$queryRaw">,
): BookingStore => ({
  async update(action, bookingId, userId, link, notify = false) {
    const event = action === "complete" ? "booking_completed" : action === "no_show" ? "booking_no_show" : null;
    const write = async (c: Pick<typeof db, "$queryRaw">) => {
      const rows = await c.$queryRaw<unknown[]>`
        WITH b AS (
          UPDATE booking b ${change[action](userId, link ?? null)} AND b.id = ${bookingId}::uuid
            AND ${ANY_PURPOSE}
          RETURNING b.*)
          ${event ? sql`, note AS (${bookingNotification(sql`SELECT id FROM b`, { event, actorId: userId, notified: notify })})` : Prisma.empty}
        ${bookingSelect(sql`b`, event ? sql`${STARTED}, (SELECT id::text FROM note) AS "notificationId"` : STARTED)}`;
      return rows[0] ?? null;
    };
    // 16.1: Delayed and the meeting link serve a call still to come, so a deactivated student
    // refuses them (journeys, then users: the delete's order). Complete and No-show on a past
    // booking still record (user decision).
    if (action !== "delayed" && action !== "link") return write(client);
    const [owner] = await client.$queryRaw<unknown[]>(sql`
      SELECT j.student_id AS "studentId" FROM booking b JOIN student_journeys j ON j.id = b.journey_id
      WHERE b.id = ${bookingId}::uuid AND ${ANY_PURPOSE}`);
    const parsed = z.object({ studentId: z.number().int() }).safeParse(owner);
    if (!parsed.success) return write(client);
    return guardedWrite(client, parsed.data.studentId, write);
  },
  async find(bookingId) {
    const rows = await client.$queryRaw<unknown[]>`
      ${bookingSelect(sql`booking b`, STARTED)} WHERE b.id = ${bookingId}::uuid AND ${ANY_PURPOSE}`;
    return rows[0] ?? null;
  },
  async todayOpen() {
    const [row] = await client.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM booking b
      WHERE ${ANY_PURPOSE_COUNTED}
        AND b.starts_at >= (now() AT TIME ZONE ${YANGON})::date::timestamp AT TIME ZONE ${YANGON}
        AND b.starts_at < ((now() AT TIME ZONE ${YANGON})::date + 1)::timestamp AT TIME ZONE ${YANGON}`;
    return row?.count;
  },
  completePractice: (bookingId, userId) =>
    dbTransact((run) => completePracticeTx(run, bookingId, userId)),
  notification: (bookingId, event) =>
    storedBookingNotification((query) => client.$queryRaw<unknown[]>(query), bookingId, event),
});
const dbStore = sqlStore(db);

/**
 * A completed practice counts (writes practice_done) only when the active school-interview step is
 * current, has no practice_done yet, and the booking was made in the current application.
 */
export function practiceCounts(p: {
  stepStatus: string | null;
  hasPractice: boolean;
  bookedAt: string;
  applicationStartedAt: string | null;
}): boolean {
  return (
    p.stepStatus === "current" &&
    !p.hasPractice &&
    p.applicationStartedAt !== null &&
    p.bookedAt >= p.applicationStartedAt
  );
}

const isoText = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());

async function completePracticeTx(run: RunSql, bookingId: string, userId: number) {
  await run(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
  const journeys = await run(sql`
    SELECT j.id FROM booking b JOIN student_journeys j ON j.id = b.journey_id
    WHERE b.id = ${bookingId}::uuid AND b.purpose = 'interview_practice' FOR UPDATE OF j`);
  if (journeys.length === 0) return null;
  await run(sql`SELECT b.id FROM booking b WHERE b.id = ${bookingId}::uuid AND b.purpose = 'interview_practice' FOR UPDATE`);
  const [done] = await run(sql`
    WITH b AS (
      UPDATE booking b SET status = 'completed', completed_at = now(), completed_by = ${userId}
      WHERE ${OPEN} AND b.starts_at <= now() AND b.purpose = 'interview_practice'
        AND b.id = ${bookingId}::uuid
      RETURNING b.*)
    ${bookingSelect(sql`b`, STARTED)}`);
  if (!done) return null;

  const [ctx] = await run(sql`
    SELECT j.id AS "journeyId", j.student_id AS "studentId", j.active_checklist_id::text AS "activeId",
      b.created_at AS "bookedAt", s.id::text AS "stepId", s.status::text AS "stepStatus"
    FROM booking b JOIN student_journeys j ON j.id = b.journey_id AND j.status = 'active'
      LEFT JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
        AND ct.journey_id = j.id AND ct.task_key = 'university-application'
      LEFT JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = 'school-interview'
    WHERE b.id = ${bookingId}::uuid AND b.purpose = 'interview_practice'`);
  if (!ctx) return done;
  const c = z
    .object({
      journeyId: z.string(),
      studentId: z.number().int(),
      activeId: z.string().nullable(),
      // Old consultation rows may have no created_at; a practice always has one.
      bookedAt: isoText.nullable(),
      stepId: z.string().nullable(),
      stepStatus: z.string().nullable(),
    })
    .parse(ctx);
  if (!c.activeId || !c.stepId || !c.bookedAt) return done;
  // The current application started on the oldest checklist of the same-application run (N2).
  const { startedAt } = z
    .object({ startedAt: isoText.nullable() })
    .parse((await run(applicationStartSql(c.journeyId)))[0] ?? { startedAt: null });
  const counts = practiceCounts({
    stepStatus: c.stepStatus,
    hasPractice: (await latestRecord(run, c.journeyId, "school-interview", "practice_done")) !== null,
    bookedAt: c.bookedAt,
    applicationStartedAt: startedAt,
  });
  if (counts)
    await recordInTx(
      sqlStepRecordTx(run),
      {
        stepId: c.stepId,
        studentId: c.studentId,
        kind: "practice_done",
        outcome: null,
        details: { bookingId },
        requestId: randomUUID(),
        expectedLatestId: null,
      },
      userId,
      { fromCompleteBooking: true },
    );
  return done;
}

const stateRow = bookingRow.extend({ started: z.boolean() });
const reached: Record<BookingAction, string> = {
  complete: "completed",
  no_show: "no_show",
  delayed: "delayed",
};

/** Nothing was updated: the booking's current state decides between ok (already done) and a code. */
function explain(
  action: BookingAction | "link",
  found: unknown,
): BookingActionResult {
  if (!found) return { ok: false, code: "NOT_FOUND" };
  const { started, ...booking } = stateRow.parse(found);
  const open = booking.status === "scheduled" || booking.status === "delayed";
  let code: BookingActionError = "BOOKING_CLOSED";
  if (action === "link") {
    if (booking.mode !== "online") code = "NOT_ONLINE";
  } else if (booking.status === reached[action]) {
    return { ok: true, booking };
  } else if (open && !started && action !== "delayed") {
    code = "NOT_STARTED";
  }
  return { ok: false, code };
}

// The booking a write returned, as the chat event needs it (27.1: and the student row it inserted).
const eventRow = bookingRow.pick({ id: true, studentId: true, mode: true, purpose: true }).extend({
  startsAt: z.coerce.date().transform((at) => at.toISOString()),
  notificationId: z.string().nullish(),
});

export function createBookingActions({
  getStaff,
  store = dbStore,
  postEvent = postChatEvent,
  defer = after,
  pushStudent = pushStudentNotification,
}: {
  getStaff: GetStaff;
  store?: BookingStore;
  postEvent?: typeof postChatEvent;
  /** 27.1: schedules the push after the response (`after`; tests run it themselves). */
  defer?: Defer;
  pushStudent?: PushStudent;
}) {
  const push = deferPush(defer, pushStudent);
  /**
   * 13.3: after a Complete or No-show write resolved, on consultations only (a practice posts no
   * line). The student is the booking's journey owner. The line is silent; 27.1: `notificationId`
   * (the row this call inserted and ticked, or an own replay's notified row) is pushed. Never throws.
   */
  async function postOutcome(action: BookingAction | "link", written: unknown, staffId: number, notificationId: string | null) {
    if (action !== "complete" && action !== "no_show") return;
    // safeParse: the write already committed, so a bad row must never turn it into an error.
    const parsed = eventRow.safeParse(written);
    if (!parsed.success || parsed.data.purpose !== "consultation") return;
    const b = parsed.data;
    await postEvent(b.studentId, {
      kind: action === "complete" ? "consultation_completed" : "consultation_no_show",
      bookingId: b.id,
      startsAt: b.startsAt,
      mode: b.mode,
      actorId: staffId,
    });
    if (notificationId) push({ studentId: b.studentId, notificationId, actorId: staffId });
  }

  async function run(
    action: BookingAction | "link",
    input: unknown,
  ): Promise<BookingActionResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed =
      action === "link"
        ? meetingLinkInputSchema.safeParse(input)
        : bookingActionInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { bookingId, link, notifyStudent } = { link: undefined, notifyStudent: false, ...parsed.data };
    let updated: unknown;
    try {
      updated = await store.update(action, bookingId, staff.userId, link, notifyStudent);
    } catch (error) {
      if (isStudentDeactivated(error)) return { ok: false, code: "STUDENT_DEACTIVATED" };
      throw error;
    }
    if (!updated) {
      const found = await store.find(bookingId);
      const practice = stateRow.safeParse(found);
      if (
        action === "complete" &&
        practice.success &&
        practice.data.purpose === "interview_practice"
      ) {
        const done = await store.completePractice(bookingId, staff.userId);
        if (done) return { ok: true, booking: bookingRow.parse(done) };
      }
      const result = explain(action, found);
      // 19.3: already done by this staff member (its stored row says so): re-post the line (same id);
      // 27.1: its stored row pushes again when notified, never by this retry's tick. Someone else's
      // action posts nothing.
      if (result.ok && (action === "complete" || action === "no_show")) {
        const stored = await storedForPush(() =>
          store.notification(bookingId, action === "complete" ? "booking_completed" : "booking_no_show"),
        );
        if (stored?.actorId === staff.userId)
          await postOutcome(action, found, staff.userId, stored.notified ? stored.id : null);
      }
      return result;
    }
    const booking = bookingRow.parse(updated);
    const inserted = eventRow.safeParse(updated);
    const noteId = inserted.success && notifyStudent ? (inserted.data.notificationId ?? null) : null;
    await postOutcome(action, updated, staff.userId, noteId);
    return { ok: true, booking };
  }
  return {
    completeBooking: (input: unknown) => run("complete", input),
    markNoShow: (input: unknown) => run("no_show", input),
    markDelayed: (input: unknown) => run("delayed", input),
    setMeetingLink: (input: unknown) => run("link", input),
  };
}

/** GET /api/consultations/today: { count } of today's open bookings. Staff only. */
export async function consultationTodayResponse({
  getStaff,
  store = dbStore,
}: {
  getStaff: GetStaff;
  store?: BookingStore;
}): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (!(await getStaff()))
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  return Response.json(
    {
      count: z
        .number()
        .int()
        .parse(await store.todayOpen()),
    },
    { headers },
  );
}
