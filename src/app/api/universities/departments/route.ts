import { departmentsResponse } from "@/features/universities/catalog-routes";
import { listDepartments } from "@/lib/server/catalog";
import { listDepartmentPage } from "@/lib/server/departments";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return departmentsResponse(new URL(request.url).searchParams, {
    getStaff,
    listDepartments: () => listDepartments(),
    listDepartmentPage: (query) => listDepartmentPage(query),
  });
}
