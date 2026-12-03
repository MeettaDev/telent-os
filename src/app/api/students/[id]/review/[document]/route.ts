import { documentReviewResponse } from "@/lib/server/evidence-review";
import { getStaff } from "@/lib/server/staff";

// GET /api/students/[id]/review/(passport|photo-x2|application-form|legalized-papers)[?stage=<step key>]

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; document: string }> },
) {
  const { id, document } = await params;
  return documentReviewResponse(id, document, {
    getStaff,
    stage: new URL(request.url).searchParams.get("stage"),
  });
}
