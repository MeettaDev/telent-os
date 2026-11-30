import "server-only";
import { z } from "zod";
import type { StaffMember } from "@/lib/staff-schemas";

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  listStaff: (range: { offset: number; limit: number }) => Promise<{ rows: StaffMember[]; total: number }>;
};

// The sizes the shared Pagination offers; anything else is a 400, not a silent default.
const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.enum(["5", "10", "25", "100"]).default("10").transform(Number),
});

const headers = { "Cache-Control": "no-store" };

/**
 * GET /api/staff?page=&pageSize= → { rows, total, page, pageSize }. Any staff member may read the
 * list (same rule as the page). Uses getStaff, not requireStaff: a route handler answers 401 JSON
 * rather than redirecting to an HTML page.
 */
export async function staffListResponse(request: Request, deps: Deps): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const query = querySchema.safeParse({
    page: params.get("page") ?? undefined,
    pageSize: params.get("pageSize") ?? undefined,
  });
  if (!query.success) return Response.json({ error: "invalid" }, { status: 400, headers });
  const { page, pageSize } = query.data;
  const { rows, total } = await deps.listStaff({ offset: (page - 1) * pageSize, limit: pageSize });
  return Response.json({ rows, total, page, pageSize }, { headers });
}
