import { programTypeResponse } from "@/features/universities/catalog-routes";
import { getProgramType } from "@/lib/server/program-types";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ programTypeId: string }> },
) {
  const { programTypeId } = await params;
  return programTypeResponse(programTypeId, {
    getStaff,
    getProgramType: (id) => getProgramType(id),
  });
}
