import { countRecipients, recipientsResponse } from "@/lib/server/announcements";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return recipientsResponse({ getStaff, count: () => countRecipients() });
}
