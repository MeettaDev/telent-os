import { announcementsResponse, listAnnouncements } from "@/lib/server/announcements";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return announcementsResponse(new URL(request.url).searchParams, {
    getStaff,
    list: (query) => listAnnouncements(query),
  });
}
