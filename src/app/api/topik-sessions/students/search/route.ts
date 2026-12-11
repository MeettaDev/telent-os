import { dbTopikStudentReader, topikStudentSearchResponse } from "@/lib/server/topik-sessions";
import { getStaff } from "@/lib/server/staff";

/** Staff only (401 JSON), no-store. `?q=` name or email, 2–100 chars; at most 20 rows. `&for=pastExam`: any active student (09.5). */
export async function GET(request: Request) {
  return topikStudentSearchResponse(new URL(request.url).searchParams, { getStaff, reader: dbTopikStudentReader });
}
