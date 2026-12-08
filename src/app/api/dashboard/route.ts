import { dashboardResponse } from "@/lib/server/dashboard";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return dashboardResponse({ getStaff });
}
