import "server-only";
import { z } from "zod";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import { postChatEvent, type PostResult } from "./chat-events";
import { consultationDates, consultationTimes, consultationTimezone, isSlotInWindow, toStartsAt, yangonDate } from "./consultation-slots";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation } from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { isStudentDeactivated, lockStudentThenCheck } from "./student-active";

// Book a call (13.4): staff book a consultation for a student from the same open slots the student
// sees, under the same rules as meetta-v3 server/consultation (handler-factory.ts bookings, and
// repository.ts bookQuery): one guarded INSERT under the live partial unique indexes, then the
// 13.3 consultation_booked event with the staff actorId (the helper also tries the introduction).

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
  /** One guarded insert: the booking, 'CONFLICT' on a unique index, null when the re-check fails. */
  book(studentId: number, mode: Mode, startsAt: Date): Promise<BookedCall | "CONFLICT" | null>;
};

type Deps = {
  getStaff: GetStaff;
  store: BookCallStore;
  now: () => number;
  postChatEvent: (studentId: number, event: ChatEvent) => Promise<PostResult>;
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
    const result = await deps.store.book(studentId, mode, startsAt);
    if (result !== null && result !== "CONFLICT") {
      await deps.postChatEvent(studentId, booked(result, staff.userId));
      return { ok: true, booking: result };
    }
    const current = await deps.store.student(studentId);
    if (!current?.journeyId) return { ok: false, code: "NO_JOURNEY" };
    if (!current.active) return { ok: false, code: "STUDENT_DEACTIVATED" };
    const own = current.openBooking;
    if (result === "CONFLICT") {
      if (own && own.purpose === "consultation" && own.mode === mode && Date.parse(own.startsAt) === startsAt.getTime()) {
        // A retry of a booking that went through: re-post (fixed id) in case the first post was lost.
        const booking: BookedCall = { id: own.id, startsAt: own.startsAt, mode: own.mode, status: own.status };
        await deps.postChatEvent(studentId, booked(booking, staff.userId));
        return { ok: true, booking };
      }
      return own ? { ok: false, code: "BOOKING_EXISTS", openBooking: own } : { ok: false, code: "SLOT_TAKEN" };
    }
    // The guarded insert found nothing to insert.
    return { ok: false, code: current.completed ? "CONSULTATION_COMPLETED" : "SLOT_UNAVAILABLE" };
  };
}

// --- SQL (same statements as meetta-v3 server/consultation/repository.ts) ---

const sql = Prisma.sql;
const blockOverlaps = (start: Prisma.Sql) => sql`EXISTS (
  SELECT 1 FROM consultation_blocks k
  WHERE k.removed_at IS NULL AND k.starts_at < ${start} + interval '45 minutes' AND k.ends_at > ${start})`;

const modeSchema = z.enum(["online", "office"]);
const bookedRow = z.object({
  id: z.string(),
  startsAt: z.date().transform((d) => d.toISOString()),
  mode: modeSchema,
  status: z.enum(["scheduled", "delayed"]),
});
const studentRow = z.object({
  active: z.boolean(),
  journeyId: z.string().nullable(),
  completed: z.boolean(),
  openId: z.string().nullable(),
  openStartsAt: z.date().nullable(),
  openMode: modeSchema.nullable(),
  openStatus: z.enum(["scheduled", "delayed"]).nullable(),
  openPurpose: z.enum(["consultation", "interview_practice"]).nullable(),
});

/** `transact`: book's own transaction (default: the caller's, e.g. a db test's rolled-back one). */
export const sqlBookCallStore = (run: RunSql, transact: Transact = (fn) => fn(run)): BookCallStore => ({
  async student(studentId) {
    const [raw] = await run(sql`
      SELECT (u."deactivatedAt" IS NULL) AS active, j.id AS "journeyId",
        EXISTS (SELECT 1 FROM booking c WHERE c.journey_id = j.id AND c.status = 'completed'
          AND c.purpose = 'consultation') AS completed,
        o.id::text AS "openId", o.starts_at AS "openStartsAt", o.mode AS "openMode",
        o.status::text AS "openStatus", o.purpose AS "openPurpose"
      FROM users u
        LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
        -- any purpose: one open booking per journey (booking_one_open_per_journey)
        LEFT JOIN LATERAL (SELECT * FROM booking b WHERE b.journey_id = j.id
          AND b.purpose IN ('consultation', 'interview_practice')
          AND b.status IN ('scheduled', 'delayed') LIMIT 1) o ON true
      WHERE u.id = ${studentId}::int AND u.role = 'student'`);
    if (!raw) return null;
    const r = studentRow.parse(raw);
    const openBooking =
      r.openId && r.openStartsAt && r.openMode && r.openStatus && r.openPurpose
        ? { id: r.openId, startsAt: r.openStartsAt.toISOString(), mode: r.openMode, status: r.openStatus, purpose: r.openPurpose }
        : null;
    return { active: r.active, journeyId: r.journeyId, completed: r.completed, openBooking };
  },
  async unavailable(starts) {
    if (starts.length === 0) return [];
    const rows = await run(sql`
      SELECT s AS "startsAt" FROM unnest(${starts}::timestamptz[]) AS s
      -- any purpose: a practice booking also takes its slot
      WHERE EXISTS (SELECT 1 FROM booking o WHERE o.starts_at = s AND o.status IN ('scheduled', 'delayed')
          AND o.purpose IN ('consultation', 'interview_practice'))
        OR ${blockOverlaps(sql`s`)}`);
    return z.array(z.object({ startsAt: z.date() })).parse(rows).map((r) => r.startsAt.getTime());
  },
  async book(studentId, mode, startsAt) {
    // Re-checks the Yangon grid (09:00-20:00 on the hour), today + 4 days, the 2-hour lead, blocks,
    // a completed consultation and an active student account.
    const start = sql`${startsAt}::timestamptz`;
    const zone = Prisma.raw(`'${consultationTimezone}'`);
    const local = sql`(${start} AT TIME ZONE ${zone})`;
    const today = sql`(now() AT TIME ZONE ${zone})::date`;
    try {
      const row = await transact(async (tx) => {
        // 16.1: the student's journeys, then their users row FOR SHARE (the mobile delete's order),
        // so a racing delete either waits for this booking (and cancels it) or wins and refuses it.
        await lockStudentThenCheck(tx, studentId);
        const [inserted] = await tx(sql`
        INSERT INTO booking AS b (journey_id, mode, starts_at, timezone, purpose)
        SELECT j.id, ${mode}, ${start}, ${consultationTimezone}, 'consultation'
        FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student' AND u."deactivatedAt" IS NULL
        WHERE j.student_id = ${studentId}::int AND j.status = 'active'
          AND date_trunc('hour', ${local}) = ${local}
          AND extract(hour FROM ${local}) BETWEEN 9 AND 20
          AND ${local}::date BETWEEN ${today} AND ${today} + 4
          AND ${start} >= now() + interval '2 hours'
          AND NOT ${blockOverlaps(start)}
          AND NOT EXISTS (SELECT 1 FROM booking c WHERE c.journey_id = j.id AND c.status = 'completed' AND c.purpose = 'consultation')
        RETURNING b.id::text AS id, b.starts_at AS "startsAt", b.mode, b.status::text AS status`);
        return inserted;
      });
      return row ? bookedRow.parse(row) : null;
    } catch (error) {
      // Either partial unique index (per slot, per journey); the Neon adapter drops the name, so the caller re-reads.
      if (isUniqueViolation(error)) return "CONFLICT";
      // Nothing inserted; the caller's re-read answers STUDENT_DEACTIVATED.
      if (isStudentDeactivated(error)) return null;
      throw error;
    }
  },
});

export const bookCallDeps = (getStaff: GetStaff): Deps => ({
  getStaff,
  store: sqlBookCallStore(runDb, dbTransact),
  now: Date.now,
  postChatEvent,
});

