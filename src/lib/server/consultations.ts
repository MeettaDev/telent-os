import "server-only";
import { z } from "zod";
import {
  blockKindSchema,
  bookingModeSchema,
  bookingPurposeSchema,
  bookingStatusSchema,
  consultationTimes,
  dayQuerySchema,
  monthQuerySchema,
  type ConsultationDay,
  type ConsultationMonth,
  type DayQuery,
  type MonthQuery,
} from "@/features/consultations/types";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";

// Consultations page reads (feature doc 03.4). Both booking purposes show (09.0: each booking says
// which; a practice session is labelled on the sheet). Yangon day and month boundaries are computed in SQL
// (the database runs in GMT); every read is for any staff member, checked first by the responses.

type GetStaff = () => Promise<{ userId: number } | null>;

/** Raw rows; Yangon dates ("YYYY-MM-DD") and slot times ("HH:00") already computed in SQL. */
export type ConsultationReader = {
  /** Booking count per Yangon day of the month; cancelled ones only with `cancelled`. */
  monthBookings(query: MonthQuery): Promise<unknown[]>;
  /** Per Yangon day of the month: how many of the 12 grid hours an active block covers (> 0 only). */
  monthBlocked(month: string): Promise<unknown[]>;
  /** Bookings on the Yangon day, ordered by start and id. */
  dayBookings(query: DayQuery): Promise<unknown[]>;
  /** Active blocks overlapping the Yangon day, oldest first. */
  dayBlocks(date: string): Promise<unknown[]>;
};

const YANGON = "Asia/Yangon";
/** First and last grid hour, from the same list the day sheet uses. */
export const gridHours = {
  first: Number(consultationTimes[0].slice(0, 2)),
  last: Number(consultationTimes[consultationTimes.length - 1].slice(0, 2)),
};

// The Yangon-boundary SQL below was checked by hand against Neon: bookings and blocks at the
// 09:00 and 20:00 edges, and month and year edges (Dec -> Jan), land on the right Yangon day.

/** A booking's day-sheet columns (`bookingRow`) plus `extra`; shared with the 03.5 staff actions. */
export const bookingSelect = (
  from: Prisma.Sql,
  extra: Prisma.Sql,
) => Prisma.sql`
  SELECT b.id::text, j.student_id AS "studentId", s.name::text AS "studentName", b.mode, b.purpose,
    b.status::text,
    b.meeting_link AS "meetingLink", b.completed_at AS "completedAt", c.name::text AS "completedByName", ${extra}
  FROM ${from}
    JOIN student_journeys j ON j.id = b.journey_id
    JOIN users s ON s.id = j.student_id
    LEFT JOIN users c ON c.id = b.completed_by`;

const dbReader: ConsultationReader = {
  monthBookings: ({ month, cancelled }) => db.$queryRaw<unknown[]>`
    SELECT to_char(b.starts_at AT TIME ZONE ${YANGON}, 'YYYY-MM-DD') AS date, count(*)::int AS count
    FROM booking b
    WHERE b.purpose IN ('consultation', 'interview_practice')
      AND b.starts_at >= ((${month} || '-01')::date)::timestamp AT TIME ZONE ${YANGON}
      AND b.starts_at < (((${month} || '-01')::date) + interval '1 month') AT TIME ZONE ${YANGON}
      AND (${cancelled} OR b.status <> 'cancelled')
      -- Grid hours only, so the count matches the day sheet's slots.
      AND extract(hour FROM b.starts_at AT TIME ZONE ${YANGON}) BETWEEN ${gridHours.first} AND ${gridHours.last}
    GROUP BY 1`,
  monthBlocked: (month) => db.$queryRaw<unknown[]>`
    SELECT to_char(s.day, 'YYYY-MM-DD') AS date, count(*)::int AS blocked
    FROM generate_series(((${month} || '-01')::date)::timestamp,
        ((${month} || '-01')::date) + interval '1 month' - interval '1 day', interval '1 day') AS s(day)
      CROSS JOIN generate_series(${gridHours.first}::int, ${gridHours.last}::int) AS h(hour)
    WHERE EXISTS (
      SELECT 1 FROM consultation_blocks cb
      WHERE cb.removed_at IS NULL
        AND cb.starts_at <= (s.day + make_interval(hours => h.hour)) AT TIME ZONE ${YANGON}
        AND cb.ends_at > (s.day + make_interval(hours => h.hour)) AT TIME ZONE ${YANGON})
    GROUP BY 1`,
  dayBookings: ({ date, cancelled }) => db.$queryRaw<unknown[]>`
    ${bookingSelect(Prisma.sql`booking b`, Prisma.sql`to_char(b.starts_at AT TIME ZONE ${YANGON}, 'HH24:00') AS time`)}
    WHERE b.purpose IN ('consultation', 'interview_practice')
      AND b.starts_at >= (${date}::date)::timestamp AT TIME ZONE ${YANGON}
      AND b.starts_at < (${date}::date + 1)::timestamp AT TIME ZONE ${YANGON}
      AND (${cancelled} OR b.status <> 'cancelled')
    ORDER BY b.starts_at, b.id`,
  dayBlocks: (date) => db.$queryRaw<unknown[]>`
    SELECT cb.id::text, cb.starts_at AS "startsAt", cb.ends_at AS "endsAt", cb.note,
      CASE
        WHEN cb.ends_at - cb.starts_at = interval '1 hour' THEN 'slot'
        WHEN cb.ends_at - cb.starts_at = interval '1 day'
          AND (cb.starts_at AT TIME ZONE ${YANGON})::time = '00:00' THEN 'day'
        ELSE 'range'
      END AS kind
    FROM consultation_blocks cb
    WHERE cb.removed_at IS NULL
      AND cb.starts_at < (${date}::date + 1)::timestamp AT TIME ZONE ${YANGON}
      AND cb.ends_at > (${date}::date)::timestamp AT TIME ZONE ${YANGON}
    ORDER BY cb.created_at, cb.id`,
};

const iso = z.date().transform((date) => date.toISOString());
const monthBookingRow = z.object({ date: z.string(), count: z.number().int() });
const monthBlockedRow = z.object({
  date: z.string(),
  blocked: z.number().int(),
});
/** One booking as the day sheet shows it; also the result of the 03.5 staff actions. */
export const bookingRow = z.object({
  id: z.string(),
  studentId: z.number().int(),
  studentName: z.string(),
  mode: bookingModeSchema,
  purpose: bookingPurposeSchema,
  status: bookingStatusSchema,
  // Only https links reach the page, so a stored javascript: or http: link is never rendered.
  meetingLink: z
    .string()
    .nullable()
    .transform((link) => (link?.startsWith("https://") ? link : null)),
  completedAt: iso.nullable(),
  completedByName: z.string().nullable(),
});
const dayBookingRow = bookingRow
  .extend({ time: z.string() })
  .transform(({ time, ...booking }) => ({ time, booking }));
const dayBlockRow = z.object({
  id: z.string(),
  kind: blockKindSchema,
  startsAt: iso,
  endsAt: iso,
  note: z.string().nullable(),
});

export async function getConsultationMonth(
  query: MonthQuery,
  reader: ConsultationReader = dbReader,
): Promise<ConsultationMonth> {
  const [bookings, blocked] = await Promise.all([
    reader.monthBookings(query),
    reader.monthBlocked(query.month),
  ]);
  const days = new Map<string, ConsultationMonth["days"][number]>();
  for (const { date, count } of z.array(monthBookingRow).parse(bookings))
    days.set(date, { date, count, blocked: "none" });
  for (const { date, blocked: hours } of z
    .array(monthBlockedRow)
    .parse(blocked))
    days.set(date, {
      date,
      count: days.get(date)?.count ?? 0,
      blocked: hours >= consultationTimes.length ? "full" : "part",
    });
  return {
    month: query.month,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function getConsultationDay(
  query: DayQuery,
  reader: ConsultationReader = dbReader,
): Promise<ConsultationDay> {
  const [bookingRows, blockRows] = await Promise.all([
    reader.dayBookings(query),
    reader.dayBlocks(query.date),
  ]);
  const bookings = z.array(dayBookingRow).parse(bookingRows);
  const blocks = z.array(dayBlockRow).parse(blockRows);
  return {
    date: query.date,
    slots: consultationTimes.map((time) => {
      // Yangon is a fixed UTC+06:30 with no daylight saving, so the offset is exact.
      const startsAt = new Date(`${query.date}T${time}:00+06:30`).toISOString();
      return {
        time,
        startsAt,
        bookings: bookings
          .filter((row) => row.time === time)
          .map((row) => row.booking),
        block:
          blocks.find(
            (block) => block.startsAt <= startsAt && block.endsAt > startsAt,
          ) ?? null,
      };
    }),
  };
}

const headers = { "Cache-Control": "no-store" };

async function staffRead<Q>(
  getStaff: GetStaff,
  schema: z.ZodType<Q>,
  params: URLSearchParams,
  load: (query: Q) => Promise<unknown>,
): Promise<Response> {
  if (!(await getStaff()))
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const query = schema.safeParse(Object.fromEntries(params));
  if (!query.success)
    return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(await load(query.data), { headers });
}

/** GET /api/consultations/month?month=YYYY-MM&cancelled=0|1 */
export function consultationMonthResponse(
  params: URLSearchParams,
  deps: { getStaff: GetStaff; reader?: ConsultationReader },
): Promise<Response> {
  return staffRead(deps.getStaff, monthQuerySchema, params, (query) =>
    getConsultationMonth(query, deps.reader),
  );
}

/** GET /api/consultations/day?date=YYYY-MM-DD&cancelled=0|1 */
export function consultationDayResponse(
  params: URLSearchParams,
  deps: { getStaff: GetStaff; reader?: ConsultationReader },
): Promise<Response> {
  return staffRead(deps.getStaff, dayQuerySchema, params, (query) =>
    getConsultationDay(query, deps.reader),
  );
}
