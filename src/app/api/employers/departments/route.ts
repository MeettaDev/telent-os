import {
  departmentOptionsResponse,
  listDepartmentOptions,
} from "@/lib/server/employers";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return departmentOptionsResponse({
    getStaff,
    list: () => listDepartmentOptions(),
  });
}
