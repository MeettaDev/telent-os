import "server-only";
import { z } from "zod";
import { bookingModeSchema, bookingStatusSchema } from "@/features/consultations/types";
import type { InboxBooking } from "@/features/inbox/queries";
import { db } from "./db";

// The read-only admin booking card (13.3) reads the booking's current state on each show, so a
// reschedule, cancel or outcome is never stale. Any active staff member may read any booking.

type GetStaff = () => Promise<{ userId: number } | null>;

const headers = { "Cache-Control": "no-store" };
const bookingIdParam = z.uuid().transform((id) => id.toLowerCase());

const bookingRow = z.object({
  id: z.string(),
  status: bookingStatusSchema,
  startsAt: z.date().transform((date) => date.toISOString()),
  mode: bookingModeSchema,
  // Only https links reach the page (same rule as the Consultations sheet).
  meetingLink: z
    .string()
    .nullable()
    .transform((link) => (link?.startsWith("https://") ? link : null)),
});

const dbFind = async (bookingId: string): Promise<unknown> => {
  const [row] = await db.$queryRaw<unknown[]>`
    SELECT b.id::text, b.status::text, b.starts_at AS "startsAt", b.mode, b.meeting_link AS "meetingLink"
    FROM booking b
    WHERE b.id = ${bookingId}::uuid
      -- Both purposes on purpose: a card can follow any booking an event names.
      AND b.purpose IN ('consultation', 'interview_practice')`;
  return row ?? null;
};

/** GET /api/inbox/bookings/[bookingId] → InboxBooking. 401 without active staff (getStaff: active admin or super_admin), 400 bad id, 404 missing. */
export async function inboxBookingResponse(
  id: string,
  { getStaff, find = dbFind }: { getStaff: GetStaff; find?: (bookingId: string) => Promise<unknown> },
): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const bookingId = bookingIdParam.safeParse(id);
  if (!bookingId.success) return Response.json({ error: "invalid" }, { status: 400, headers });
  const row = await find(bookingId.data);
  if (row === null) return Response.json({ error: "not_found" }, { status: 404, headers });
  const body: InboxBooking = bookingRow.parse(row);
  return Response.json(body, { headers });
}
