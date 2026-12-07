import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  topikSessionListSchema,
  topikStudentListSchema,
  topikStudentSearchSchema,
  type TopikSessionList,
  type TopikStudentList,
  type TopikStudentSearch,
} from "./schema";

// The one key factory for the TOPIK calendar. Never build these keys inline.
export const topikSessionKeys = {
  all: ["topik-sessions"] as const,
  list: (showRetired: boolean) => [...topikSessionKeys.all, "list", { showRetired }] as const,
  /** 09.4 Students table; under `all` so a calendar or student write refreshes it with Picked by. */
  students: (session: string | undefined, page: number) =>
    [...topikSessionKeys.all, "students", { session: session ?? null, page }] as const,
  studentSearch: (q: string) => [...topikSessionKeys.all, "student-search", { q }] as const,
};

/** After any calendar or student write: both session lists, the Students table and searches. */
export function invalidateTopikSessions(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: topikSessionKeys.all });
}

class TopikSessionError extends Error {}

/** A staff GET: on 401 the cache is cleared and the page goes to login (same as the other staff queries). */
async function fetchStaffJson(url: string, queryClient: QueryClient): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 401) {
    queryClient.clear();
    window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    throw new TopikSessionError("Session ended");
  }
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
  return response.json();
}

const retryUnlessEnded = (count: number, error: Error) => !(error instanceof TopikSessionError) && count < 3;

/** GET /api/topik-sessions/students: `session` a session id, "all", or undefined (newest with rows). */
export function useTopikStudents(session: string | undefined, page: number) {
  const queryClient = useQueryClient();
  return useQuery<TopikStudentList>({
    staleTime: Infinity,
    // Students change from the app too (NB5): refetch when staff come back to the tab.
    refetchOnWindowFocus: "always",
    refetchOnReconnect: false,
    retry: retryUnlessEnded,
    placeholderData: (previous) => previous,
    queryKey: topikSessionKeys.students(session, page),
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page) });
      if (session) params.set("session", session);
      return topikStudentListSchema.parse(await fetchStaffJson(`/api/topik-sessions/students?${params}`, queryClient));
    },
  });
}

/** GET /api/topik-sessions/students/search (enabled from 2 characters; the caller debounces `q`). */
export function useTopikStudentSearch(q: string) {
  const queryClient = useQueryClient();
  const trimmed = q.trim();
  return useQuery<TopikStudentSearch>({
    staleTime: 30_000,
    retry: retryUnlessEnded,
    enabled: trimmed.length >= 2,
    queryKey: topikSessionKeys.studentSearch(trimmed),
    queryFn: async () =>
      topikStudentSearchSchema.parse(
        await fetchStaffJson(`/api/topik-sessions/students/search?q=${encodeURIComponent(trimmed)}`, queryClient),
      ),
  });
}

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
