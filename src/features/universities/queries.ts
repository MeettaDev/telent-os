import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import { employerKeys } from "@/features/employers/queries";
import { taskTemplateKeys } from "@/features/task-templates/queries";
import {
  catalogRoutePageSchema,
  currencyRateSchema,
  routeNamesSchema,
  routeSettingsSchema,
  catalogUniversityPageSchema,
  catalogUniversitySchema,
  catalogUniversityHistoryPageSchema,
  catalogProgramPageSchema,
  departmentListSchema,
  type ProgramListQuery,
  type UniversityFilter,
} from "./catalog-schemas";
import type { PageSize } from "@/common/components/Pagination";
import {
  programTypeDetailSchema,
  programTypeListSchema,
} from "./program-types";

export type UniversityListParams = {
  page: number;
  pageSize: PageSize;
  q: string;
  filter: UniversityFilter;
};
export type RouteListParams = { page: number; pageSize: PageSize };

// The one key factory for catalog data. Never build these keys inline.
export const universityKeys = {
  all: ["universities"] as const,
  list: (params: UniversityListParams) =>
    [...universityKeys.all, "list", params] as const,
  /** Every page of the universities list. */
  lists: () => [...universityKeys.all, "list"] as const,
  detail: (id: string) => [...universityKeys.all, "detail", id] as const,
  /** One page of a university's change history. */
  history: (id: string, page: number) =>
    [...universityKeys.historyAll(id), page] as const,
  /** Every page of one university's history. */
  historyAll: (id: string) => [...universityKeys.all, "history", id] as const,
  routes: (params: RouteListParams) =>
    [...universityKeys.all, "routes", params] as const,
  /** Every page of the routes list. */
  routesAll: () => [...universityKeys.all, "routes"] as const,
  route: (id: string) => [...universityKeys.all, "route", id] as const,
  /** Every route's detail. */
  routeDetails: () => [...universityKeys.all, "route"] as const,
  /** The program types list (26.1). */
  programTypes: () => [...universityKeys.all, "program-types"] as const,
  /** Every program's detail (a deactivation changes the other programs' pickers). */
  programTypeAll: () => [...universityKeys.all, "program-type"] as const,
  programType: (id: string) =>
    [...universityKeys.programTypeAll(), id] as const,
  /** Every route's stored names (all routes, active or not). */
  routeNames: () => [...universityKeys.all, "route-names"] as const,
  rate: () => [...universityKeys.all, "rate"] as const,
  departments: () => [...universityKeys.all, "departments"] as const,
  programs: (params: ProgramListQuery) =>
    [...universityKeys.programsAll(), params] as const,
  /** Every page of the Programs list. */
  programsAll: () => [...universityKeys.all, "programs"] as const,
};

/** After a route save or create: the route, the routes list (active, education, counts) and the route names. */
export function invalidateRoute(queryClient: QueryClient, id: string) {
  void queryClient.invalidateQueries({ queryKey: universityKeys.route(id) });
  void queryClient.invalidateQueries({ queryKey: universityKeys.routesAll() });
  void queryClient.invalidateQueries({ queryKey: universityKeys.routeNames() });
  // A route turned on or off changes the task-template picker's suggestions.
  void queryClient.invalidateQueries({
    queryKey: taskTemplateKeys.catalogOptions(),
  });
}

/**
 * After a write that changes what the catalog shows: a program (type) save, rename, deactivation, delete or
 * route move, a department write, a link or unlink. Every closed catalog query (route tables, university
 * pages, the where-used lists, the pickers) is dropped, so it loads fresh on the next visit; the ones on
 * screen are refetched by one invalidation, which resolves once they are fresh, so an immediate re-edit
 * carries the new version. The employer offering picker shows department names too.
 */
export function invalidateCatalog(queryClient: QueryClient) {
  queryClient.removeQueries({ queryKey: universityKeys.all, type: "inactive" });
  void queryClient.invalidateQueries({ queryKey: employerKeys.departments() });
  return queryClient.invalidateQueries({ queryKey: universityKeys.all });
}

/** After any program type write (save, create, delete, connect, move, remove). */
export const invalidateProgramTypes = invalidateCatalog;

/** After a university or program save: the page (awaitable), every list page and the route counts. */
export function invalidateUniversity(queryClient: QueryClient, id: string) {
  void queryClient.invalidateQueries({ queryKey: universityKeys.lists() });
  void queryClient.invalidateQueries({
    queryKey: universityKeys.programsAll(),
  });
  void queryClient.invalidateQueries({ queryKey: universityKeys.routesAll() });
  // The task-template picker suggests the catalog's universities and programs.
  void queryClient.invalidateQueries({
    queryKey: taskTemplateKeys.catalogOptions(),
  });
  // A program save may add department names; a closed where-used list drops its old copy.
  queryClient.removeQueries({
    queryKey: universityKeys.departments(),
    type: "inactive",
  });
  void queryClient.invalidateQueries({
    queryKey: universityKeys.departments(),
  });
  void queryClient.invalidateQueries({
    queryKey: universityKeys.historyAll(id),
  });
  // Resolves once the page is refetched, so an immediate re-edit carries the new version.
  return queryClient.invalidateQueries({ queryKey: universityKeys.detail(id) });
}

/** A stale save: fetch the page again (even if it was never cached) and return the latest, or null when the fetch failed. */
export async function reloadUniversity(queryClient: QueryClient, id: string) {
  void queryClient.invalidateQueries({
    queryKey: universityKeys.historyAll(id),
  });
  try {
    return await queryClient.fetchQuery({
      queryKey: universityKeys.detail(id),
      queryFn: () => fetchUniversity(queryClient, id),
      staleTime: 0,
    });
  } catch {
    return null;
  }
}

export class CatalogNotFoundError extends Error {}
export class CatalogSessionError extends Error {}

// A missing id or an ended session will not change on retry.
const retry = (count: number, error: Error) =>
  !(
    error instanceof CatalogNotFoundError ||
    error instanceof CatalogSessionError
  ) && count < 3;

// Reuse the cached data across page switches; fetch only with no data, or after a write invalidates it.
const cached = {
  staleTime: Infinity,
  refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry,
} as const;

async function getJson<T extends z.ZodType>(
  queryClient: QueryClient,
  url: string,
  schema: T,
): Promise<z.infer<T>> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 401) {
    // Same as staff queries: the session ended, so clear the cache and sign in again.
    queryClient.clear();
    window.location.replace(
      `/login?next=${encodeURIComponent(window.location.pathname)}`,
    );
    throw new CatalogSessionError("Session ended");
  }
  if (response.status === 404) throw new CatalogNotFoundError(url);
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
  return schema.parse(await response.json());
}

/** GET /api/universities, one page; a page not cached yet shows the skeleton. */
export function useUniversities(params: UniversityListParams) {
  const queryClient = useQueryClient();
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    q: params.q,
    filter: params.filter,
  });
  return useQuery({
    ...cached,
    queryKey: universityKeys.list(params),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities?${search}`,
        catalogUniversityPageSchema,
      ),
  });
}

const fetchUniversity = (queryClient: QueryClient, id: string) =>
  getJson(
    queryClient,
    `/api/universities/${encodeURIComponent(id)}`,
    catalogUniversitySchema,
  );

/** GET /api/universities/[id]; a 404 surfaces as CatalogNotFoundError. */
export function useUniversity(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.detail(id),
    queryFn: () => fetchUniversity(queryClient, id),
  });
}

/** GET /api/universities/programs, one page; a page not cached yet shows the skeleton. */
export function usePrograms(params: ProgramListQuery) {
  const queryClient = useQueryClient();
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    q: params.q,
    filter: params.filter,
  });
  if (params.routeId) search.set("routeId", params.routeId);
  if (params.visa) search.set("visa", params.visa);
  return useQuery({
    ...cached,
    queryKey: universityKeys.programs(params),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/programs?${search}`,
        catalogProgramPageSchema,
      ),
  });
}

/** GET /api/universities/[id]/history?page=, newest first. */
export function useUniversityHistory(id: string, page: number) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.history(id, page),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/${encodeURIComponent(id)}/history?page=${page}`,
        catalogUniversityHistoryPageSchema,
      ),
  });
}

/** GET /api/universities/routes, one page. */
export function useCatalogRoutes(params: RouteListParams) {
  const queryClient = useQueryClient();
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
  });
  return useQuery({
    ...cached,
    queryKey: universityKeys.routes(params),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/routes?${search}`,
        catalogRoutePageSchema,
      ),
  });
}

/** GET /api/universities/routes/[routeId]; a 404 surfaces as CatalogNotFoundError. */
export function useRouteSettings(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.route(id),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/routes/${encodeURIComponent(id)}`,
        routeSettingsSchema,
      ),
  });
}

/** GET /api/universities/route-names: every route's stored names, for every place that shows a route name. */
export function useRouteNameRows() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    // Fresh for a minute, and refetched on focus: another staff member's rename shows without a hard reload.
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    queryKey: universityKeys.routeNames(),
    queryFn: () =>
      getJson(queryClient, "/api/universities/route-names", routeNamesSchema),
  });
}

/** GET /api/universities/rate: MMK per 1 KRW. */
export function useCurrencyRate() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.rate(),
    queryFn: () =>
      getJson(queryClient, "/api/universities/rate", currencyRateSchema),
  });
}

/** GET /api/universities/departments: every department name, for the program dialog's suggestions. */
export function useDepartments() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.departments(),
    queryFn: () =>
      getJson(
        queryClient,
        "/api/universities/departments",
        departmentListSchema,
      ),
  });
}

/** GET /api/universities/program-types: every program type with its route count. */
export function useProgramTypes() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.programTypes(),
    queryFn: () =>
      getJson(
        queryClient,
        "/api/universities/program-types",
        programTypeListSchema,
      ),
  });
}

/** GET /api/universities/program-types/[id]: one program, its routes and the routes it could take; a 404 surfaces as CatalogNotFoundError. */
export function useProgramType(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.programType(id),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/program-types/${encodeURIComponent(id)}`,
        programTypeDetailSchema,
      ),
  });
}
