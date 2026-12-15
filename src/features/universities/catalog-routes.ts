import "server-only";
import type {
  ProgramTypeDetail,
  ProgramTypeList,
} from "@/lib/server/program-types";
import type {
  DepartmentDetail,
  DepartmentListPage,
  DepartmentOfferings,
} from "@/lib/server/departments";
import { staffJson } from "@/lib/server/staff-json";
import {
  departmentOfferingsQuerySchema,
  departmentPageQuerySchema,
  historyQuerySchema,
  programListQuerySchema,
  routeListQuerySchema,
  universityListQuerySchema,
  type CatalogProgramPage,
  type CatalogRoutePage,
  type CatalogUniversity,
  type CatalogUniversityHistoryPage,
  type CatalogUniversityPage,
  type HistoryQuery,
  type CurrencyRate,
  type DepartmentPageQuery,
  type ProgramListQuery,
  type RouteListQuery,
  type RouteNames,
  type RouteSettings,
  type UniversityListQuery,
} from "./catalog-schemas";

type GetStaff = () => Promise<{ userId: number } | null>;

const headers = { "Cache-Control": "no-store" };

// Any staff member may read the catalog (same rule as the pages).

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
  return staffJson(deps.getStaff, () =>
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
  return staffJson(deps.getStaff, () => deps.getUniversity(id));
}

/** GET /api/universities/routes?page&pageSize: bad values fall back to the defaults. */
export function routesResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listRoutes: (query: RouteListQuery) => Promise<CatalogRoutePage>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, () =>
    deps.listRoutes(routeListQuerySchema.parse(Object.fromEntries(params))),
  );
}

/** GET /api/universities/programs?q&routeId&visa&filter&page&pageSize: bad values fall back to the defaults. */
export function programsResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listPrograms: (query: ProgramListQuery) => Promise<CatalogProgramPage>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, () =>
    deps.listPrograms(programListQuerySchema.parse(Object.fromEntries(params))),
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
  return staffJson(deps.getStaff, () => deps.getRouteSettings(id));
}

/** GET /api/universities/route-names: every route's id and stored names, inactive ones too. */
export function routeNamesResponse(deps: {
  getStaff: GetStaff;
  listRouteNames: () => Promise<RouteNames>;
}): Promise<Response> {
  return staffJson(deps.getStaff, deps.listRouteNames);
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

/**
 * GET /api/universities/departments: without page or pageSize, every department name (the offering
 * dialog's picker; q is ignored). 26.5: with either, one page of the Departments table
 * (?page&pageSize&q; bad values fall back to the defaults).
 */
export function departmentsResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listDepartments: () => Promise<string[]>;
    listDepartmentPage: (
      query: DepartmentPageQuery,
    ) => Promise<DepartmentListPage>;
  },
): Promise<Response> {
  if (!params.has("page") && !params.has("pageSize"))
    return staffJson(deps.getStaff, deps.listDepartments);
  return staffJson(deps.getStaff, () =>
    deps.listDepartmentPage(
      departmentPageQuerySchema.parse(Object.fromEntries(params)),
    ),
  );
}

/** GET /api/universities/departments/[departmentId]: the department and its offering links; 404 for a bad or unknown id. */
export function departmentResponse(
  id: string,
  deps: {
    getStaff: GetStaff;
    getDepartment: (id: string) => Promise<DepartmentDetail | null>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, () => deps.getDepartment(id));
}

/**
 * GET /api/universities/departments/[departmentId]/offerings?universityId: the link picker, one
 * university's live offerings with whether this department is linked. 404 for a missing or bad
 * universityId, or an unknown department or university.
 */
export function departmentOfferingsResponse(
  id: string,
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    listDepartmentOfferings: (
      departmentId: string,
      universityId: bigint,
    ) => Promise<DepartmentOfferings | null>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, async () => {
    const query = departmentOfferingsQuerySchema.safeParse(
      Object.fromEntries(params),
    );
    if (!query.success) return null;
    return deps.listDepartmentOfferings(id, BigInt(query.data.universityId));
  });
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
  return staffJson(deps.getStaff, () =>
    deps.listUniversityHistory(
      id,
      historyQuerySchema.parse(Object.fromEntries(params)),
    ),
  );
}

/** GET /api/universities/program-types: every program type (26.1), no paging. */
export function programTypesResponse(deps: {
  getStaff: GetStaff;
  listProgramTypes: () => Promise<ProgramTypeList>;
}): Promise<Response> {
  return staffJson(deps.getStaff, deps.listProgramTypes);
}

/** GET /api/universities/program-types/[programTypeId]: the program, its routes and candidates; 404 when unknown. */
export function programTypeResponse(
  id: string,
  deps: {
    getStaff: GetStaff;
    getProgramType: (id: string) => Promise<ProgramTypeDetail | null>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, () => deps.getProgramType(id));
}
