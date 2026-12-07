import { fileRequestDeps, requestableFilesResponse } from "@/lib/server/inbox-file-request";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ studentId: string }> }) {
  return requestableFilesResponse((await params).studentId, fileRequestDeps(getStaff));
}
