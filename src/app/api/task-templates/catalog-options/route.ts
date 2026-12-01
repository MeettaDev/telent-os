import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getCatalogOptions } from "@/lib/server/task-template-applies";

/** Routes, visas and universities with programs for the Applies-to picker. */
export async function GET() {
  return staffJson(getStaff, () => getCatalogOptions());
}
