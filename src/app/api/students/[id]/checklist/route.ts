import { checklistPageResponse } from "@/lib/server/student-checklist";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return checklistPageResponse((await params).id, new URL(request.url).searchParams, { getStaff });
}
