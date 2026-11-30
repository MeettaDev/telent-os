import "server-only";
import type {
  CatalogRoute,
  CatalogUniversity,
  CatalogUniversityRow,
} from "./catalog-schemas";

type GetStaff = () => Promise<{ userId: number } | null>;

const headers = { "Cache-Control": "no-store" };

/**
 * Any staff member may read the catalog (same rule as the pages). Uses getStaff, not
 * requireStaff: a route handler answers 401 JSON rather than redirecting to an HTML page.
 */
async function guarded(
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

/** GET /api/universities. */
export function universitiesResponse(deps: {
  getStaff: GetStaff;
  listUniversities: () => Promise<CatalogUniversityRow[]>;
}): Promise<Response> {
  return guarded(deps.getStaff, deps.listUniversities);
}

/** GET /api/universities/[universityId]: 404 for a bad or unknown id. */
export function universityResponse(
  id: string,
  deps: {
    getStaff: GetStaff;
    getUniversity: (id: string) => Promise<CatalogUniversity | null>;
  },
): Promise<Response> {
  return guarded(deps.getStaff, () => deps.getUniversity(id));
}

/** GET /api/universities/routes. */
export function routesResponse(deps: {
  getStaff: GetStaff;
  listRoutes: () => Promise<CatalogRoute[]>;
}): Promise<Response> {
  return guarded(deps.getStaff, deps.listRoutes);
}
