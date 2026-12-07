import { yangonToday } from "@/shared/checklist/status";
import { dbTopikStudentReader, topikStudentsResponse } from "@/lib/server/topik-sessions";
import { getStaff } from "@/lib/server/staff";

/** Staff only (401 JSON), no-store. `?session=<uuid|all>&page=<n>`; no session = the newest with rows. */
export async function GET(request: Request) {
  return topikStudentsResponse(new URL(request.url).searchParams, {
    getStaff,
    reader: dbTopikStudentReader,
    today: () => yangonToday(),
  });
}
