import { consultationTodayResponse } from "@/lib/server/consultation-actions";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return consultationTodayResponse({ getStaff });
}
