import { planPageResponse } from "@/lib/server/student-plan";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return planPageResponse((await params).id, { getStaff });
}
