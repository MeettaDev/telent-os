import { getStaff } from "@/lib/server/staff";
import { visaCaseResponse } from "@/lib/server/visa-case";

// GET /api/students/[id]/visa → { case: VisaCase | null } (feature doc 11.2, the Visa card).

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return visaCaseResponse((await params).id, { getStaff });
}
