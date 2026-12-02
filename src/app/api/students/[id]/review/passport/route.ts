import { documentReviewResponse } from "@/lib/server/evidence-review";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return documentReviewResponse((await params).id, "passport", { getStaff });
}
