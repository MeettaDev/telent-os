import { universityResponse } from "@/features/universities/catalog-routes";
import { getUniversity } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ universityId: string }> },
) {
  const { universityId } = await params;
  return universityResponse(universityId, {
    getStaff,
    getUniversity: (id) => getUniversity(id),
  });
}
