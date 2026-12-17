import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { contentHref } from "./list-params";
import type { ContentListQuery } from "./schemas";
import type { ContentDetail, ContentList, ContentOptions } from "./types";

// The one key factory for content data. Never build these keys inline.
export const contentKeys = {
  all: ["content"] as const,
  /** Every page of the list (chips, counts, rows). */
  lists: () => [...contentKeys.all, "list"] as const,
  list: (params: ContentListQuery) => [...contentKeys.lists(), params] as const,
  detail: (id: string) => [...contentKeys.all, "detail", id] as const,
  /** Route and university pickers; `item` is the item id, "new" for a create. */
  options: (item: string) => [...contentKeys.all, "options", item] as const,
};

/** After any content write: every list page, and that item's page (awaitable) and its picker options. */
export function invalidateContent(queryClient: QueryClient, id?: string) {
  void queryClient.invalidateQueries({ queryKey: contentKeys.lists() });
  if (!id) return Promise.resolve();
  void queryClient.invalidateQueries({ queryKey: contentKeys.options(id) });
  return queryClient.invalidateQueries({ queryKey: contentKeys.detail(id) });
}

export class ContentNotFoundError extends Error {}
class ContentSessionError extends Error {}

/** The session ended: forget what was cached and sign in again, coming back to this page. */
export function signInAgain(queryClient?: QueryClient) {
  queryClient?.clear();
  window.location.replace(
    `/login?next=${encodeURIComponent(window.location.pathname)}`,
  );
}

// A missing item or an ended session will not change on retry.
const retry = (count: number, error: Error) =>
  !(
    error instanceof ContentNotFoundError ||
    error instanceof ContentSessionError
  ) && count < 3;

// The list refreshes on load and on every window focus ("always": staleTime Infinity would otherwise never refetch).
// refetchOnMount true: a write invalidates the list while the editor is open (inactive, so not refetched then); coming
// back must refetch it. Only an invalidated query is stale, so nothing else refetches on mount.
const live = {
  staleTime: Infinity,
  refetchOnMount: true,
  refetchOnWindowFocus: "always",
  refetchOnReconnect: false,
  retry,
} as const;

// The item is not kept once its page closes (gcTime 0), so every open loads fresh; no focus refetch while open.
const fresh = { ...live, gcTime: 0, refetchOnWindowFocus: false } as const;

// Options do not refetch on focus.
const quiet = { ...live, refetchOnWindowFocus: false } as const;

async function getJson<T>(queryClient: QueryClient, url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 401) {
    signInAgain(queryClient);
    throw new ContentSessionError("Session ended");
  }
  if (response.status === 404) throw new ContentNotFoundError(url);
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
  return (await response.json()) as T;
}

/** GET /api/content, one page; a page not cached yet shows the skeleton. */
export function useContentList(params: ContentListQuery) {
  const queryClient = useQueryClient();
  return useQuery({
    ...live,
    queryKey: contentKeys.list(params),
    queryFn: () => getJson<ContentList>(queryClient, contentHref("/api/content", params)),
  });
}

/** GET /api/content/[id]; a 404 surfaces as ContentNotFoundError. */
export function useContentItem(id: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    ...fresh,
    enabled: !!id,
    queryKey: contentKeys.detail(id ?? ""),
    queryFn: () =>
      getJson<ContentDetail>(
        queryClient,
        `/api/content/${encodeURIComponent(id ?? "")}`,
      ),
  });
}

/** GET /api/content/options?item=<id>: active routes plus the item's linked ones, and the universities. */
export function useContentOptions(item: string) {
  const queryClient = useQueryClient();
  const url =
    item === "new"
      ? "/api/content/options"
      : `/api/content/options?item=${encodeURIComponent(item)}`;
  return useQuery({
    ...quiet,
    queryKey: contentKeys.options(item),
    queryFn: () => getJson<ContentOptions>(queryClient, url),
  });
}
