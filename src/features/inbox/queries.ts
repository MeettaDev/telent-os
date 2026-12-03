import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  inboxThreadDetailSchema,
  inboxThreadsPageSchema,
  type InboxFilter,
  type InboxThreadsPage,
} from "./types";

type ThreadsParams = { filter: InboxFilter; q: string };

// The one key factory for Inbox data. Never build these keys inline. A Stream event (new, edited
// or deleted message) invalidates `inboxKeys.threads()`, which refetches every loaded page.
export const inboxKeys = {
  all: ["inbox"] as const,
  threads: () => [...inboxKeys.all, "threads"] as const,
  threadList: (params: ThreadsParams) => [...inboxKeys.threads(), params] as const,
  thread: (studentId: number) => [...inboxKeys.all, "thread", studentId] as const,
};

const noRefetch = {
  // Fetch only with no data, after an invalidation, or on a full reload (repo rule).
  staleTime: Infinity,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

async function getJson(url: string, queryClient: QueryClient): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 401) {
    // The session ended: drop everything cached for this user and sign in again.
    queryClient.clear();
    window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    throw new Error("Session ended");
  }
  if (!response.ok) throw new Error(`Inbox request failed: ${response.status}`);
  return response.json();
}

/**
 * The thread list from GET /api/inbox/threads, 30 per page; `fetchNextPage()` loads the next 30 on
 * scroll. Rows are de-duplicated by student across pages (a thread that moved up while older pages
 * loaded shows once, at its newest place). `waitingCount` comes from the first page.
 */
export function useInboxThreads({ filter, q }: ThreadsParams) {
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: inboxKeys.threadList({ filter, q }),
    ...noRefetch,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const params = new URLSearchParams({ filter });
      if (q) params.set("q", q);
      if (pageParam) params.set("cursor", pageParam);
      return inboxThreadsPageSchema.parse(await getJson(`/api/inbox/threads?${params}`, queryClient));
    },
    getNextPageParam: (last: InboxThreadsPage) => last.nextCursor,
    select: (data) => {
      const seen = new Set<number>();
      const threads = data.pages
        .flatMap((page) => page.threads)
        .filter((row) => !seen.has(row.studentId) && seen.add(row.studentId));
      return { threads, waitingCount: data.pages[0]?.waitingCount ?? 0 };
    },
  });
}

/**
 * Header and side panel of one thread (GET /api/inbox/threads/[studentId]); the server ensures
 * the student's channel first. Read when the thread opens; staff reopen to refresh.
 */
export function useInboxThread(studentId: number | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: inboxKeys.thread(studentId ?? 0),
    enabled: studentId !== null,
    ...noRefetch,
    queryFn: async () =>
      inboxThreadDetailSchema.parse(await getJson(`/api/inbox/threads/${studentId}`, queryClient)),
  });
}
