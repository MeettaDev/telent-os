import { dbLongTermReader, longTermGoalsResponse } from "@/lib/server/long-term-goals";
import { getStaff } from "@/lib/server/staff";

// GET /api/students/[id]/long-term-goals → the Long-term goals card (feature doc 09.3). Staff only.

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return longTermGoalsResponse((await params).id, { getStaff, reader: dbLongTermReader });
}
