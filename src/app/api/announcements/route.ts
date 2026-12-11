import { announcementListQuerySchema } from "@/features/announcements/schemas";
import { listAnnouncements } from "@/lib/server/announcements";
import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";

/** GET /api/announcements?page=: any staff member; 401 JSON without a staff session. A bad page is 1. */
export async function GET(request: Request) {
  const page = new URL(request.url).searchParams.get("page") ?? undefined;
  return staffJson(getStaff, () => listAnnouncements(announcementListQuerySchema.parse({ page })));
}
