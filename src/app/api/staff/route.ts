import { staffListResponse } from "@/features/staff/staff-list-route";
import { getStaff } from "@/lib/server/staff";
import { listStaff } from "@/lib/server/staff-directory";

export async function GET(request: Request) {
  return staffListResponse(request, { getStaff, listStaff: (range) => listStaff(range) });
}
