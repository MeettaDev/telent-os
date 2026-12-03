import { inboxThreadsResponse } from "@/lib/server/inbox";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return inboxThreadsResponse(new URL(request.url).searchParams, { getStaff });
}
