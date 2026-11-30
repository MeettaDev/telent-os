import "server-only";
import {
  historyQuerySchema,
  routeListQuerySchema,
  universityListQuerySchema,
  type CatalogRoutePage,
  type CatalogUniversity,
  type CatalogUniversityHistoryPage,
  type CatalogUniversityPage,
  type HistoryQuery,
  type CurrencyRate,
  type RouteListQuery,
  type RouteSettings,
  type UniversityListQuery,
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

/** GET /api/universities?page&pageSize&q&filter: bad values fall back to the defaults. */
export function universitiesResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listUniversities: (
      query: UniversityListQuery,
    ) => Promise<CatalogUniversityPage>;
  },
): Promise<Response> {
  return guarded(deps.getStaff, () =>
    deps.listUniversities(
      universityListQuerySchema.parse(Object.fromEntries(params)),
    ),
  );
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

/** GET /api/universities/routes?page&pageSize: bad values fall back to the defaults. */
export function routesResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listRoutes: (query: RouteListQuery) => Promise<CatalogRoutePage>;
  },
): Promise<Response> {
  return guarded(deps.getStaff, () =>
    deps.listRoutes(routeListQuerySchema.parse(Object.fromEntries(params))),
  );
}

/** GET /api/universities/routes/[routeId]: 404 for an unknown route. */
export function routeSettingsResponse(
  id: string,
  deps: {
    getStaff: GetStaff;
    getRouteSettings: (id: string) => Promise<RouteSettings | null>;
  },
): Promise<Response> {
  return guarded(deps.getStaff, () => deps.getRouteSettings(id));
}

/** GET /api/universities/rate: the MMK rate, or 200 with null when none is set. */
export async function currencyRateResponse(deps: {
  getStaff: GetStaff;
  getCurrencyRate: () => Promise<CurrencyRate | null>;
}): Promise<Response> {
  if (!(await deps.getStaff()))
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  return Response.json(await deps.getCurrencyRate(), { headers });
}

/** GET /api/universities/departments: every department name, for suggestions. */
export function departmentsResponse(deps: {
  getStaff: GetStaff;
  listDepartments: () => Promise<string[]>;
}): Promise<Response> {
  return guarded(deps.getStaff, deps.listDepartments);
}

/** GET /api/universities/[universityId]/history?page: 10 rows a page; a bad page → 1; 404 for a bad or unknown id. */
export function universityHistoryResponse(
  id: string,
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listUniversityHistory: (
      id: string,
      query: HistoryQuery,
    ) => Promise<CatalogUniversityHistoryPage | null>;
  },
): Promise<Response> {
  return guarded(deps.getStaff, () =>
    deps.listUniversityHistory(
      id,
      historyQuerySchema.parse(Object.fromEntries(params)),
    ),
  );
}
