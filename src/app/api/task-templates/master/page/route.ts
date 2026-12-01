import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getTemplatePage } from "@/lib/server/task-templates";

/** The master page model: from the draft when one exists, else the live revision. */
export async function GET() {
  return staffJson(getStaff, () => getTemplatePage());
}
