import "server-only";
import { z } from "zod";
import {
  changeOutcomeInputSchema,
  consultationOutcomes,
  consultationResults,
  nextActionDue,
  nextActionFor,
  nextActionText,
  recordOutcomeInputSchema,
  rescheduleInputSchema,
  rescheduleSlotError,
  yangonInstant,
  walkInInputSchema,
  type ConsultationOutcome,
  type ConsultationResult,
  type OutcomeResult,
} from "@/features/students/lib/consultation-outcome";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent } from "./chat-events";
import {
  bookingNotification,
  insertedNotificationId,
  storedBookingNotification,
  type BookingNotification,
  type StoredBookingNotification,
} from "./notifications";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation } from "./pg-errors";
import { dbTransact, type RunSql } from "./sql";
import { withOwnerHistory } from "./owner-history";
import { isStudentDeactivated, lockStudentThenCheck } from "./student-active";
import { after } from "next/server";
import { deferPush, pushStudentNotification, storedForPush, type Defer, type PushStudent } from "./student-push";

// Consultation outcome, reschedule and walk-in (feature doc 02.7; walk-in keeps 04.1's rules).
// Each write is one transaction that locks first: the booking row for record, change and reschedule,
// the journey row for a walk-in. Staff ids come only from the session. Any staff member may act.
// 16.1 (user decision): Completed, No-show and Change outcome on a past booking still record for a
// deactivated student, outcome only: no next action and no owner fill (studentClosed). A move and a
// walk-in are refused (guardStudent, before the booking).

type GetStaff = () => Promise<{ userId: number } | null>;
type BookingStatus = "scheduled" | "delayed" | "completed" | "cancelled" | "no_show";

/** The booking's latest outcome row; `fresh` = recorded under 60 s ago (the retry window). */
export type LatestOutcome = {
  result: ConsultationResult;
  outcome: ConsultationOutcome | null;
  routeId: string | null;
  notes: string | null;
  recordedBy: number;
  fresh: boolean;
  /** 19.3: the row id and, on a move, its times (a reschedule retry re-posts its line). */
  id: string;
  previousStartsAt: string | null;
  newStartsAt: string | null;
};

/** The locked booking, read after the lock. `started`: starts_at <= now(). */
export type LockedBooking = {
  bookingId: string;
  journeyId: string;
  status: BookingStatus;
  startsAt: string;
  started: boolean;
  /** The journey's plan was sent (sent or confirmed). */
  planSent: boolean;
  latest: LatestOutcome | null;
  /** 09.0: a practice booking takes no outcome and is never rescheduled here. */
  purpose: "consultation" | "interview_practice";
  mode: "online" | "office";
};

export type LockedJourney = { journeyId: string; planSent: boolean };
/**
 * 04.1 walk-in state of the locked journey for the chosen time. `recorded`: the latest `completed`
 * outcome row of a completed booking at that time (a retry if it matches the request), else null.
 */
export type WalkInState = { future: boolean; open: boolean; recorded: LatestOutcome | null; done: boolean };

export type OutcomeRow = {
  bookingId: string;
  journeyId: string;
  result: ConsultationResult;
  outcome: ConsultationOutcome | null;
  routeId: string | null;
  notes: string | null;
  previousStartsAt: string | null;
  newStartsAt: string | null;
  recordedBy: number;
};

export type OutcomeTx = {
  /**
   * 16.1: locks the student's active journeys, then reads their users row FOR SHARE (the mobile
   * delete's order); throws StudentDeactivatedError for a deactivated student. Called first, before
   * any booking lock.
   */
  guardStudent(studentId: number): Promise<void>;
  /** Locks the booking of `studentId`'s active journey (role = 'student'); null when none matches. */
  lockBooking(studentId: number, bookingId: string): Promise<LockedBooking | null>;
  /** Locks `studentId`'s newest active journey (role = 'student'); null when none. */
  lockJourney(studentId: number): Promise<LockedJourney | null>;
  walkInState(journeyId: string, startsAt: string): Promise<WalkInState>;
  routeActive(routeId: string): Promise<boolean>;
  /** Another open booking at `startsAt`, or an active consultation block over it. */
  slot(startsAt: string, bookingId: string): Promise<{ taken: boolean; blocked: boolean }>;
  setBooking(
    bookingId: string,
    change: { status: "completed"; staffId: number; startsAt?: string } | { status: "no_show" } | { startsAt: string },
  ): Promise<void>;
  /** The completed walk-in booking; returns its id. */
  insertWalkIn(row: { journeyId: string; mode: string; startsAt: string; staffId: number }): Promise<string>;
  /** Returns the row id (a move's id keys its 19.1 row and chat line). */
  insertOutcome(row: OutcomeRow): Promise<string>;
  /**
   * 19.1: the student's booking row in this transaction (consultation, active student only; deduped).
   * 27.1: the id of the row this call inserted, or null (another entry point or a replay wrote it).
   */
  notify(row: BookingNotification & { bookingId: string }): Promise<string | null>;
  /** null clears the next action. False when the journey is no longer active (nothing updated). */
  setNextAction(journeyId: string, staffId: number, next: { text: string; due: string } | null): Promise<boolean>;
  /**
   * 16.1: locks the journey as setNextAction's UPDATE would (a held delete makes it wait), then
   * whether its student is deactivated. A deactivated student's outcome skips the next action and
   * the owner fill.
   */
  studentClosed(journeyId: string): Promise<boolean>;
  /** 19.3: the booking's stored student row (id, who wrote it, its notified), or null; a move's by its outcome row. */
  notification(
    bookingId: string,
    event: "booking_completed" | "booking_no_show" | "booking_staff_moved",
    moveId?: string,
  ): Promise<StoredBookingNotification | null>;
};

export type OutcomeStore = { transact<T>(fn: (tx: OutcomeTx) => Promise<T>): Promise<T> };

const sql = Prisma.sql;
const instant = z.coerce.date().transform((at) => at.toISOString());
const latestSchema = z
  .object({
    result: z.enum(consultationResults),
    outcome: z.enum(consultationOutcomes).nullable(),
    routeId: z.string().nullable(),
    notes: z.string().nullable(),
    recordedBy: z.number().int(),
    fresh: z.boolean(),
    id: z.string(),
    previousStartsAt: instant.nullable(),
    newStartsAt: instant.nullable(),
  })
  .nullable();
const lockedRow = z.object({
  bookingId: z.string(),
  journeyId: z.string(),
  status: z.enum(["scheduled", "delayed", "completed", "cancelled", "no_show"]),
  startsAt: instant,
  started: z.boolean(),
  planSent: z.boolean(),
  latest: latestSchema,
  purpose: z.enum(["consultation", "interview_practice"]),
  mode: z.enum(["online", "office"]),
});
// Booking `b`'s latest outcome row matching `where` (as LatestOutcome JSON), or NULL.
const latestOutcome = (where: Prisma.Sql) => sql`(SELECT json_build_object('result', o.result,
    'outcome', o.outcome, 'routeId', o.route_id, 'notes', o.notes, 'recordedBy', o.recorded_by,
    'fresh', o.recorded_at > clock_timestamp() - interval '60 seconds', 'id', o.id::text,
    'previousStartsAt', o.previous_starts_at, 'newStartsAt', o.new_starts_at)
  FROM consultation_outcomes o WHERE o.booking_id = b.id AND ${where}
  ORDER BY o.recorded_at DESC, o.id DESC LIMIT 1)`;
const PLAN_SENT = (journeyId: Prisma.Sql) =>
  sql`EXISTS (SELECT 1 FROM student_plans sp WHERE sp.journey_id = ${journeyId} AND sp.status <> 'draft')`;
const OPEN = sql`b.status IN ('scheduled', 'delayed')`;
// One open booking per journey and per slot holds whatever the purpose (09.0).
const ANY_PURPOSE = sql`b.purpose IN ('consultation', 'interview_practice')`;
// A lock we can't get in 5 s fails the transaction instead of hanging.
const lockTimeout = sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`;

/** The SQL for one transaction. To prove it by hand, run it on Neon and throw at the end. */
export function sqlOutcomeTx(run: RunSql): OutcomeTx {
  return {
    async guardStudent(studentId) {
      await run(lockTimeout);
      await lockStudentThenCheck(run, studentId);
    },
    async lockBooking(studentId, bookingId) {
      await run(lockTimeout);
      const locked = await run(sql`
        SELECT b.id FROM booking b
          JOIN student_journeys j ON j.id = b.journey_id AND j.status = 'active'
            AND j.student_id = ${studentId}::int
          JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE b.id = ${bookingId}::uuid AND ${ANY_PURPOSE} FOR UPDATE OF b`);
      if (locked.length === 0) return null;
      // Its own statement after the lock, so it sees what a transaction we waited on committed.
      const [row] = await run(sql`
        SELECT b.id::text AS "bookingId", b.journey_id AS "journeyId", b.status::text,
          b.starts_at AS "startsAt", b.starts_at <= now() AS started,
          ${PLAN_SENT(sql`b.journey_id`)} AS "planSent",
          ${latestOutcome(sql`TRUE`)} AS latest, b.purpose, b.mode
        FROM booking b WHERE b.id = ${bookingId}::uuid AND ${ANY_PURPOSE}`);
      return lockedRow.parse(row);
    },
    async lockJourney(studentId) {
      await run(lockTimeout);
      const [row] = await run(sql`
        SELECT j.id AS "journeyId", ${PLAN_SENT(sql`j.id`)} AS "planSent"
        FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE j.student_id = ${studentId}::int AND j.status = 'active'
        ORDER BY j.created_at DESC LIMIT 1 FOR UPDATE OF j`);
      return row ? z.object({ journeyId: z.string(), planSent: z.boolean() }).parse(row) : null;
    },
    async walkInState(journeyId, startsAt) {
      const at = sql`${startsAt}::timestamptz`;
      const [row] = await run(sql`
        SELECT ${at} > now() AS future,
          EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = ${journeyId} AND ${OPEN}
            AND ${ANY_PURPOSE}) AS open,
          (SELECT ${latestOutcome(sql`o.result = 'completed'`)} FROM booking b
            WHERE b.journey_id = ${journeyId} AND b.status = 'completed' AND b.starts_at = ${at}
              AND b.purpose = 'consultation'
            LIMIT 1) AS recorded,
          EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = ${journeyId} AND b.status = 'completed'
            AND b.purpose = 'consultation') AS done`);
      return z.object({ future: z.boolean(), open: z.boolean(), recorded: latestSchema, done: z.boolean() }).parse(row);
    },
    async routeActive(routeId) {
      const rows = await run(sql`SELECT 1 FROM routes WHERE id = ${routeId} AND active`);
      return rows.length > 0;
    },
    async slot(startsAt, bookingId) {
      const at = sql`${startsAt}::timestamptz`;
      const [row] = await run(sql`
        SELECT EXISTS (SELECT 1 FROM booking b WHERE ${OPEN} AND b.starts_at = ${at}
            AND b.id <> ${bookingId}::uuid AND ${ANY_PURPOSE}) AS taken,
          EXISTS (SELECT 1 FROM consultation_blocks cb WHERE cb.removed_at IS NULL
            AND cb.starts_at <= ${at} AND cb.ends_at > ${at}) AS blocked`);
      return z.object({ taken: z.boolean(), blocked: z.boolean() }).parse(row);
    },
    async setBooking(bookingId, change) {
      const set =
        !("status" in change)
          ? // A delayed booking returns to scheduled; the meeting link stays.
            sql`starts_at = ${change.startsAt}::timestamptz, status = 'scheduled'`
          : change.status === "completed"
            ? sql`status = 'completed', completed_at = now(), completed_by = ${change.staffId}::int${
                change.startsAt ? sql`, starts_at = ${change.startsAt}::timestamptz` : Prisma.empty
              }`
            : sql`status = 'no_show'`;
      // Outcomes and moves are for consultations only (a practice is refused before this).
      await run(sql`UPDATE booking SET ${set} WHERE id = ${bookingId}::uuid AND purpose = 'consultation'`);
    },
    async insertWalkIn(r) {
      // created_at stays NULL: a walk-in was never booked (no "booked" line in Activity).
      const [row] = await run(sql`
        INSERT INTO booking (journey_id, mode, starts_at, timezone, status, completed_at, completed_by,
          created_at)
        VALUES (${r.journeyId}, ${r.mode}, ${r.startsAt}::timestamptz, 'Asia/Yangon', 'completed', now(),
          ${r.staffId}::int, NULL)
        RETURNING id::text`);
      return z.object({ id: z.string() }).parse(row).id;
    },
    async insertOutcome(r) {
      const [row] = await run(sql`
        INSERT INTO consultation_outcomes (booking_id, journey_id, result, outcome, route_id, notes,
          previous_starts_at, new_starts_at, recorded_by)
        VALUES (${r.bookingId}::uuid, ${r.journeyId}, ${r.result}::consultation_result,
          ${r.outcome}::consultation_outcome, ${r.routeId}, ${r.notes},
          ${r.previousStartsAt}::timestamptz, ${r.newStartsAt}::timestamptz, ${r.recordedBy}::int)
        RETURNING id::text`);
      return z.object({ id: z.string() }).parse(row).id;
    },
    async notify({ bookingId, ...row }) {
      return insertedNotificationId(await run(bookingNotification(sql`${bookingId}::uuid`, row)));
    },
    async setNextAction(journeyId, staffId, next) {
      // revision + 1 makes a Set next action dialog left open stale (02.3). The recorder becomes the
      // owner only while active staff (FOR SHARE: a racing deactivation waits, then clears it).
      const set = next
        ? sql`custom_action = ${next.text}, next_check = ${next.due}::date, next_actor = 'meetta'::next_actor`
        : sql`custom_action = NULL, next_check = NULL`;
      // 15.3: an owner filled here gets its history row in the same statement.
      const rows = await run(
        withOwnerHistory(
          sql`
            UPDATE student_journeys SET ${set}, owner_id = COALESCE(owner_id, (SELECT id FROM users
                WHERE id = ${staffId}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL FOR SHARE)),
              revision = revision + 1
            WHERE id = ${journeyId} AND status = 'active'`,
          "consultation",
          staffId,
          sql`SELECT id FROM c`,
        ),
      );
      return rows.length > 0;
    },
    async studentClosed(journeyId) {
      await run(sql`SELECT id FROM student_journeys WHERE id = ${journeyId} FOR NO KEY UPDATE`);
      // Its own statement after the lock, so it sees a delete we waited on.
      const [row] = await run(sql`
        SELECT u."deactivatedAt" IS NOT NULL AS deactivated
        FROM student_journeys j JOIN users u ON u.id = j.student_id WHERE j.id = ${journeyId}`);
      return Reflect.get(Object(row), "deactivated") === true;
    },
    notification: (bookingId, event, moveId) => storedBookingNotification(run, bookingId, event, moveId),
  };
}

export const dbOutcomeStore: OutcomeStore = {
  transact: (fn) => dbTransact((run) => fn(sqlOutcomeTx(run))),
};

const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);
const yangonDay = (at: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon" }).format(at);
const isOpen = (status: BookingStatus) => status === "scheduled" || status === "delayed";

type Completed = { outcome: ConsultationOutcome; routeId: string | null; notes: string | null };
type Saved = { result: "completed" | "no_show"; notes: string | null } & Partial<Completed>;

/** The journey closed under the save: thrown to roll the whole transaction back. */
class JourneyChanged extends Error {}

/**
 * What a transaction decided, the log line when it wrote something, and its chat event (13.3, always
 * silent). 27.1 `notificationId`: the student row to push after the commit (inserted by this call
 * and ticked, or an own replay's notified row).
 */
type Done = { result: OutcomeResult; logLine?: string; chat?: { studentId: number; event: ChatEvent; notificationId?: string } };
const fail = (code: Exclude<OutcomeResult, { ok: true }>["code"]): Done => ({ result: { ok: false, code } });

export function createOutcomeActions({
  getStaff,
  store = dbOutcomeStore,
  log = (line) => console.info(line),
  now = () => Date.now(),
  postEvent = postChatEvent,
  defer = after,
  pushStudent = pushStudentNotification,
}: {
  getStaff: GetStaff;
  store?: OutcomeStore;
  log?: (line: string) => void;
  now?: () => number;
  postEvent?: typeof postChatEvent;
  /** 27.1: schedules the push after the response (`after`; tests run it themselves). */
  defer?: Defer;
  pushStudent?: PushStudent;
}) {
  const push = deferPush(defer, pushStudent);
  /** 27.1: an own replay pushes the stored row only when this staff member wrote it and it was notified. */
  const ownNotified = (stored: StoredBookingNotification | null, staffId: number) =>
    stored?.actorId === staffId && stored.notified ? stored.id : undefined;
  /**
   * One transaction; logs its line and posts its chat event after commit (postEvent never throws).
   * A journey that closed meanwhile rolls back as BOOKING_CHANGED.
   */
  async function transact(fn: (tx: OutcomeTx) => Promise<Done>, staffId: number): Promise<OutcomeResult> {
    let done: Done;
    try {
      done = await store.transact(fn);
    } catch (error) {
      if (error instanceof JourneyChanged) return { ok: false, code: "BOOKING_CHANGED" };
      if (isStudentDeactivated(error)) return { ok: false, code: "STUDENT_DEACTIVATED" };
      throw error;
    }
    if (done.logLine) log(done.logLine);
    if (done.chat) {
      const { studentId, event, notificationId } = done.chat;
      await postEvent(studentId, event);
      if (notificationId) push({ studentId, notificationId, actorId: staffId });
    }
    return done.result;
  }

  /** The success result: the next action this save writes, or kept when it leaves it alone. */
  function success(saved: Saved, planSent: boolean): OutcomeResult {
    const rule = nextActionFor(saved.result, saved.outcome ?? null);
    if (planSent || rule === "unchanged") return { ok: true, next: null, kept: true };
    return {
      ok: true,
      next: rule && { key: rule.key, due: nextActionDue(yangonDay(now()), rule.days) },
      kept: false,
    };
  }

  /** Writes the outcome row and next action after the booking checks passed. */
  async function save(
    tx: OutcomeTx,
    b: { bookingId: string; journeyId: string; planSent: boolean },
    saved: Saved,
    staffId: number,
  ): Promise<OutcomeResult> {
    await tx.insertOutcome({
      bookingId: b.bookingId,
      journeyId: b.journeyId,
      result: saved.result,
      outcome: saved.outcome ?? null,
      routeId: saved.routeId ?? null,
      notes: saved.notes,
      previousStartsAt: null,
      newStartsAt: null,
      recordedBy: staffId,
    });
    const result = success(saved, b.planSent);
    if (result.ok && !result.kept) {
      // 16.1 (security review): a deactivated student's past outcome saves only the outcome.
      if (await tx.studentClosed(b.journeyId)) return { ok: true, next: null, kept: true };
      const next = result.next && { text: nextActionText[result.next.key], due: result.next.due };
      if (!(await tx.setNextAction(b.journeyId, staffId, next))) throw new JourneyChanged();
    }
    return result;
  }

  /** The same save by the same staff under 60 s: a double tap or retry. */
  const isRetry = (latest: LatestOutcome | null, saved: Saved, staffId: number) =>
    !!latest &&
    latest.fresh &&
    latest.recordedBy === staffId &&
    latest.result === saved.result &&
    latest.outcome === (saved.outcome ?? null) &&
    latest.routeId === (saved.routeId ?? null) &&
    latest.notes === saved.notes;

  /** Why a closed booking can't take this result, or null when it can. */
  function closedBookingError(b: LockedBooking, saved: Saved): Done | null {
    // Completed is added to a completed booking (Change outcome; latest wins).
    if (saved.result === "completed") return b.status === "completed" ? null : fail("BOOKING_CHANGED");
    // No-show only on a no-show marked on the Consultations page that has no no_show row yet
    // (a moved row may exist; nothing is added after a no_show row, so the latest tells).
    if (b.status === "no_show" && b.latest?.result !== "no_show") return null;
    return fail("BOOKING_CHANGED");
  }

  /** Completed or No-show on a booked call; `expectedStartsAt` null = Change outcome (completed booking only). */
  function record(
    studentId: number,
    bookingId: string,
    expectedStartsAt: string | null,
    saved: Saved,
    staffId: number,
    happenedAt?: string,
    notifyStudent = false,
  ): Promise<OutcomeResult> {
    return transact(async (tx): Promise<Done> => {
      const b = await tx.lockBooking(studentId, bookingId);
      // A practice completes on the Consultations page; it never takes a consultation outcome.
      if (!b || b.purpose !== "consultation") return fail("NOT_FOUND");
      if (isRetry(b.latest, saved, staffId)) {
        // 19.3: the same save by the same staff, already committed: re-post its line (same id); 27.1:
        // its stored row pushes again when it was notified (a Change outcome never pushes). Only
        // while the booking still shows that result.
        if (b.status !== saved.result) return { result: success(saved, b.planSent) };
        const kind = saved.result === "completed" ? "consultation_completed" : "consultation_no_show";
        // Only the row this staff member wrote is their original tick (the Consultations page may have
        // written it first).
        const stored =
          expectedStartsAt === null
            ? null
            : await storedForPush(() =>
                tx.notification(bookingId, saved.result === "completed" ? "booking_completed" : "booking_no_show"),
              );
        return {
          result: success(saved, b.planSent),
          chat: {
            studentId,
            event: { kind, bookingId, startsAt: b.startsAt, mode: b.mode, actorId: staffId },
            notificationId: ownNotified(stored, staffId),
          },
        };
      }
      const open = isOpen(b.status);
      if (open && (expectedStartsAt === null || !sameInstant(b.startsAt, expectedStartsAt)))
        return fail("BOOKING_CHANGED");
      // Completed may be recorded early (staff call); No-show still needs the start time.
      if (open && !b.started && saved.result !== "completed") return fail("NOT_STARTED");
      const closed = open ? null : closedBookingError(b, saved);
      if (closed) return closed;
      if (saved.routeId && !(await tx.routeActive(saved.routeId))) return fail("ROUTE_UNAVAILABLE");
      if (open)
        await tx.setBooking(
          bookingId,
          saved.result === "completed"
            ? { status: "completed", staffId, ...(happenedAt ? { startsAt: happenedAt } : {}) }
            : { status: "no_show" },
        );
      const result = await save(tx, b, saved, staffId);
      // 19.1: not on Change outcome (the student was told when it completed); the dedupe key makes the
      // second entry point (Consultations page, then the outcome) a no-op, so it pushes nothing (27.1).
      const change = expectedStartsAt === null;
      const noteId = change
        ? null
        : await tx.notify({
            bookingId,
            event: saved.result === "completed" ? "booking_completed" : "booking_no_show",
            actorId: staffId,
            notified: notifyStudent,
          });
      return {
        result,
        logLine: `consultation.outcome_recorded student=${studentId} booking=${bookingId} result=${saved.result} by=${staffId}`,
        // lockBooking matched only this student's active journey. A correction posts the new kind.
        chat: {
          studentId,
          event: {
            kind: saved.result === "completed" ? "consultation_completed" : "consultation_no_show",
            bookingId,
            startsAt: happenedAt && open ? happenedAt : b.startsAt,
            mode: b.mode,
            actorId: staffId,
          },
          notificationId: noteId && notifyStudent ? noteId : undefined,
        },
      };
    }, staffId);
  }

  async function reschedule(input: z.output<typeof rescheduleInputSchema>, staffId: number): Promise<OutcomeResult> {
    const { studentId, bookingId, expectedStartsAt } = input;
    const slotError = rescheduleSlotError(input, expectedStartsAt, now());
    // 19.3: a past slot may still be this staff member's move landing again (the retry came after the
    // new time); everything else about the slot is refused before any read.
    if (slotError && slotError !== "past") return { ok: false, code: "INVALID" };
    const newStartsAt = yangonInstant(input.date, input.hour);
    if (sameInstant(newStartsAt, expectedStartsAt)) return { ok: false, code: "INVALID" };
    const kept: OutcomeResult = { ok: true, next: null, kept: true };
    /** The latest row is this staff member's move from the expected start to this new start. */
    const landedMove = (b: LockedBooking) => {
      const m = b.latest;
      return m?.result === "moved" && m.recordedBy === staffId && m.previousStartsAt !== null && m.newStartsAt !== null &&
        sameInstant(b.startsAt, newStartsAt) && sameInstant(m.previousStartsAt, expectedStartsAt) &&
        sameInstant(m.newStartsAt, newStartsAt)
        ? { id: m.id, previousStartsAt: m.previousStartsAt }
        : null;
    };
    const replay = async (tx: OutcomeTx, b: LockedBooking, m: { id: string; previousStartsAt: string }): Promise<Done> => ({
      result: kept,
      chat: {
        studentId,
        event: {
          kind: "consultation_rescheduled", bookingId, startsAt: newStartsAt, previousStartsAt: m.previousStartsAt,
          mode: b.mode, moveId: m.id, actorId: staffId,
        },
        // Move always pushes: 27.1, the move's stored row again.
        notificationId: ownNotified(
          await storedForPush(() => tx.notification(bookingId, "booking_staff_moved", m.id)),
          staffId,
        ),
      },
    });
    try {
      return await transact(async (tx): Promise<Done> => {
        if (slotError === "past") {
          // Read-only: only the replay of a landed move succeeds; nothing is written.
          const b = await tx.lockBooking(studentId, bookingId);
          const m = b && b.purpose === "consultation" && isOpen(b.status) ? landedMove(b) : null;
          return b && m ? replay(tx, b, m) : fail("INVALID");
        }
        // 16.1: a move puts a booking in the future: refused for a deactivated student.
        await tx.guardStudent(studentId);
        const b = await tx.lockBooking(studentId, bookingId);
        if (!b) return fail("NOT_FOUND");
        if (b.purpose !== "consultation") return fail("PRACTICE_NOT_RESCHEDULABLE");
        if (!isOpen(b.status)) return fail("BOOKING_CHANGED");
        if (sameInstant(b.startsAt, newStartsAt)) {
          // A retry that already landed. 19.3: this staff member's move re-posts its line (same move id).
          const m = landedMove(b);
          return m ? replay(tx, b, m) : { result: kept };
        }
        if (!sameInstant(b.startsAt, expectedStartsAt)) return fail("BOOKING_CHANGED");
        const slot = await tx.slot(newStartsAt, bookingId);
        if (slot.blocked) return fail("BLOCKED");
        if (slot.taken) return fail("SLOT_TAKEN");
        await tx.setBooking(bookingId, { startsAt: newStartsAt });
        const moveId = await tx.insertOutcome({
          bookingId,
          journeyId: b.journeyId,
          result: "moved",
          outcome: null,
          routeId: null,
          notes: null,
          previousStartsAt: b.startsAt,
          newStartsAt,
          recordedBy: staffId,
        });
        // 19.1: Move always pushes (27.1: the row this call inserted); A→B→A→B is three moves, three rows.
        const noteId = await tx.notify({
          bookingId,
          event: "booking_staff_moved",
          actorId: staffId,
          notified: true,
          move: { id: moveId, fromStartsAt: b.startsAt },
        });
        return {
          result: kept,
          logLine: `consultation.rescheduled student=${studentId} booking=${bookingId} by=${staffId}`,
          chat: {
            studentId,
            event: {
              kind: "consultation_rescheduled",
              bookingId,
              startsAt: newStartsAt,
              previousStartsAt: b.startsAt,
              mode: b.mode,
              moveId,
              actorId: staffId,
            },
            notificationId: noteId ?? undefined,
          },
        };
      }, staffId);
    } catch (error) {
      // The only unique index the move can hit is one open booking per time (the Neon adapter drops
      // the constraint name, so it is known by elimination): another booking took the slot meanwhile.
      if (isUniqueViolation(error)) return { ok: false, code: "SLOT_TAKEN" };
      throw error;
    }
  }

  function walkIn(input: z.output<typeof walkInInputSchema>, staffId: number): Promise<OutcomeResult> {
    const startsAt = yangonInstant(input.date, input.hour);
    if (Date.parse(startsAt) > now()) return Promise.resolve({ ok: false, code: "INVALID" });
    const saved: Saved = { result: "completed", outcome: input.outcome, routeId: input.routeId, notes: input.notes };
    return transact(async (tx): Promise<Done> => {
      // 16.1: a walk-in is a new consultation: refused for a deactivated student.
      await tx.guardStudent(input.studentId);
      const j = await tx.lockJourney(input.studentId);
      if (!j) return fail("NO_JOURNEY");
      const state = await tx.walkInState(j.journeyId, startsAt);
      if (state.future) return fail("INVALID");
      if (state.open) return fail("OPEN_BOOKING");
      // 04.1 retry: only the same save landing again; no second row.
      if (isRetry(state.recorded, saved, staffId)) return { result: success(saved, j.planSent) };
      if (state.done) return fail("ALREADY_DONE");
      if (saved.routeId && !(await tx.routeActive(saved.routeId))) return fail("ROUTE_UNAVAILABLE");
      const bookingId = await tx.insertWalkIn({ journeyId: j.journeyId, mode: input.mode, startsAt, staffId });
      return {
        result: await save(tx, { bookingId, journeyId: j.journeyId, planSent: j.planSent }, saved, staffId),
        logLine: `consultation.outcome_recorded student=${input.studentId} booking=${bookingId} result=completed by=${staffId} walk_in=1`,
        chat: {
          studentId: input.studentId,
          event: { kind: "consultation_completed", bookingId, startsAt, mode: input.mode, actorId: staffId },
        },
      };
    }, staffId);
  }
  /** Staff first, then the schema; INVALID on any bad input. */
  const guarded =
    <S extends z.ZodType>(schema: S, run: (input: z.output<S>, staffId: number) => Promise<OutcomeResult>) =>
    async (input: unknown): Promise<OutcomeResult> => {
      const staff = await getStaff();
      if (!staff) return { ok: false, code: "FORBIDDEN" };
      const parsed = schema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      return run(parsed.data, staff.userId);
    };

  return {
    recordOutcome: guarded(recordOutcomeInputSchema, (input, staffId) => {
      if (input.result === "moved") return reschedule(input, staffId);
      const saved: Saved =
        input.result === "completed"
          ? { result: "completed", outcome: input.outcome, routeId: input.routeId, notes: input.notes }
          : { result: "no_show", notes: input.notes };
      const happenedAt =
        input.result === "completed" && input.date !== undefined && input.hour !== undefined
          ? yangonInstant(input.date, input.hour)
          : undefined;
      return record(input.studentId, input.bookingId, input.expectedStartsAt, saved, staffId, happenedAt, input.notifyStudent);
    }),
    changeOutcome: guarded(changeOutcomeInputSchema, (input, staffId) =>
      record(
        input.studentId,
        input.bookingId,
        null,
        { result: "completed", outcome: input.outcome, routeId: input.routeId, notes: input.notes },
        staffId,
      ),
    ),
    rescheduleBooking: guarded(rescheduleInputSchema, reschedule),
    recordWalkIn: guarded(walkInInputSchema, walkIn),
  };
}
