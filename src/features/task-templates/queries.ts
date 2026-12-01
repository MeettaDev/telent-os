import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  masterTemplateSchema,
  stepDetailSchema,
  taskDetailSchema,
  templateSummarySchema,
} from "./schemas";

// The one key factory for task templates. Never build these keys inline.
export const taskTemplateKeys = {
  all: ["task-templates"] as const,
  summary: () => [...taskTemplateKeys.all, "summary"] as const,
  master: () => [...taskTemplateKeys.all, "master"] as const,
  task: (key: string) => [...taskTemplateKeys.all, "task", key] as const,
  step: (taskKey: string, stepKey: string) =>
    [...taskTemplateKeys.all, "step", taskKey, stepKey] as const,
};

class NotFoundError extends Error {}
class SessionError extends Error {}

// A missing key or an ended session will not change on retry.
const retry = (count: number, error: Error) =>
  !(error instanceof NotFoundError || error instanceof SessionError) &&
  count < 3;

// Reuse the cached data across page switches; fetch only with no data, or after a write invalidates it.
const cached = {
  staleTime: Infinity,
  refetchOnMount: false,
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
) {
  const queryClient = useQueryClient();
  const [mountedAt] = useState(Date.now);
  const query = useQuery({
    ...cached,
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

/** GET /api/task-templates/master: the tasks table. */
export const useMasterTemplate = () =>
  useTemplateQuery(
    taskTemplateKeys.master(),
    "/api/task-templates/master",
    masterTemplateSchema,
  );

/** GET /api/task-templates/master/tasks/[taskKey]. */
export const useTemplateTask = (taskKey: string) =>
  useTemplateQuery(
    taskTemplateKeys.task(taskKey),
    `/api/task-templates/master/tasks/${encodeURIComponent(taskKey)}`,
    taskDetailSchema,
  );

/** GET /api/task-templates/master/tasks/[taskKey]/steps/[stepKey]. */
export const useTemplateStep = (taskKey: string, stepKey: string) =>
  useTemplateQuery(
    taskTemplateKeys.step(taskKey, stepKey),
    `/api/task-templates/master/tasks/${encodeURIComponent(taskKey)}/steps/${encodeURIComponent(stepKey)}`,
    stepDetailSchema,
  );
