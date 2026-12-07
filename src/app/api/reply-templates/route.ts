import { appTemplateService } from "@/lib/server/chat-templates";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return appTemplateService(getStaff).listResponse(new URL(request.url).searchParams);
}
