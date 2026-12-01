import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getMaster } from "@/lib/server/task-templates";

export async function GET() {
  return staffJson(getStaff, () => getMaster());
}
