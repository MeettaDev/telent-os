import "server-only";

type GetStaff = () => Promise<{ userId: number } | null>;

const headers = { "Cache-Control": "no-store" };

/**
 * A staff-only JSON read for route handlers: 401 before any read, 404 when `load` returns null,
 * never cached. Uses getStaff, not requireStaff: a route handler answers 401 JSON rather than
 * redirecting to an HTML page.
 */
export async function staffJson(
  getStaff: GetStaff,
  load: () => Promise<unknown>,
): Promise<Response> {
  if (!(await getStaff()))
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const body = await load();
  if (body === null)
    return Response.json({ error: "not_found" }, { status: 404, headers });
  return Response.json(body, { headers });
}
