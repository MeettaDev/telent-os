import "server-only";
import type { StaffMember } from "@/lib/staff-schemas";

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  listStaff: () => Promise<StaffMember[]>;
};

const headers = { "Cache-Control": "no-store" };

/**
 * GET /api/staff. Any staff member may read the list (same rule as the page). Uses getStaff,
 * not requireStaff: a route handler answers 401 JSON rather than redirecting to an HTML page.
 */
export async function staffListResponse(deps: Deps): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  return Response.json(await deps.listStaff(), { headers });
}
