import { universitiesResponse } from "@/features/universities/catalog-routes";
import { listUniversities } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return universitiesResponse(new URL(request.url).searchParams, {
    getStaff,
    listUniversities: (query) => listUniversities(query),
  });
}
