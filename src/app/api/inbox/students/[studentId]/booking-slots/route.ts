import { bookCallDeps, bookingSlotsResponse } from "@/lib/server/inbox-book-call";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ studentId: string }> }) {
  return bookingSlotsResponse((await params).studentId, bookCallDeps(getStaff));
}
