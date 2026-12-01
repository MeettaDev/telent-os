import { studentDetailResponse } from "@/lib/server/student-detail";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return studentDetailResponse((await params).id, { getStaff });
}
