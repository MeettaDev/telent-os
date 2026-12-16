import { contentItemResponse, getContent } from "@/lib/server/content";
import { contentPublicUrl } from "@/lib/server/content-images";
import { getStaff } from "@/lib/server/staff";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return contentItemResponse(id, {
    getStaff,
    get: (itemId) => getContent(itemId, { imageBase: contentPublicUrl() }),
  });
}
