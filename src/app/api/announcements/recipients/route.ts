import { countRecipients } from "@/lib/server/announcements";
import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";

/** GET /api/announcements/recipients: active students now; any staff member, 401 JSON otherwise. */
export async function GET() {
  return staffJson(getStaff, () => countRecipients());
}
