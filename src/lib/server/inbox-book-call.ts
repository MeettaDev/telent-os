import "server-only";
import { z } from "zod";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent, type PostResult } from "./chat-events";
import { sqlBookCallStore } from "./inbox-book-call-sql";
import { consultationDates, consultationTimes, isSlotInWindow, toStartsAt, yangonDate } from "./consultation-slots";
import { dbTransact, runDb } from "./sql";
import { after } from "next/server";
import type { StoredBookingNotification } from "./notifications";
import { deferPush, pushStudentNotification, storedForPush, type Defer, type PushStudent } from "./student-push";

// Book a call (13.4): staff book a consultation for a student from the same open slots the student
// sees, under the same rules as meetta-v3 server/consultation (handler-factory.ts bookings, and
// repository.ts bookQuery): one guarded INSERT under the live partial unique indexes, then the
// 13.3 consultation_booked event with the staff actorId (the helper also tries the introduction).
// The SQL is inbox-book-call-sql.ts.

export { sqlBookCallStore } from "./inbox-book-call-sql";

type GetStaff = () => Promise<{ userId: number } | null>;
type Mode = "online" | "office";

export type BookedCall = { id: string; startsAt: string; mode: Mode; status: "scheduled" | "delayed" };
export type OpenBooking = BookedCall & { purpose: "consultation" | "interview_practice" };
/** The student as booking reads it. */
export type StudentBooking = {
  /** Not deactivated. */
  active: boolean;
  /** The active journey, or null. */
  journeyId: string | null;
  /** The journey's open booking of any purpose (one per journey). */
  openBooking: OpenBooking | null;
  /** A completed consultation is final (03). */
  completed: boolean;
};

/** GET /api/inbox/students/[id]/booking-slots. `today`: Yangon date of the server's now. */
export type BookingSlotsPage = {
  hasJourney: boolean;
  today: string;
  openBooking: OpenBooking | null;
  consultationCompleted: boolean;
  /** 5 days × 12 times; open = in the window, 2 h ahead, not held, not blocked. Empty without a journey. */
  days: { date: string; times: { time: string; open: boolean }[] }[];
};

export type BookCallResult =
  | { ok: true; booking: BookedCall }
  | { ok: false; code: "BOOKING_EXISTS"; openBooking: OpenBooking }
  | {
      ok: false;
      code: "FORBIDDEN" | "INVALID" | "NO_JOURNEY" | "STUDENT_DEACTIVATED" | "SLOT_TAKEN" | "SLOT_UNAVAILABLE" | "CONSULTATION_COMPLETED";
    };

export type BookCallStore = {
  /** null: not a student. */
  student(studentId: number): Promise<StudentBooking | null>;
  /** Epoch ms of the given starts held by an open booking (any purpose) or inside an active block. */
  unavailable(starts: Date[]): Promise<number[]>;
  /**
   * One guarded insert: the booking, 'CONFLICT' on a unique index, null when the re-check fails.
   * 19.1: `actorId` (the session staff); the student's booking_staff_booked row goes in the same
   * transaction. 27.1: `notificationId`, that row's id taken in the transaction (null when not written).
   */
  book(
    studentId: number,
    mode: Mode,
    startsAt: Date,
    actorId: number,
  ): Promise<(BookedCall & { notificationId: string | null }) | "CONFLICT" | null>;
  /** 27.1: the booking's stored booking_staff_booked row (id, who wrote it, its notified), or null. */
  storedBooked(bookingId: string): Promise<StoredBookingNotification | null>;
};

type Deps = {
  getStaff: GetStaff;
  store: BookCallStore;
  now: () => number;
  postChatEvent: (studentId: number, event: ChatEvent) => Promise<PostResult>;
  /** 27.1: schedules the push after the response (`after`; tests run it themselves). */
  defer: Defer;
  pushStudent: PushStudent;
};

const headers = { "Cache-Control": "no-store" };
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

/** GET booking-slots → BookingSlotsPage; 401 without active staff, 404 bad id or non-student. Slots don't depend on the mode. */
export async function bookingSlotsResponse(id: string, deps: Pick<Deps, "getStaff" | "store" | "now">): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  const student = await deps.store.student(studentId.data);
  if (!student) return Response.json({ error: "not_found" }, { status: 404, headers });
  const now = deps.now();
  const hasJourney = student.journeyId !== null;
  const dates = hasJourney ? consultationDates(now) : [];
  const inWindow = dates.flatMap((date) =>
    consultationTimes.filter((time) => isSlotInWindow(date, time, now)).map((time) => toStartsAt(date, time)),
  );
  const taken = new Set(await deps.store.unavailable(inWindow));
  const open = new Set(inWindow.map((d) => d.getTime()).filter((ms) => !taken.has(ms)));
  const body: BookingSlotsPage = {
    hasJourney,
    today: yangonDate(now),
    openBooking: student.openBooking,
    consultationCompleted: student.completed,
    days: dates.map((date) => ({
      date,
      times: consultationTimes.map((time) => ({ time, open: open.has(toStartsAt(date, time).getTime()) })),
    })),
  };
  return Response.json(body, { headers });
}

const bookInput = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  mode: z.enum(["online", "office"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  // No column holds it (no schema change): a retry is recognised by the same open slot and mode.
  requestId: z.uuid(),
});
export type BookCallInput = z.input<typeof bookInput>;

const booked = (b: BookedCall, actorId: number): ChatEvent => ({
  kind: "consultation_booked",
  bookingId: b.id,
  startsAt: b.startsAt,
  mode: b.mode,
  actorId,
});

export function createBookCallForStudent(deps: Deps) {
  return async function bookCallForStudent(raw: unknown): Promise<BookCallResult> {
    const staff = await deps.getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = bookInput.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, mode, date, time } = parsed.data;
    const before = await deps.store.student(studentId);
    if (!before?.journeyId) return { ok: false, code: "NO_JOURNEY" };
    if (!before.active) return { ok: false, code: "STUDENT_DEACTIVATED" };
    if (!isSlotInWindow(date, time, deps.now())) return { ok: false, code: "SLOT_UNAVAILABLE" };
    const startsAt = toStartsAt(date, time);
    const push = deferPush(deps.defer, deps.pushStudent);
    const result = await deps.store.book(studentId, mode, startsAt, staff.userId);
    if (result !== null && result !== "CONFLICT") {
      const { notificationId, ...booking } = result;
      // 19.1: Book a call always pushes; 27.1: the row this transaction inserted, the line silent.
      await deps.postChatEvent(studentId, booked(booking, staff.userId));
      if (notificationId) push({ studentId, notificationId, actorId: staff.userId });
      return { ok: true, booking };
    }
    const current = await deps.store.student(studentId);
    if (!current?.journeyId) return { ok: false, code: "NO_JOURNEY" };
    if (!current.active) return { ok: false, code: "STUDENT_DEACTIVATED" };
    const own = current.openBooking;
    if (result === "CONFLICT") {
      if (own && own.purpose === "consultation" && own.mode === mode && Date.parse(own.startsAt) === startsAt.getTime()) {
        // A retry of a booking that went through: re-post (fixed id) in case the first post was lost.
        const booking: BookedCall = { id: own.id, startsAt: own.startsAt, mode: own.mode, status: own.status };
        // The fixed id: a lost first post goes out now; a delivered one is a duplicate. 27.1: an own
        // replay (the stored row is this staff member's) pushes that row again.
        await deps.postChatEvent(studentId, booked(booking, staff.userId));
        const stored = await storedForPush(() => deps.store.storedBooked(own.id));
        if (stored?.actorId === staff.userId && stored.notified)
          push({ studentId, notificationId: stored.id, actorId: staff.userId });
        return { ok: true, booking };
      }
      return own ? { ok: false, code: "BOOKING_EXISTS", openBooking: own } : { ok: false, code: "SLOT_TAKEN" };
    }
    // The guarded insert found nothing to insert.
    return { ok: false, code: current.completed ? "CONSULTATION_COMPLETED" : "SLOT_UNAVAILABLE" };
  };
}

export const bookCallDeps = (getStaff: GetStaff): Deps => ({
  getStaff,
  store: sqlBookCallStore(runDb, dbTransact),
  now: Date.now,
  postChatEvent,
  defer: after,
  pushStudent: pushStudentNotification,
});

