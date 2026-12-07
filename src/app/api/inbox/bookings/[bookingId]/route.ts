import { inboxBookingResponse } from "@/lib/server/inbox-booking";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ bookingId: string }> }) {
  return inboxBookingResponse((await params).bookingId, { getStaff });
}
