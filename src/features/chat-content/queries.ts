import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  contentPageSchema,
  guideItemSchema,
  templateItemSchema,
  type ContentListParams,
  type ContentTab,
} from "./types";

// The one key factory for guides and reply templates. Never build these keys inline.
export const chatContentKeys = {
  all: ["chat-content"] as const,
  guides: () => [...chatContentKeys.all, "guides"] as const,
  guideList: (params: ContentListParams) => [...chatContentKeys.guides(), params] as const,
  templates: () => [...chatContentKeys.all, "templates"] as const,
  templateList: (params: ContentListParams) => [...chatContentKeys.templates(), params] as const,
};

const routes = { guides: "/api/guides", templates: "/api/reply-templates" } as const;

async function getPage<T extends z.ZodType>(
  tab: ContentTab,
  params: ContentListParams,
  row: T,
  queryClient: QueryClient,
) {
  const search = new URLSearchParams({ page: String(params.page), filter: params.filter });
  if (params.q) search.set("q", params.q);
  const response = await fetch(`${routes[tab]}?${search}`, { cache: "no-store" });
  if (response.status === 401) {
    queryClient.clear();
    window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    throw new Error("Session ended");
  }
  if (!response.ok) throw new Error(`Chat content request failed: ${response.status}`);
  return contentPageSchema(row).parse(await response.json());
}

// refetchOnMount true: only an invalidated query is stale, so this refetches after a write and nothing else.
const noRefetch = { staleTime: Infinity, refetchOnMount: true, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

/** One page of guides (GET /api/guides?page&pageSize&q&filter=active|archived). */
export function useGuides(params: ContentListParams, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: chatContentKeys.guideList(params),
    enabled,
    ...noRefetch,
    queryFn: () => getPage("guides", params, guideItemSchema, queryClient),
  });
}

/** One page of reply templates (GET /api/reply-templates, same params). */
export function useTemplates(params: ContentListParams, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: chatContentKeys.templateList(params),
    enabled,
    ...noRefetch,
    queryFn: () => getPage("templates", params, templateItemSchema, queryClient),
  });
}

/** Drawer pickers read the active list fresh on every open (a guide may be archived meanwhile). */
// shortcut: the picker loads the first 30 active guides and filters them in the browser; page it when staff have more.
export function useActiveGuides(enabled: boolean) {
  const queryClient = useQueryClient();
  const params: ContentListParams = { page: 1, q: "", filter: "active" };
  return useQuery({
    queryKey: chatContentKeys.guideList(params),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: () => getPage("guides", params, guideItemSchema, queryClient),
  });
}

export function useActiveTemplates(enabled: boolean) {
  const queryClient = useQueryClient();
  const params: ContentListParams = { page: 1, q: "", filter: "active" };
  return useQuery({
    queryKey: chatContentKeys.templateList(params),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: () => getPage("templates", params, templateItemSchema, queryClient),
  });
}
