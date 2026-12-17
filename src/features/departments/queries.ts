import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import {
  CatalogNotFoundError,
  CatalogSessionError,
  invalidateCatalog,
  universityKeys,
} from "@/features/universities/queries";
import {
  departmentLinksSchema,
  departmentOfferingsSchema,
  departmentPageSchema,
  type DepartmentListParams,
} from "./schemas";

// Under universityKeys.departments(), so one invalidation also refreshes the offering dialog's picker list.
export const departmentKeys = {
  all: universityKeys.departments(),
  list: (params: DepartmentListParams) =>
    [...departmentKeys.all, "page", params] as const,
  links: (id: string) => [...departmentKeys.all, "links", id] as const,
  offerings: (id: string, universityId: string) =>
    [...departmentKeys.all, "offerings", id, universityId] as const,
};

/** After a create, rename, delete, link or unlink (the shared catalog refresh). */
export const invalidateDepartments = invalidateCatalog;

const retry = (count: number, error: Error) =>
  !(
    error instanceof CatalogNotFoundError ||
    error instanceof CatalogSessionError
  ) && count < 3;

// Reuse cached data across page switches; fetch only with no data, or after a write invalidates it.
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
    // The session ended: clear the cache and sign in again.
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

/** GET /api/universities/departments, one page; a page not cached yet shows the skeleton. */
export function useDepartmentPage(params: DepartmentListParams) {
  const queryClient = useQueryClient();
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    q: params.q,
  });
  return useQuery({
    ...cached,
    queryKey: departmentKeys.list(params),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/departments?${search}`,
        departmentPageSchema,
      ),
  });
}

const fetchLinks = (queryClient: QueryClient, id: string) =>
  getJson(
    queryClient,
    `/api/universities/departments/${encodeURIComponent(id)}`,
    departmentLinksSchema,
  );

/** GET /api/universities/departments/[id]: the department and where it is used; a 404 surfaces as CatalogNotFoundError. */
export function useDepartmentLinks(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: departmentKeys.links(id),
    queryFn: () => fetchLinks(queryClient, id),
  });
}

/** GET /api/universities/departments/[id]/offerings: a university's live offerings, each with whether this department is linked. */
export function useDepartmentOfferings(
  id: string,
  universityId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    enabled: universityId !== undefined,
    queryKey: departmentKeys.offerings(id, universityId ?? ""),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/universities/departments/${encodeURIComponent(id)}/offerings?universityId=${encodeURIComponent(universityId ?? "")}`,
        departmentOfferingsSchema,
      ),
  });
}
