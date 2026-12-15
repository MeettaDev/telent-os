import { contentListResponse, listContent } from "@/lib/server/content";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return contentListResponse(new URL(request.url).searchParams, {
    getStaff,
    list: (query) => listContent(query),
  });
}
