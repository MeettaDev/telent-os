import { programsResponse } from "@/features/universities/catalog-routes";
import { listPrograms } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return programsResponse(new URL(request.url).searchParams, {
    getStaff,
    listPrograms: (query) => listPrograms(query),
  });
}
