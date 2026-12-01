import { getStaff } from "@/lib/server/staff";
import { staffJson } from "@/lib/server/staff-json";
import { getRevisionPage } from "@/lib/server/task-template-publish";

/** One published revision, read-only (404 for an unknown or malformed number). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ revision: string }> },
) {
  // params are read inside load: after the staff check.
  return staffJson(getStaff, async () =>
    getRevisionPage((await params).revision),
  );
}
