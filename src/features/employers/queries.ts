import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import {
  departmentOptionsSchema,
  employerDetailSchema,
  employersListSchema,
  type EmployerListQuery,
} from "./schemas";

// The one key factory for employer data. Never build these keys inline.
export const employerKeys = {
  all: ["employers"] as const,
  /** Every page of the list. */
  lists: () => [...employerKeys.all, "list"] as const,
  list: (params: EmployerListQuery) =>
    [...employerKeys.lists(), params] as const,
  detail: (id: string) => [...employerKeys.all, "detail", id] as const,
  departments: () => [...employerKeys.all, "departments"] as const,
};

/** After any employer write: every list page (chips, rows) and that employer's page (awaitable). */
export function invalidateEmployer(queryClient: QueryClient, id: string) {
  void queryClient.invalidateQueries({ queryKey: employerKeys.lists() });
  return queryClient.invalidateQueries({ queryKey: employerKeys.detail(id) });
}

export class EmployerNotFoundError extends Error {}
export class EmployerSessionError extends Error {}

// A missing id or an ended session will not change on retry.
const retry = (count: number, error: Error) =>
  !(
    error instanceof EmployerNotFoundError ||
    error instanceof EmployerSessionError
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
    // The session ended: clear the cache and sign in again.
    queryClient.clear();
    window.location.replace(
      `/login?next=${encodeURIComponent(window.location.pathname)}`,
    );
    throw new EmployerSessionError("Session ended");
  }
  if (response.status === 404) throw new EmployerNotFoundError(url);
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
  return schema.parse(await response.json());
}

/** GET /api/employers, one page; a page not cached yet shows the skeleton. */
export function useEmployers(params: EmployerListQuery) {
  const queryClient = useQueryClient();
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    q: params.q,
    route: params.route,
  });
  if (params.retired) search.set("retired", "1");
  return useQuery({
    ...cached,
    queryKey: employerKeys.list(params),
    queryFn: () =>
      getJson(queryClient, `/api/employers?${search}`, employersListSchema),
  });
}

/** GET /api/employers/[id]; a 404 surfaces as EmployerNotFoundError. */
export function useEmployer(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: employerKeys.detail(id),
    queryFn: () =>
      getJson(
        queryClient,
        `/api/employers/${encodeURIComponent(id)}`,
        employerDetailSchema,
      ),
  });
}

/** GET /api/employers/departments: offerings of live programs, for the picker. */
export function useDepartmentOptions() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: employerKeys.departments(),
    queryFn: () =>
      getJson(
        queryClient,
        "/api/employers/departments",
        departmentOptionsSchema,
      ),
  });
}
