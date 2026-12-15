import { departmentOfferingsResponse } from "@/features/universities/catalog-routes";
import { listDepartmentOfferings } from "@/lib/server/departments";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ departmentId: string }> },
) {
  const { departmentId } = await params;
  return departmentOfferingsResponse(
    departmentId,
    new URL(request.url).searchParams,
    {
      getStaff,
      listDepartmentOfferings: (id, universityId) =>
        listDepartmentOfferings(id, universityId),
    },
  );
}
