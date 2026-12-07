import { applicationResponse } from "@/lib/server/application-steps";
import { getStaff } from "@/lib/server/staff";

// GET /api/students/[id]/application → { task: null } | ApplicationCase (feature doc 10.2, the University application card).

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return applicationResponse((await params).id, { getStaff });
}
