import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Actor } from "./types/student";
import { studentsListSchema } from "./types/list";

/** `q` is the trimmed search ("" = none); `turn` undefined = everyone. */
type StudentsListParams = { page: number; pageSize: number; q: string; turn?: Actor };

/** A non-OK response; 4xx ones (invalid params, ended session) are not retried. */
class ResponseError extends Error {
  constructor(readonly status: number) {
    super(`Students list failed: ${status}`);
  }
}

// The one key factory for student data. Never build these keys inline.
export const studentKeys = {
  all: ["students"] as const,
  list: (params: StudentsListParams) => [...studentKeys.all, "list", params] as const,
};

/**
 * One page of the students list from GET /api/students, cached per page, search and turn until
 * invalidated. An uncached page has no data while it loads, so the view shows the table skeleton.
 */
export function useStudentsList({ page, pageSize, q, turn }: StudentsListParams) {
  const queryClient = useQueryClient();
  const search = q.trim();
  return useQuery({
    queryKey: studentKeys.list({ page, pageSize, q: search, turn }),
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (failures, error) =>
      !(error instanceof ResponseError && error.status < 500) && failures < 3,
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (search) params.set("q", search);
      if (turn) params.set("turn", turn);
      const response = await fetch(`/api/students?${params}`, { cache: "no-store" });
      if (response.status === 401) {
        // Same as staff queries: the session ended, so clear the cache and sign in again.
        queryClient.clear();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        throw new ResponseError(401);
      }
      if (!response.ok) throw new ResponseError(response.status);
      return studentsListSchema.parse(await response.json());
    },
  });
}
