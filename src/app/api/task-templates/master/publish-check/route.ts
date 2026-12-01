import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { dbDraftWriter } from "@/lib/server/task-template-draft";
import { getPublishCheck } from "@/lib/server/task-template-publish";

/** The publish dialog: the draft's problems and its changes vs the live revision (404 without a draft). */
export async function GET() {
  return staffJson(getStaff, () => getPublishCheck(dbDraftWriter));
}
