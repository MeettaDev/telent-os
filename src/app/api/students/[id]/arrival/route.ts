import { arrivalCaseResponse } from "@/lib/server/arrival-case";
import { getStaff } from "@/lib/server/staff";

// GET /api/students/[id]/arrival → { case: ArrivalCase | null } (feature doc 12.1, the Arrival card).

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return arrivalCaseResponse((await params).id, { getStaff });
}
