import { studentsSummaryResponse } from "@/lib/server/students";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return studentsSummaryResponse({ getStaff });
}
