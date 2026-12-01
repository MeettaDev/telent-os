import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getStep } from "@/lib/server/task-templates";

/** 404 for an unknown step, or a step of another task. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ taskKey: string; stepKey: string }> },
) {
  const { taskKey, stepKey } = await params;
  return staffJson(getStaff, () => getStep(taskKey, stepKey));
}
