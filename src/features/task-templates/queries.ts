import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  catalogOptionsSchema,
  historySchema,
  planPreviewSchema,
  publishCheckSchema,
  revisionSchema,
  templatePageSchema,
  templateSummarySchema,
  type SamplePlan,
} from "./schemas";

// The one key factory for task templates. Never build these keys inline.
export const taskTemplateKeys = {
  all: ["task-templates"] as const,
  summary: () => [...taskTemplateKeys.all, "summary"] as const,
  page: () => [...taskTemplateKeys.all, "page"] as const,
  // Under `all`: a publish or draft write invalidates the check, the list and every opened revision.
  publishCheck: () => [...taskTemplateKeys.all, "publish-check"] as const,
  history: () => [...taskTemplateKeys.all, "history"] as const,
  revision: (revision: number) =>
    [...taskTemplateKeys.all, "revision", revision] as const,
  // Not under `all`: a draft write never changes the catalog, so it must not refetch it.
  catalogOptions: () => ["task-template-catalog-options"] as const,
  // Under `all`: every draft write invalidates it, so an open preview follows the draft.
  preview: (plan: SamplePlan) =>
    [...taskTemplateKeys.all, "preview", plan] as const,
};

class NotFoundError extends Error {}
/** A 404 from a task-template endpoint (an id that is not in the catalog any more). */
export const isNotFound = (error: unknown) => error instanceof NotFoundError;
class SessionError extends Error {}

// A missing key or an ended session will not change on retry.
const retry = (count: number, error: Error) =>
  !(error instanceof NotFoundError || error instanceof SessionError) &&
  count < 3;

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
    // Same as the catalog: the session ended, so clear the cache and sign in again.
    queryClient.clear();
    window.location.replace(
      `/login?next=${encodeURIComponent(window.location.pathname)}`,
    );
    throw new SessionError("Session ended");
  }
  if (response.status === 404) throw new NotFoundError(url);
  if (!response.ok) throw new Error(`${url} failed: ${response.status}`);
  return schema.parse(await response.json());
}

// A 404 shows the not-found page; any other error goes to the error boundary (one path for all four views).
function useTemplateQuery<T extends z.ZodType>(
  queryKey: readonly unknown[],
  url: string,
  schema: T,
  enabled = true,
) {
  const queryClient = useQueryClient();
  const [mountedAt] = useState(Date.now);
  const query = useQuery({
    ...cached,
    enabled,
    queryKey,
    queryFn: () => getJson(queryClient, url, schema),
  });
  if (query.error instanceof NotFoundError) notFound();
  // An error from before this mount is the one the error page already showed; ignore it so
  // "Try again" shows the skeleton while the mount refetch runs, instead of re-throwing it.
  if (query.error && query.errorUpdatedAt >= mountedAt) throw query.error;
  return query;
}

/** GET /api/task-templates: the list's one row. */
export const useTemplateSummary = () =>
  useTemplateQuery(
    taskTemplateKeys.summary(),
    "/api/task-templates",
    templateSummarySchema,
  );

/** GET /api/task-templates/master/page: stages, items and sub-items, from the draft when one exists. */
export const useTemplatePage = () =>
  useTemplateQuery(
    taskTemplateKeys.page(),
    "/api/task-templates/master/page",
    templatePageSchema,
  );

/** GET /api/task-templates/history: every published revision, newest first. A failure shows in the History card, not the error page. */
export function useTemplateHistory() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: taskTemplateKeys.history(),
    queryFn: () =>
      getJson(queryClient, "/api/task-templates/history", historySchema),
  });
}

/** GET /api/task-templates/history/[revision]: runs only for a revision number; a 404 shows not-found. */
export const useRevisionPage = (revision: number | null) =>
  useTemplateQuery(
    taskTemplateKeys.revision(revision ?? 0),
    `/api/task-templates/history/${revision}`,
    revisionSchema,
    revision !== null,
  );

/** GET /api/task-templates/master/publish-check: refetched each time the Publish dialog opens; a failure shows in the dialog. */
export function usePublishCheck() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    staleTime: 0,
    refetchOnMount: "always",
    queryKey: taskTemplateKeys.publishCheck(),
    queryFn: () =>
      getJson(
        queryClient,
        "/api/task-templates/master/publish-check",
        publishCheckSchema,
      ),
  });
}

/** After any draft action: one invalidation covers the page and the list's summary. */
export const invalidateTemplates = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: taskTemplateKeys.all });

/** GET /api/task-templates/catalog-options: what the Applies-to picker suggests. A failure shows in the picker, not the error page. */
export function useCatalogOptions() {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: taskTemplateKeys.catalogOptions(),
    queryFn: () =>
      getJson(
        queryClient,
        "/api/task-templates/catalog-options",
        catalogOptionsSchema,
      ),
  });
}

/** GET /api/task-templates/master/preview: runs only while `plan` is set; a failure shows in the preview panel. */
export function usePlanPreview(plan: SamplePlan | null) {
  const queryClient = useQueryClient();
  return useQuery({
    ...cached,
    queryKey: taskTemplateKeys.preview(plan ?? {}),
    enabled: plan !== null,
    // Stale only once a draft write invalidated it; then reopening must refetch.
    refetchOnMount: true,
    placeholderData: keepPreviousData,
    queryFn: () => {
      const query = new URLSearchParams(
        Object.entries(plan ?? {}).filter(([, v]) => v),
      );
      return getJson(
        queryClient,
        `/api/task-templates/master/preview?${query}`,
        planPreviewSchema,
      );
    },
  });
}
