import { contentOptionsResponse, listContentOptions } from "@/lib/server/content";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return contentOptionsResponse(new URL(request.url).searchParams, {
    getStaff,
    options: (itemId) => listContentOptions(itemId),
  });
}
