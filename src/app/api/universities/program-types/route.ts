import { programTypesResponse } from "@/features/universities/catalog-routes";
import { listProgramTypes } from "@/lib/server/program-types";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return programTypesResponse({
    getStaff,
    listProgramTypes: () => listProgramTypes(),
  });
}
