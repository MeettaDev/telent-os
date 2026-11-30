import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { z } from "zod";
import {
  catalogRouteListSchema,
  catalogUniversityListSchema,
  catalogUniversitySchema,
} from "./catalog-schemas";

// The one key factory for catalog data. Never build these keys inline.
export const universityKeys = {
  all: ["universities"] as const,
  list: () => [...universityKeys.all, "list"] as const,
  detail: (id: string) => [...universityKeys.all, "detail", id] as const,
  routes: () => [...universityKeys.all, "routes"] as const,
};

export class CatalogNotFoundError extends Error {}
export class CatalogSessionError extends Error {}

// A missing id or an ended session will not change on retry.
const retry = (count: number, error: Error) =>
  !(error instanceof CatalogNotFoundError || error instanceof CatalogSessionError) && count < 3;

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

/** GET /api/universities. */
export function useUniversities() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.list(),
    queryFn: () =>
      getJson(queryClient, "/api/universities", catalogUniversityListSchema),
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

/** GET /api/universities/routes. */
export function useCatalogRoutes() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: universityKeys.routes(),
    queryFn: () =>
      getJson(queryClient, "/api/universities/routes", catalogRouteListSchema),
  });
}
