import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { topikSessionListSchema, type TopikSessionList } from "./schema";

// The one key factory for the TOPIK calendar. Never build these keys inline.
export const topikSessionKeys = {
  all: ["topik-sessions"] as const,
  list: (showRetired: boolean) => [...topikSessionKeys.all, "list", { showRetired }] as const,
};

/** After any calendar write: both lists (with and without retired). */
export function invalidateTopikSessions(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: topikSessionKeys.all });
}

class TopikSessionError extends Error {}

/** GET /api/topik-sessions[?retired=1]: `{ rows }`, sorted by the server (upcoming, then past). */
export function useTopikSessions(showRetired: boolean) {
  const queryClient = useQueryClient();
  return useQuery<TopikSessionList>({
    // Reuse the cached list across page switches; fetch only with no data, or after a write invalidates it.
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // An ended session will not change on retry.
    retry: (count, error) => !(error instanceof TopikSessionError) && count < 3,
    queryKey: topikSessionKeys.list(showRetired),
    queryFn: async () => {
      const url = `/api/topik-sessions${showRetired ? "?retired=1" : ""}`;
      const response = await fetch(url, { cache: "no-store" });
      if (response.status === 401) {
        // The session ended: clear the cache and sign in again (same as the other staff queries).
        queryClient.clear();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        throw new TopikSessionError("Session ended");
      }
      if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
      return topikSessionListSchema.parse(await response.json());
    },
  });
}
