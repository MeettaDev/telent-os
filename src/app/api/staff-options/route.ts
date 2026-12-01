import { getStaff } from "@/lib/server/staff";
import { staffOptionsResponse } from "@/lib/server/student-intake-actions";

export async function GET(request: Request) {
  return staffOptionsResponse(new URL(request.url).searchParams, { getStaff });
}
