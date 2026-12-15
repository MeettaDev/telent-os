import { departmentResponse } from "@/features/universities/catalog-routes";
import { getDepartment } from "@/lib/server/departments";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ departmentId: string }> },
) {
  const { departmentId } = await params;
  return departmentResponse(departmentId, {
    getStaff,
    getDepartment: (id) => getDepartment(id),
  });
}
