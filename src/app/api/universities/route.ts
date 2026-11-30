import { universitiesResponse } from "@/features/universities/catalog-routes";
import { listUniversities } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return universitiesResponse({
    getStaff,
    listUniversities: () => listUniversities(),
  });
}
