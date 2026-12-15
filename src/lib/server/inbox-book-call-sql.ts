import "server-only";
import { z } from "zod";
import { consultationTimezone } from "./consultation-slots";
import type { BookCallStore } from "./inbox-book-call";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation } from "./pg-errors";
import type { RunSql, Transact } from "./sql";
import { bookingNotification, insertedNotificationId, storedBookingNotification } from "./notifications";
import { isStudentDeactivated, lockStudentThenCheck } from "./student-active";

// Book a call (13.4): the SQL behind BookCallStore.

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
  storedBooked: (bookingId) => storedBookingNotification(run, bookingId, "booking_staff_booked"),
  async book(studentId, mode, startsAt, actorId) {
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
        const id = z.object({ id: z.string() }).safeParse(inserted);
        // 27.1: the row's id, taken inside this transaction.
        const notificationId = id.success
          ? insertedNotificationId(
              await tx(bookingNotification(sql`${id.data.id}::uuid`, { event: "booking_staff_booked", actorId, notified: true })),
            )
          : null;
        return inserted ? { inserted, notificationId } : null;
      });
      return row ? { ...bookedRow.parse(row.inserted), notificationId: row.notificationId } : null;
    } catch (error) {
      // Either partial unique index (per slot, per journey); the Neon adapter drops the name, so the caller re-reads.
      if (isUniqueViolation(error)) return "CONFLICT";
      // Nothing inserted; the caller's re-read answers STUDENT_DEACTIVATED.
      if (isStudentDeactivated(error)) return null;
      throw error;
    }
  },
});
