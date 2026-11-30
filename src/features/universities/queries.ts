import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { z } from "zod";
import {
  catalogRoutePageSchema,
  catalogUniversityPageSchema,
  catalogUniversitySchema,
  type UniversityFilter,
} from "./catalog-schemas";
import type { PageSize } from "@/common/components/Pagination";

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
  detail: (id: string) => [...universityKeys.all, "detail", id] as const,
  routes: (params: RouteListParams) =>
    [...universityKeys.all, "routes", params] as const,
};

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
  refetchOnMount: false,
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

/** GET /api/universities, one page; the previous page stays on screen while the next loads. */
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
    placeholderData: keepPreviousData,
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities?${search}`,
        catalogUniversityPageSchema,
      ),
  });
}

/** GET /api/universities/[id]; a 404 surfaces as CatalogNotFoundError. */
export function useUniversity(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.detail(id),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/${encodeURIComponent(id)}`,
        catalogUniversitySchema,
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
    placeholderData: keepPreviousData,
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/routes?${search}`,
        catalogRoutePageSchema,
      ),
  });
}
