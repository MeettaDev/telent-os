import { staffListResponse } from "@/features/staff/staff-list-route";
import { getStaff } from "@/lib/server/staff";
import { listStaff } from "@/lib/server/staff-directory";

export async function GET() {
  return staffListResponse({ getStaff, listStaff: () => listStaff() });
}
