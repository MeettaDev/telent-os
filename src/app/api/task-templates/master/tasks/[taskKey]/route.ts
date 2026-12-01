import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getTask } from "@/lib/server/task-templates";

/** 404 for an unknown task. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ taskKey: string }> },
) {
  const { taskKey } = await params;
  return staffJson(getStaff, () => getTask(taskKey));
}
