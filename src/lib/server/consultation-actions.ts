import "server-only";
import { z } from "zod";
import {
  bookingActionInputSchema,
  meetingLinkInputSchema,
  type BookingActionError,
  type BookingActionResult,
} from "@/features/consultations/types";
import { bookingRow, bookingSelect, gridHours } from "./consultations";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";

// Staff actions on a booking and the My Work tile count (feature doc 03.5).

type GetStaff = () => Promise<{ userId: number } | null>;
export type BookingAction = "complete" | "no_show" | "delayed";

export type BookingStore = {
  /** One conditional UPDATE ... RETURNING; the booking row, or null when no row matched. */
  update(
    action: BookingAction | "link",
    bookingId: string,
    userId: number,
    link?: string | null,
  ): Promise<unknown>;
  /** The booking row plus `started` (starts_at <= now()), or null. */
  find(bookingId: string): Promise<unknown>;
  /** Open bookings in today's Yangon grid hours. */
  todayOpen(): Promise<unknown>;
};

const YANGON = "Asia/Yangon";
const sql = Prisma.sql;
const STARTED = sql`b.starts_at <= now() AS started`;
const OPEN = sql`b.status IN ('scheduled', 'delayed')`;

const change: Record<
  BookingAction | "link",
  (userId: number, link: string | null) => Prisma.Sql
> = {
  complete: (userId) =>
    sql`SET status = 'completed', completed_at = now(), completed_by = ${userId}
      WHERE ${OPEN} AND b.starts_at <= now()`,
  no_show: () =>
    sql`SET status = 'no_show' WHERE ${OPEN} AND b.starts_at <= now()`,
  delayed: () => sql`SET status = 'delayed' WHERE b.status = 'scheduled'`,
  link: (_, link) =>
    sql`SET meeting_link = ${link} WHERE ${OPEN} AND b.mode = 'online'`,
};

/** The SQL store on a client; a transaction client lets the SQL be checked against Neon and rolled back. */
export const sqlStore = (
  client: Pick<typeof db, "$queryRaw">,
): BookingStore => ({
  async update(action, bookingId, userId, link) {
    const rows = await client.$queryRaw<unknown[]>`
      WITH b AS (
        UPDATE booking b ${change[action](userId, link ?? null)} AND b.id = ${bookingId}::uuid
        RETURNING b.*)
      ${bookingSelect(sql`b`, STARTED)}`;
    return rows[0] ?? null;
  },
  async find(bookingId) {
    const rows = await client.$queryRaw<unknown[]>`
      ${bookingSelect(sql`booking b`, STARTED)} WHERE b.id = ${bookingId}::uuid`;
    return rows[0] ?? null;
  },
  async todayOpen() {
    const [row] = await client.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM booking b
      WHERE ${OPEN}
        AND b.starts_at >= (now() AT TIME ZONE ${YANGON})::date::timestamp AT TIME ZONE ${YANGON}
        AND b.starts_at < ((now() AT TIME ZONE ${YANGON})::date + 1)::timestamp AT TIME ZONE ${YANGON}
        AND extract(hour FROM b.starts_at AT TIME ZONE ${YANGON}) BETWEEN ${gridHours.first} AND ${gridHours.last}`;
    return row?.count;
  },
});
const dbStore = sqlStore(db);

const stateRow = bookingRow.extend({ started: z.boolean() });
const reached: Record<BookingAction, string> = {
  complete: "completed",
  no_show: "no_show",
  delayed: "delayed",
};

/** Nothing was updated: the booking's current state decides between ok (already done) and a code. */
async function explain(
  store: BookingStore,
  action: BookingAction | "link",
  bookingId: string,
): Promise<BookingActionResult> {
  const found = await store.find(bookingId);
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

export function createBookingActions({
  getStaff,
  store = dbStore,
}: {
  getStaff: GetStaff;
  store?: BookingStore;
}) {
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
    const { bookingId, link } = { link: undefined, ...parsed.data };
    const updated = await store.update(action, bookingId, staff.userId, link);
    if (!updated) return explain(store, action, bookingId);
    return { ok: true, booking: bookingRow.parse(updated) };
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
