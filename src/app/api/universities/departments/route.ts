import { departmentsResponse } from "@/features/universities/catalog-routes";
import { listDepartments } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return departmentsResponse({
    getStaff,
    listDepartments: () => listDepartments(),
  });
}
