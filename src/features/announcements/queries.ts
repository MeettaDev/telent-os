import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import {
  announcementsListSchema,
  type AnnouncementsList,
  recipientsSchema,
} from "./schemas";

// The one key factory for announcement data. Never build these keys inline.
export const announcementKeys = {
  all: ["announcements"] as const,
  /** Every page of the list. */
  lists: () => [...announcementKeys.all, "list"] as const,
  list: (page: number) => [...announcementKeys.lists(), page] as const,
  recipients: () => [...announcementKeys.all, "recipients"] as const,
};

/** After a send (or an unconfirmed one): every list page is stale. */
export function invalidateAnnouncements(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: announcementKeys.lists() });
}

export class AnnouncementSessionError extends Error {}

/** The session ended: clear the cache and sign in again (the action's UNAUTHORIZED does the same). */
export function redirectToLogin(queryClient: QueryClient) {
  queryClient.clear();
  window.location.replace(
    `/login?next=${encodeURIComponent(window.location.pathname)}`,
  );
}

/** For a query function: redirect, then stop the query (no retry). */
export function endSession(queryClient: QueryClient): never {
  redirectToLogin(queryClient);
  throw new AnnouncementSessionError("Session ended");
}

async function getJson<T extends z.ZodType>(
  queryClient: QueryClient,
  url: string,
  schema: T,
): Promise<z.infer<T>> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 401) endSession(queryClient);
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
  return schema.parse(await response.json());
}

// Cached across page switches; refreshed on load and when the window gets focus again.
const cached = {
  staleTime: Infinity,
  refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
  refetchOnWindowFocus: "always",
  refetchOnReconnect: false,
  retry: (count: number, error: Error) =>
    !(error instanceof AnnouncementSessionError) && count < 3,
} as const;

/** GET /api/announcements?page=: one page, newest first. */
export function useAnnouncements(page: number) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: announcementKeys.list(page),
    // A row still "Sending…" turns into its counts without a reload.
    refetchInterval: (query: { state: { data?: AnnouncementsList } }) =>
      query.state.data?.items.some((item) => item.status === "sending")
        ? 15_000
        : false,
    queryFn: () =>
      getJson(queryClient, `/api/announcements?page=${page}`, announcementsListSchema),
  });
}

/**
 * GET /api/announcements/recipients: active students now, read each time the confirm view opens
 * (never cached: the view mounts the hook, so Back and Continue read it again).
 */
export function useRecipientsCount() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: announcementKeys.recipients(),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: () =>
      getJson(queryClient, "/api/announcements/recipients", recipientsSchema),
  });
}
