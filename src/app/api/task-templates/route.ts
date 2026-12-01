import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getTemplateSummary } from "@/lib/server/task-templates";

/** The list's one row. */
export async function GET() {
  return staffJson(getStaff, () => getTemplateSummary());
}
