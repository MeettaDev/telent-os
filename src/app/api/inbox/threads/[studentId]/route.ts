import { inboxThreadResponse } from "@/lib/server/inbox";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ studentId: string }> }) {
  return inboxThreadResponse((await params).studentId, { getStaff });
}
