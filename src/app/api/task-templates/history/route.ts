import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getHistory } from "@/lib/server/task-template-publish";

/** Every published revision, newest first. */
export async function GET() {
  return staffJson(getStaff, () => getHistory());
}
