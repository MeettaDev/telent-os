import { appGuideService } from "@/lib/server/chat-guides";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return appGuideService(getStaff).listResponse(new URL(request.url).searchParams);
}
