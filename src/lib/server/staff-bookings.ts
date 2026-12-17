import "server-only";
import { z } from "zod";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent, type PostResult } from "./chat-events";
import { consultationTimezone, isSlotInWindow, toStartsAt } from "./consultation-slots";
import { Prisma } from "./generated/prisma/client";
import { bookingNotification, insertedNotificationId } from "./notifications";
import { isDeadlock, isLockTimeout, isUniqueViolation } from "./pg-errors";
import { dbTransact, type RunSql } from "./sql";
import { latestRecord } from "./step-records";
import { isStudentDeactivated, lockStudentThenCheck } from "./student-active";
import { afterPush, type StudentPush } from "./student-push";

// 36.5 Staff bookings and plan (feature doc 36 "36.5"): staff cancel a booking, book or move an interview
// practice, and log a plan change request for the student, under the student's own rules (meetta-v3
// server/consultation/{repository,practice,change-requests}.ts, server/steps book-practice). Each action is
// one transaction under the 16.1 lock order (the student's active journeys FOR UPDATE, then users FOR SHARE);
// a 5 s lock wait (55P03) or a deadlock answers BUSY. The student's notification row is written in the same
// transaction from the written booking's id; the chat event (consultation cancel only) and the push run
// after the commit. Logs carry ids only.

const sql = Prisma.sql;
const studentId = z.number().int().positive().max(2147483647);
const uuid = z.uuid().transform((id) => id.toLowerCase());
const instant = z.iso.datetime().transform((at) => new Date(at).toISOString());
const mode = z.enum(["online", "office"]);
const slot = { mode, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) };

const cancelSchema = z.strictObject({ studentId, bookingId: uuid, expectedStartsAt: instant });
const bookSchema = z.strictObject({ studentId, ...slot });
const moveSchema = z.strictObject({ studentId, bookingId: uuid, expectedStartsAt: instant, ...slot });
/** The student's change request body (meetta-v3 changeRequestBodySchema) less the journey, plus the student. */
const logSchema = z.strictObject({
  studentId,
  category: z.enum(["route", "school", "start", "finished", "other"]),
  message: z.string().trim().min(1).max(2000).refine((v) => !v.includes("\u0000")),
  backupOptionKey: z.string().min(1).max(100).optional(),
  expectedPlanVersion: z.number().int().positive().max(2147483647),
});

export type CancelBookingInput = z.input<typeof cancelSchema>;
export type BookPracticeInput = z.input<typeof bookSchema>;
export type MovePracticeInput = z.input<typeof moveSchema>;
export type LogPlanChangeInput = z.input<typeof logSchema>;

type Mode = z.infer<typeof mode>;
type Purpose = "consultation" | "interview_practice";
type OpenStatus = "scheduled" | "delayed";
export type StaffBooking = { id: string; startsAt: string; mode: Mode; status: OpenStatus | "cancelled"; purpose: Purpose };
export type OpenBooking = { id: string; startsAt: string; mode: Mode; status: OpenStatus; purpose: Purpose };

type Common = "UNAUTHORIZED" | "INVALID" | "NOT_FOUND" | "STUDENT_DEACTIVATED" | "BUSY";
type SlotCode = "STEP_NOT_OPEN" | "PRACTICE_DONE" | "SLOT_TAKEN" | "SLOT_UNAVAILABLE";
export type CancelBookingResult =
  | { ok: true; booking: StaffBooking }
  | { ok: false; code: Common | "NOT_CANCELLABLE" | "BOOKING_CHANGED" };
export type BookPracticeResult =
  | { ok: true; booking: StaffBooking; replayed: boolean }
  | { ok: false; code: "BOOKING_EXISTS"; openBooking: OpenBooking }
  | { ok: false; code: Common | SlotCode };
export type MovePracticeResult =
  | { ok: true; booking: StaffBooking; replayed: boolean }
  | { ok: false; code: Common | SlotCode | "NOT_PRACTICE" | "BOOKING_CHANGED" };
export type LogPlanChangeResult =
  | { ok: true; requestId: string; replayed: boolean }
  | { ok: false; code: Common | "PLAN_NOT_SENT" | "STALE_PLAN" | "UNKNOWN_BACKUP" | "CHANGE_PENDING" };

export type BookingState = { status: OpenStatus | "completed" | "cancelled" | "no_show"; startsAt: string; mode: Mode; purpose: Purpose };
export type PendingRequest = {
  id: string;
  loggedBy: number | null;
  sourcePlanVersion: number;
  category: string;
  message: string;
  backupOptionKey: string | null;
};
export type ChangeOutcome = { planStatus: string | null; planVersion: number | null; requestId: string | null };
type Logged = Omit<z.output<typeof logSchema>, "studentId">;

export type BookingTx = {
  /** 16.1 lock order, then the student's active journey (role student); null: none. Throws for a deactivated student. */
  lockStudent(studentId: number): Promise<{ journeyId: string; checklistId: string | null } | null>;
  /** One guarded UPDATE (open, unchanged start, this journey) with its booking_staff_cancelled row; null: nothing updated. */
  cancel(journeyId: string, bookingId: string, expectedStartsAt: string, staffId: number): Promise<{ booking: StaffBooking; notificationId: string | null } | null>;
  /** The booking on this journey (any status), or null. */
  booking(journeyId: string, bookingId: string): Promise<BookingState | null>;
  /** The active checklist's school-interview step, or null. */
  interviewStep(checklistId: string): Promise<{ id: string; status: string } | null>;
  practiceDone(journeyId: string): Promise<boolean>;
  /** The journey's open booking of any purpose (one per journey). */
  openBooking(journeyId: string): Promise<OpenBooking | null>;
  /** The journey's booking created just before `bookingId` (created_at, then id; walk-ins have none), or null. */
  bookedBefore(journeyId: string, bookingId: string): Promise<string | null>;
  /** This staff member's booking_staff_practice row for the booking: its id and the move's old start. */
  staffPracticeRow(bookingId: string, staffId: number): Promise<{ id: string; fromStartsAt: string | null } | null>;
  /** Guarded practice insert (grid, window, lead, blocks); null when refused (ON CONFLICT DO NOTHING included). */
  insertPractice(journeyId: string, mode: Mode, startsAt: Date): Promise<StaffBooking | null>;
  /** An open booking of any purpose holds this start. */
  slotTaken(startsAt: Date): Promise<boolean>;
  /** The move's cancel of the old practice (open, unchanged start); false when nothing updated. */
  cancelForMove(journeyId: string, bookingId: string, expectedStartsAt: string): Promise<boolean>;
  notifyPractice(bookingId: string, staffId: number, fromStartsAt?: string): Promise<string | null>;
  /** The journey's pending change request (any version), or null. */
  pendingRequest(journeyId: string): Promise<PendingRequest | null>;
  /** The student's request insert (changeRequestQuery) with logged_by; requestId null when refused. */
  insertChangeRequest(journeyId: string, studentId: number, staffId: number, input: Logged): Promise<ChangeOutcome | null>;
};
export type BookingStore = { transact<T>(fn: (tx: BookingTx) => Promise<T>): Promise<T> };

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  store?: BookingStore;
  push?: (p: StudentPush) => void;
  postEvent?: (studentId: number, event: ChatEvent) => Promise<PostResult>;
  log?: (line: string) => void;
  now?: () => number;
};

/** The move's insert was refused after its cancel: thrown so the cancel rolls back with it. */
class SlotRefused extends Error {
  constructor(readonly code: "SLOT_TAKEN" | "SLOT_UNAVAILABLE") {
    super(code);
  }
}

type Shared = { ok: false; code: "STUDENT_DEACTIVATED" | "BUSY" };

/** Runs `fn` in the store's transaction; the shared refusals become codes, `own` maps an action's own throws. */
async function inTx<T, R = never>(store: BookingStore, fn: (tx: BookingTx) => Promise<T>, own?: (error: unknown) => R | null) {
  try {
    return await store.transact(fn);
  } catch (error) {
    if (isStudentDeactivated(error)) return { ok: false, code: "STUDENT_DEACTIVATED" } as Shared;
    if (isLockTimeout(error) || isDeadlock(error)) return { ok: false, code: "BUSY" } as Shared;
    const mapped = own?.(error);
    if (mapped) return mapped;
    throw error;
  }
}

const same = (a: string, b: string) => Date.parse(a) === Date.parse(b);
const isOpen = (status: BookingState["status"]): status is OpenStatus => status === "scheduled" || status === "delayed";

// --- Cancel -------------------------------------------------------------------------------------

/** Any open booking of the student, any purpose, any time (Q1). A consultation also posts consultation_cancelled. */
export async function cancelBookingForStudent(raw: unknown, deps: Deps): Promise<CancelBookingResult> {
  const { getStaff, store = dbBookingStore, push = afterPush, postEvent = postChatEvent, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const parsed = cancelSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const input = parsed.data;
  const done = await inTx(store, async (tx) => {
    const journey = await tx.lockStudent(input.studentId);
    if (!journey) return { ok: false as const, code: "NOT_FOUND" as const };
    const written = await tx.cancel(journey.journeyId, input.bookingId, input.expectedStartsAt, staff.userId);
    if (written) return { ok: true as const, journeyId: journey.journeyId, ...written };
    // Nothing updated: say why, from a statement after the locks (it sees what a waited-on write committed).
    const b = await tx.booking(journey.journeyId, input.bookingId);
    if (!b) return { ok: false as const, code: "NOT_FOUND" as const };
    if (!isOpen(b.status)) return { ok: false as const, code: "NOT_CANCELLABLE" as const };
    return { ok: false as const, code: "BOOKING_CHANGED" as const };
  });
  if (!done.ok) return done;
  const { booking, notificationId, journeyId } = done;
  log(`cancel_booking_for_student actor=${staff.userId} student=${input.studentId} journey=${journeyId} booking=${booking.id}`);
  if (booking.purpose === "consultation")
    await postEvent(input.studentId, {
      kind: "consultation_cancelled", bookingId: booking.id, startsAt: booking.startsAt, mode: booking.mode, actorId: staff.userId,
    });
  if (notificationId) push({ studentId: input.studentId, notificationId, actorId: staff.userId });
  return { ok: true, booking };
}

// --- Book and move practice -----------------------------------------------------------------------

type PracticeDone = { ok: true; booking: StaffBooking; replayed: boolean; journeyId: string; notificationId: string | null };

/** The student's step rule for book-practice (meetta-v3 actions.ts): school-interview current, no practice_done. */
async function stepRule(tx: BookingTx, journeyId: string, step: { status: string }) {
  if (step.status !== "current") return "STEP_NOT_OPEN" as const;
  if (await tx.practiceDone(journeyId)) return "PRACTICE_DONE" as const;
  return null;
}

/** Interview practice under the student's slot and step rules. Replay: only this staff member's own booking. */
export async function bookPracticeForStudent(raw: unknown, deps: Deps): Promise<BookPracticeResult> {
  const { getStaff, store = dbBookingStore, push = afterPush, log = console.info, now = Date.now } = deps;
  const staff = await getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const parsed = bookSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const input = parsed.data;
  const startsAt = toStartsAt(input.date, input.time);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, code: "INVALID" };
  const done = await inTx(store, async (tx): Promise<PracticeDone | Exclude<BookPracticeResult, { ok: true }>> => {
    const journey = await tx.lockStudent(input.studentId);
    if (!journey?.checklistId) return { ok: false, code: "NOT_FOUND" };
    const step = await tx.interviewStep(journey.checklistId);
    if (!step) return { ok: false, code: "NOT_FOUND" };
    const open = await tx.openBooking(journey.journeyId);
    // Replay (edge-cases B2): the open practice is this slot and mode, and this staff member's row is on it.
    if (open?.purpose === "interview_practice" && open.mode === input.mode && same(open.startsAt, startsAt.toISOString())) {
      const row = await tx.staffPracticeRow(open.id, staff.userId);
      if (row) return { ok: true, booking: open, replayed: true, journeyId: journey.journeyId, notificationId: row.id };
    }
    const refused = await stepRule(tx, journey.journeyId, step);
    if (refused) return { ok: false, code: refused };
    if (open) return { ok: false, code: "BOOKING_EXISTS", openBooking: open };
    if (!isSlotInWindow(input.date, input.time, now())) return { ok: false, code: "SLOT_UNAVAILABLE" };
    const booking = await tx.insertPractice(journey.journeyId, input.mode, startsAt);
    if (!booking) return { ok: false, code: (await tx.slotTaken(startsAt)) ? "SLOT_TAKEN" : "SLOT_UNAVAILABLE" };
    const notificationId = await tx.notifyPractice(booking.id, staff.userId);
    return { ok: true, booking, replayed: false, journeyId: journey.journeyId, notificationId };
  });
  if (!done.ok) return done;
  if (!done.replayed)
    log(`book_practice_for_student actor=${staff.userId} student=${input.studentId} journey=${done.journeyId} booking=${done.booking.id}`);
  if (done.notificationId) push({ studentId: input.studentId, notificationId: done.notificationId, actorId: staff.userId });
  return { ok: true, booking: done.booking, replayed: done.replayed };
}

/** Cancel the open practice and insert the new one in one transaction; a refused slot rolls both back. */
export async function movePracticeForStudent(raw: unknown, deps: Deps): Promise<MovePracticeResult> {
  const { getStaff, store = dbBookingStore, push = afterPush, log = console.info, now = Date.now } = deps;
  const staff = await getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const parsed = moveSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const input = parsed.data;
  const startsAt = toStartsAt(input.date, input.time);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, code: "INVALID" };
  const done = await inTx(store, async (tx): Promise<PracticeDone | Exclude<MovePracticeResult, { ok: true }>> => {
    const journey = await tx.lockStudent(input.studentId);
    if (!journey?.checklistId) return { ok: false, code: "NOT_FOUND" };
    const step = await tx.interviewStep(journey.checklistId);
    if (!step) return { ok: false, code: "NOT_FOUND" };
    const old = await tx.booking(journey.journeyId, input.bookingId);
    if (!old) return { ok: false, code: "NOT_FOUND" };
    if (old.purpose !== "interview_practice") return { ok: false, code: "NOT_PRACTICE" };
    // Replay first: the old practice is cancelled and the open one is the new slot with this staff member's row from it.
    if (old.status === "cancelled") {
      const open = await tx.openBooking(journey.journeyId);
      if (open?.purpose === "interview_practice" && open.mode === input.mode && same(open.startsAt, startsAt.toISOString())) {
        const row = await tx.staffPracticeRow(open.id, staff.userId);
        // Security #1: the cancelled booking named must be the one this move replaced (the journey's booking made
        // just before the new one: one open booking per journey, so nothing else was booked in between), not
        // another cancelled practice from the same start.
        if (row?.fromStartsAt && same(row.fromStartsAt, input.expectedStartsAt) && (await tx.bookedBefore(journey.journeyId, open.id)) === input.bookingId)
          return { ok: true, booking: open, replayed: true, journeyId: journey.journeyId, notificationId: row.id };
      }
    }
    if (!isOpen(old.status)) return { ok: false, code: "NOT_FOUND" };
    if (!same(old.startsAt, input.expectedStartsAt)) return { ok: false, code: "BOOKING_CHANGED" };
    const refused = await stepRule(tx, journey.journeyId, step);
    if (refused) return { ok: false, code: refused };
    if (old.mode === input.mode && same(old.startsAt, startsAt.toISOString())) return { ok: false, code: "INVALID" };
    if (!isSlotInWindow(input.date, input.time, now())) return { ok: false, code: "SLOT_UNAVAILABLE" };
    if (!(await tx.cancelForMove(journey.journeyId, input.bookingId, input.expectedStartsAt))) {
      const b = await tx.booking(journey.journeyId, input.bookingId);
      return { ok: false, code: b && isOpen(b.status) ? "BOOKING_CHANGED" : "NOT_FOUND" };
    }
    const booking = await tx.insertPractice(journey.journeyId, input.mode, startsAt);
    if (!booking) throw new SlotRefused((await tx.slotTaken(startsAt)) ? "SLOT_TAKEN" : "SLOT_UNAVAILABLE");
    const notificationId = await tx.notifyPractice(booking.id, staff.userId, input.expectedStartsAt);
    return { ok: true, booking, replayed: false, journeyId: journey.journeyId, notificationId };
  }, (error) => (error instanceof SlotRefused ? { ok: false as const, code: error.code } : null));
  if (!done.ok) return done;
  if (!done.replayed)
    log(`move_practice_for_student actor=${staff.userId} student=${input.studentId} journey=${done.journeyId} from=${input.bookingId} booking=${done.booking.id}`);
  if (done.notificationId) push({ studentId: input.studentId, notificationId: done.notificationId, actorId: staff.userId });
  return { ok: true, booking: done.booking, replayed: done.replayed };
}

// --- Log a plan change request --------------------------------------------------------------------

/** The student's request, logged by staff (logged_by): no staff notification, no chat event, nothing to the student. */
export async function logPlanChangeForStudent(raw: unknown, deps: Deps): Promise<LogPlanChangeResult> {
  const { getStaff, store = dbBookingStore, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const parsed = logSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const { studentId: sid, ...input } = parsed.data;
  const done = await inTx(
    store,
    async (tx): Promise<LogPlanChangeResult & { journeyId?: string }> => {
      const journey = await tx.lockStudent(sid);
      if (!journey) return { ok: false, code: "NOT_FOUND" };
      const pending = await tx.pendingRequest(journey.journeyId);
      if (pending) {
        const replay =
          pending.loggedBy === staff.userId &&
          pending.sourcePlanVersion === input.expectedPlanVersion &&
          pending.category === input.category &&
          pending.message === input.message &&
          pending.backupOptionKey === (input.backupOptionKey ?? null);
        return replay ? { ok: true, requestId: pending.id, replayed: true } : { ok: false, code: "CHANGE_PENDING" };
      }
      const out = await tx.insertChangeRequest(journey.journeyId, sid, staff.userId, input);
      if (!out) return { ok: false, code: "NOT_FOUND" };
      if (out.requestId) return { ok: true, requestId: out.requestId, replayed: false, journeyId: journey.journeyId };
      if (out.planStatus !== "sent" && out.planStatus !== "confirmed") return { ok: false, code: "PLAN_NOT_SENT" };
      if (out.planVersion !== input.expectedPlanVersion) return { ok: false, code: "STALE_PLAN" };
      return { ok: false, code: "UNKNOWN_BACKUP" };
    },
    // The one-pending index settles a student request racing this one (hers takes no journey lock).
    (error) => (isUniqueViolation(error) ? { ok: false as const, code: "CHANGE_PENDING" as const } : null),
  );
  if (!done.ok) return done;
  if ("journeyId" in done && done.journeyId)
    log(`log_plan_change_for_student actor=${staff.userId} student=${sid} journey=${done.journeyId} request=${done.requestId}`);
  return { ok: true, requestId: done.requestId, replayed: done.replayed };
}

// --- SQL ----------------------------------------------------------------------------------------

const zone = Prisma.raw(`'${consultationTimezone}'`);
// One open booking per journey and per slot holds whatever the purpose (09.0).
const ANY_PURPOSE = sql`b.purpose IN ('consultation', 'interview_practice')`;
const ACTIVE_STUDENT = sql`JOIN users u ON u.id = j.student_id AND u.role = 'student' AND u."deactivatedAt" IS NULL`;
const blockOverlaps = (start: Prisma.Sql) => sql`EXISTS (
  SELECT 1 FROM consultation_blocks k
  WHERE k.removed_at IS NULL AND k.starts_at < ${start} + interval '45 minutes' AND k.ends_at > ${start})`;
const bookingRow = z.object({
  id: z.string(),
  startsAt: z.date().transform((d) => d.toISOString()),
  mode,
  status: z.enum(["scheduled", "delayed", "cancelled", "completed", "no_show"]),
  purpose: z.enum(["consultation", "interview_practice"]),
});
const BOOKING_COLUMNS = (b: string) => {
  const t = Prisma.raw(b);
  return sql`${t}.id::text AS id, ${t}.starts_at AS "startsAt", ${t}.mode::text AS mode, ${t}.status::text AS status, ${t}.purpose`;
};
const openRow = bookingRow.extend({ status: z.enum(["scheduled", "delayed"]) });
const staffRow = (b: z.infer<typeof bookingRow>): StaffBooking => {
  if (b.status !== "scheduled" && b.status !== "delayed" && b.status !== "cancelled") throw new Error("staff-bookings: unexpected status");
  return { ...b, status: b.status };
};

export function sqlBookingTx(run: RunSql): BookingTx {
  return {
    async lockStudent(sid) {
      // A lock we can't get in 5 s fails the transaction (BUSY) instead of hanging.
      await run(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
      await lockStudentThenCheck(run, sid);
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", j.active_checklist_id::text AS "checklistId"
        FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE j.student_id = ${sid}::int AND j.status = 'active'`);
      return row ? z.object({ journeyId: z.string(), checklistId: z.string().nullable() }).parse(row) : null;
    },
    async cancel(journeyId, bookingId, expectedStartsAt, staffId) {
      // The note is a branch over the UPDATE's RETURNING: a refused or lost race writes none.
      const [row] = await run(sql`
        WITH upd AS (
          UPDATE booking b SET status = 'cancelled'
          FROM student_journeys j ${ACTIVE_STUDENT}
          WHERE b.id = ${bookingId}::uuid AND j.id = b.journey_id AND j.id = ${journeyId}
            AND b.status IN ('scheduled', 'delayed') AND b.starts_at = ${expectedStartsAt}::timestamptz AND ${ANY_PURPOSE}
          RETURNING b.*
        ), note AS (${bookingNotification(sql`SELECT id FROM upd`, { event: "booking_staff_cancelled", actorId: staffId, notified: true })})
        SELECT ${BOOKING_COLUMNS("upd")}, (SELECT id FROM note) AS "notificationId" FROM upd`);
      if (!row) return null;
      const booking = staffRow(bookingRow.parse(row));
      return { booking, notificationId: z.object({ notificationId: z.string().nullable() }).parse(row).notificationId };
    },
    async booking(journeyId, bookingId) {
      const [row] = await run(sql`
        SELECT ${BOOKING_COLUMNS("b")} FROM booking b WHERE b.id = ${bookingId}::uuid AND b.journey_id = ${journeyId} AND ${ANY_PURPOSE}`);
      if (!row) return null;
      const { status, startsAt, mode: m, purpose } = bookingRow.parse(row);
      return { status, startsAt, mode: m, purpose };
    },
    async interviewStep(checklistId) {
      const [row] = await run(sql`
        SELECT s.id::text AS id, s.status::text AS status
        FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = 'school-interview'
        -- One per checklist (protected key); ORDER BY s.id is the tie-break student-detail and notifications share.
        WHERE ct.checklist_id = ${checklistId}::uuid ORDER BY s.id LIMIT 1`);
      return row ? z.object({ id: z.string(), status: z.string() }).parse(row) : null;
    },
    practiceDone: async (journeyId) => (await latestRecord(run, journeyId, "school-interview", "practice_done")) !== null,
    async openBooking(journeyId) {
      const [row] = await run(sql`
        SELECT ${BOOKING_COLUMNS("b")} FROM booking b
        -- any purpose: one open booking per journey (booking_one_open_per_journey)
        WHERE b.journey_id = ${journeyId} AND b.status IN ('scheduled', 'delayed') AND ${ANY_PURPOSE} LIMIT 1`);
      return row ? openRow.parse(row) : null;
    },
    async bookedBefore(journeyId, bookingId) {
      const [row] = await run(sql`
        SELECT b.id::text AS id FROM booking b, booking n
        WHERE n.id = ${bookingId}::uuid AND n.journey_id = ${journeyId} AND n.created_at IS NOT NULL AND ${ANY_PURPOSE}
          AND b.journey_id = n.journey_id AND b.id <> n.id AND b.created_at IS NOT NULL
          AND (b.created_at, b.id) < (n.created_at, n.id)
        ORDER BY b.created_at DESC, b.id DESC LIMIT 1`);
      return row ? z.object({ id: z.string() }).parse(row).id : null;
    },
    async staffPracticeRow(bookingId, staffId) {
      const [row] = await run(sql`
        SELECT n.id::text AS id, n.payload->>'fromStartsAt' AS "fromStartsAt" FROM notifications n
        WHERE n.student_id = (SELECT j.student_id FROM booking b JOIN student_journeys j ON j.id = b.journey_id
            WHERE b.id = ${bookingId}::uuid AND b.purpose = 'interview_practice')
          AND n.audience = 'student' AND n.dedupe_key = ${`booking-${bookingId.toLowerCase()}-staff_practice`}
          AND n.actor_id = ${staffId}::int`);
      return row ? z.object({ id: z.string(), fromStartsAt: z.string().nullable() }).parse(row) : null;
    },
    async insertPractice(journeyId, m, startsAt) {
      // meetta-v3 practiceBookQuery: the Yangon grid (09:00-20:00 on the hour), today to today + 4, the
      // 2-hour lead, no active block; the open-booking indexes refuse quietly (ON CONFLICT DO NOTHING).
      const start = sql`${startsAt}::timestamptz`;
      const local = sql`(${start} AT TIME ZONE ${zone})`;
      const today = sql`(now() AT TIME ZONE ${zone})::date`;
      const [row] = await run(sql`
        INSERT INTO booking AS b (journey_id, mode, starts_at, timezone, purpose)
        SELECT j.id, ${m}, ${start}, ${consultationTimezone}, 'interview_practice'
        FROM student_journeys j ${ACTIVE_STUDENT}
        WHERE j.id = ${journeyId} AND j.status = 'active'
          AND date_trunc('hour', ${local}) = ${local}
          AND extract(hour FROM ${local}) BETWEEN 9 AND 20
          AND ${local}::date BETWEEN ${today} AND ${today} + 4
          AND ${start} >= now() + interval '2 hours'
          AND NOT ${blockOverlaps(start)}
        ON CONFLICT DO NOTHING
        RETURNING ${BOOKING_COLUMNS("b")}`);
      return row ? staffRow(bookingRow.parse(row)) : null;
    },
    async slotTaken(startsAt) {
      const [row] = await run(sql`
        SELECT EXISTS (SELECT 1 FROM booking o WHERE o.starts_at = ${startsAt}::timestamptz
          AND o.status IN ('scheduled', 'delayed') AND o.purpose IN ('consultation', 'interview_practice')) AS taken`);
      return z.object({ taken: z.boolean() }).parse(row).taken;
    },
    async cancelForMove(journeyId, bookingId, expectedStartsAt) {
      const rows = await run(sql`
        UPDATE booking b SET status = 'cancelled'
        FROM student_journeys j ${ACTIVE_STUDENT}
        WHERE b.id = ${bookingId}::uuid AND j.id = b.journey_id AND j.id = ${journeyId}
          AND b.purpose = 'interview_practice' AND b.status IN ('scheduled', 'delayed')
          AND b.starts_at = ${expectedStartsAt}::timestamptz
        RETURNING b.id`);
      return rows.length > 0;
    },
    notifyPractice: async (bookingId, staffId, fromStartsAt) =>
      insertedNotificationId(
        await run(bookingNotification(sql`${bookingId}::uuid`, { event: "booking_staff_practice", actorId: staffId, notified: true, fromStartsAt })),
      ),
    async pendingRequest(journeyId) {
      const [row] = await run(sql`
        SELECT rc.id::text AS id, rc.logged_by AS "loggedBy", rc.source_plan_version AS "sourcePlanVersion",
          rc.category, rc.message, rc.backup_option_key AS "backupOptionKey"
        FROM route_change_requests rc WHERE rc.journey_id = ${journeyId} AND rc.status = 'pending' LIMIT 1`);
      return row
        ? z.object({
            id: z.string(), loggedBy: z.number().nullable(), sourcePlanVersion: z.number(), category: z.string(),
            message: z.string(), backupOptionKey: z.string().nullable(),
          }).parse(row)
        : null;
    },
    async insertChangeRequest(journeyId, sid, staffId, input) {
      // meetta-v3 changeRequestQuery with requested_by the student and logged_by the staff member; no
      // change_requested note (staff made it). The plan row is locked, not changed (a send in flight → STALE_PLAN).
      const key = input.backupOptionKey ?? null;
      const [row] = await run(sql`
        WITH t AS (
          SELECT j.id AS journey_id, p.version AS plan_version, p.status::text AS plan_status,
            (SELECT jsonb_build_object('optionKey', b ->> 'optionKey', 'label', b ->> 'label') FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(p.plan_details -> 'backups') = 'array'
                  THEN p.plan_details -> 'backups' ELSE '[]'::jsonb END) b
              WHERE b ->> 'optionKey' = ${key}::text AND jsonb_typeof(b -> 'label') = 'string'
              LIMIT 1) AS option
          FROM student_journeys j ${ACTIVE_STUDENT}
          LEFT JOIN LATERAL (SELECT * FROM student_plans p WHERE p.journey_id = j.id FOR UPDATE) p ON true
          WHERE j.id = ${journeyId} AND j.student_id = ${sid}::int AND j.status = 'active'
        ), ins AS (
          INSERT INTO route_change_requests
            (journey_id, source_plan_version, category, message, backup_option_key, requested_option, requested_by, logged_by)
          SELECT t.journey_id, t.plan_version, ${input.category}, ${input.message}, ${key}::text, t.option, ${sid}::int, ${staffId}::int
          FROM t
          WHERE t.plan_status IN ('sent', 'confirmed') AND t.plan_version = ${input.expectedPlanVersion}::int
            AND (${key}::text IS NULL OR t.option IS NOT NULL)
          RETURNING id::text AS id
        )
        SELECT t.plan_status AS "planStatus", t.plan_version AS "planVersion", ins.id AS "requestId"
        FROM t LEFT JOIN ins ON true`);
      return row
        ? z.object({ planStatus: z.string().nullable(), planVersion: z.number().nullable(), requestId: z.string().nullable() }).parse(row)
        : null;
    },
  };
}

export const dbBookingStore: BookingStore = {
  transact: (fn) => dbTransact((run) => fn(sqlBookingTx(run))),
};

