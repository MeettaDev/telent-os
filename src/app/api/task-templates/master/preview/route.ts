import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getPlanPreview } from "@/lib/server/task-templates";

/** `?routeId=&visaId=&universityProgramId=`: what that plan gets from the draft (or live). 404 for a bad or unknown plan. */
export async function GET(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  return staffJson(getStaff, () => getPlanPreview(query));
}
