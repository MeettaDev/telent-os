import { useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { markAllNotificationsRead, markNotificationsRead } from "./actions";
import { notificationsPageSchema, type NotificationsPage } from "./types";

// The one key factory for the staff bell. Never build these keys inline.
export const notificationKeys = {
  all: ["notifications"] as const,
  list: (show: NotificationsShow = "all") => [...notificationKeys.all, "list", show] as const,
};

export type NotificationsShow = "all" | "unread";

async function getPage(before: string | null, show: NotificationsShow, queryClient: QueryClient) {
  const params = new URLSearchParams();
  if (before) params.set("before", before);
  if (show === "unread") params.set("show", "unread");
  const query = params.toString();
  const response = await fetch(`/api/notifications${query ? `?${query}` : ""}`, {
    cache: "no-store",
  });
  if (response.status === 401) {
    // The session ended: drop everything cached for this user and sign in again.
    queryClient.clear();
    window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    throw new Error("Session ended");
  }
  if (!response.ok) throw new Error(`Notifications request failed: ${response.status}`);
  return notificationsPageSchema.parse(await response.json());
}

/**
 * The bell and the page: first page plus Load more (20 each). Refetches on load, on window focus and every 60 s, so it
 * overrides the area default of `staleTime: Infinity`. Rows come from the stored pages; `unreadCount` and
 * `messages` from the newest first page.
 */
export function useNotifications(show: NotificationsShow = "all") {
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: notificationKeys.list(show),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }: { pageParam: string | null }) => getPage(pageParam, show, queryClient),
    getNextPageParam: (last: NotificationsPage) => last.nextBefore,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    select: (data) => {
      // Counts and messages live on the first page only. No `maxPages`: it would drop that page once Load more passes the cap.
      const first = data.pages[0];
      const seen = new Set<string>();
      return {
        unreadCount: first?.unreadCount ?? null,
        messages: first?.messages ?? null,
        items: data.pages.flatMap((page) => page.items).filter((item) => !seen.has(item.id) && seen.add(item.id)),
      };
    },
  });
}

/** Mark one stored row read (a row click). Invalidates the bell on success. */
export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const result = await markNotificationsRead({ ids: [id] });
      if (!result.ok) throw new Error(result.code);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

/** Mark every stored row up to the newest shown; a newer row stays unread. */
export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (upToId: string) => {
      const result = await markAllNotificationsRead({ upToId });
      if (!result.ok) throw new Error(result.code);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}
