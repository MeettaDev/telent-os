import { dbPastExamStore, pastExamsResponse } from "@/lib/server/topik-past-exams";
import { getStaff } from "@/lib/server/staff";

/** Staff only (401 JSON), no-store. `?page=<n ≥ 1>&studentId=<id>`; bad or unknown params → 400. */
export async function GET(request: Request) {
  return pastExamsResponse(new URL(request.url).searchParams, { getStaff, list: dbPastExamStore.list });
}
