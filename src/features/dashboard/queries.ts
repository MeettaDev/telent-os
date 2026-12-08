import { useQuery, useQueryClient } from "@tanstack/react-query";
import { dashboardSchema, type Dashboard } from "./types";

// The one key factory for dashboard data. Never build these keys inline.
export const dashboardKeys = {
  all: ["dashboard"] as const,
};

/** A non-OK response; 4xx ones (ended session) are not retried. */
class ResponseError extends Error {
  constructor(readonly status: number) {
    super(`Dashboard request failed: ${status}`);
  }
}

type Options<T> = {
  /** Today's page passes 0 so opening it always refetches. */
  staleTime?: number;
  /** The sidebar selects `counts`. */
  select?: (data: Dashboard) => T;
};

/**
 * GET /api/dashboard: tiles, queue and sidebar counts in one read. Students change these numbers
 * from the mobile app, so this key alone refreshes itself (exception to staleTime: Infinity).
 */
export function useDashboard<T = Dashboard>(options: Options<T> = {}) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: dashboardKeys.all,
    staleTime: options.staleTime ?? 60_000,
    refetchInterval: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    retry: (failures, error) =>
      !(error instanceof ResponseError && error.status < 500) && failures < 3,
    select: options.select,
    queryFn: async (): Promise<Dashboard> => {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      if (response.status === 401) {
        // The session ended: clear the cache and sign in again, like the other staff queries.
        queryClient.clear();
        window.location.replace(
          `/login?next=${encodeURIComponent(window.location.pathname)}`,
        );
        throw new ResponseError(401);
      }
      if (!response.ok) throw new ResponseError(response.status);
      return dashboardSchema.parse(await response.json());
    },
  });
}
