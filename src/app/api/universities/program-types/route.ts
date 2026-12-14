import { programTypesResponse } from "@/features/universities/catalog-routes";
import { listProgramTypes } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return programTypesResponse({
    getStaff,
    listProgramTypes: () => listProgramTypes(),
  });
}
