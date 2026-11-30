import { universityHistoryResponse } from "@/features/universities/catalog-routes";
import { listUniversityHistory } from "@/lib/server/catalog-history";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ universityId: string }> },
) {
  const { universityId } = await params;
  return universityHistoryResponse(
    universityId,
    new URL(request.url).searchParams,
    {
      getStaff,
      listUniversityHistory: (id, query) => listUniversityHistory(id, query),
    },
  );
}
