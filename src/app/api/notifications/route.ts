import { notificationsResponse } from "@/lib/server/notifications";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return notificationsResponse(new URL(request.url).searchParams, { getStaff });
}
