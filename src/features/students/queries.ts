import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { remindTask, taskReminderInfo } from "@/app/(workspace)/students/actions";
import type { reviewDocuments, ReviewDocumentId, StaffItemDocumentId } from "./review-documents";
import type { Actor } from "./types/student";
import { staffOptionsSchema } from "./types/create";
import { studentDetailSchema } from "./types/detail";
import {
  studentsBoardSchema,
  studentsListSchema,
  type RouteGroup,
} from "./types/list";
import { clearPlanDrafts } from "./lib/plan-form";
import { planPageSchema } from "./types/plan";
import { longTermGoalsSchema } from "./types/long-term-goals";
import {
  documentReviewSchema,
  paperDocumentReviewSchema,
} from "./types/review";
import { studentChecklistPageSchema, type ChecklistView } from "./types/checklist";

/** The review pages that read one attempt (Passport, Photo, Application form). */
export type AttemptDocumentId = {
  [K in ReviewDocumentId]: (typeof reviewDocuments)[K]["scope"] extends "attempt"
    ? K
    : never;
}[ReviewDocumentId];

/** The paper-scope review pages (Legalized papers, Bank papers, Visa papers). */
export type PaperDocumentId = Exclude<ReviewDocumentId, AttemptDocumentId>;

/** `q` is the trimmed search ("" = none); `turn` undefined = everyone; `attention` = the No next action list. */
type StudentsListParams = {
  page: number;
  pageSize: number;
  q: string;
  turn?: Actor;
  attention?: boolean;
  changes?: boolean;
  plans?: boolean;
  review?: boolean;
  deactivated?: boolean;
  owner?: "me" | "none";
  // 23.1 route chip, Plans to confirm and Deadline this week.
  route?: RouteGroup;
  confirm?: boolean;
  deadline?: boolean;
};
/** 23.1 Board: the list's params without paging (the Board loads every match at once). */
type StudentsBoardParams = Omit<StudentsListParams, "page" | "pageSize">;

// The list and board share one filter shape; false and omitted flags share one cache entry.
const filterKey = ({
  attention,
  changes,
  plans,
  review,
  deactivated,
  confirm,
  deadline,
  ...params
}: StudentsBoardParams) => ({
  ...params,
  attention: attention || undefined,
  changes: changes || undefined,
  plans: plans || undefined,
  review: review || undefined,
  deactivated: deactivated || undefined,
  confirm: confirm || undefined,
  deadline: deadline || undefined,
});

/** The list and board query string, without paging. */
function filterParams({
  q,
  turn,
  attention,
  changes,
  plans,
  review,
  deactivated,
  owner,
  route,
  confirm,
  deadline,
}: StudentsBoardParams) {
  const params = new URLSearchParams();
  const search = q.trim();
  if (search) params.set("q", search);
  if (turn) params.set("turn", turn);
  if (attention) params.set("attention", "1");
  if (changes) params.set("changes", "1");
  if (plans) params.set("plans", "1");
  if (review) params.set("review", "waiting");
  if (deactivated) params.set("deactivated", "1");
  if (owner) params.set("owner", owner);
  if (route) params.set("route", route);
  if (confirm) params.set("confirm", "1");
  if (deadline) params.set("deadline", "week");
  return params;
}

/** A non-OK response; 4xx ones (invalid params, ended session) are not retried. */
class ResponseError extends Error {
  constructor(readonly status: number) {
    super(`Students request failed: ${status}`);
  }
}

// The one key factory for student data. Never build these keys inline.
export const studentKeys = {
  all: ["students"] as const,
  // `attention: false` and omitted share one cache entry.
  list: ({ page, pageSize, ...filter }: StudentsListParams) =>
    [...studentKeys.all, "list", { page, pageSize, ...filterKey(filter) }] as const,
  // 23.1 Board: no page or page size in the key.
  board: (params: StudentsBoardParams) =>
    [...studentKeys.all, "board", filterKey(params)] as const,
  staffOptions: (q: string) => [...studentKeys.all, "staffOptions", q] as const,
  detail: (id: number) => [...studentKeys.all, "detail", id] as const,
  plan: (id: number) => [...studentKeys.all, "plan", id] as const,
  review: (id: number, document: ReviewDocumentId | StaffItemDocumentId, stage?: string) =>
    [...studentKeys.all, "review", id, document, stage ?? ""] as const,
  checklist: (id: number, view: ChecklistView) =>
    [...studentKeys.all, "checklist", id, view] as const,
  // 09.0: the area cards' reads (09.3, 10.2, 11.2); each area owns its route and hook.
  longTermGoals: (id: number) =>
    [...studentKeys.all, "longTermGoals", id] as const,
  application: (id: number) => [...studentKeys.all, "application", id] as const,
  visa: (id: number) => [...studentKeys.all, "visa", id] as const,
  // 12.1 Arrival card (GET /api/students/[id]/arrival).
  arrival: (id: number) => [...studentKeys.all, "arrival", id] as const,
};

/** 401: the session ended, so clear the cache and sign in again (same as staff queries). */
function signInAgain(queryClient: ReturnType<typeof useQueryClient>): never {
  queryClient.clear();
  clearPlanDrafts();
  window.location.replace(
    `/login?next=${encodeURIComponent(window.location.pathname)}`,
  );
  throw new ResponseError(401);
}

/** True when a student query failed with 404 (bad id, unknown id, or not a student). */
export const isNotFoundError = (error: unknown) =>
  error instanceof ResponseError && error.status === 404;

const noRetry4xx = (failures: number, error: Error) =>
  !(error instanceof ResponseError && error.status < 500) && failures < 3;

/** Cached until a write invalidates `studentKeys.all`; no refetch on focus or reconnect. */
const cachedRead = {
  staleTime: Infinity,
  refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: noRetry4xx,
} as const;

/**
 * One page of the students list from GET /api/students, cached per page, search and filters until
 * invalidated. An uncached page has no data while it loads, so the view shows the table skeleton.
 */
export function useStudentsList({ page, pageSize, ...filter }: StudentsListParams) {
  const queryClient = useQueryClient();
  const trimmed = { ...filter, q: filter.q.trim() };
  return useQuery({
    queryKey: studentKeys.list({ page, pageSize, ...trimmed }),
    ...cachedRead,
    queryFn: async () => {
      const params = filterParams(trimmed);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const response = await fetch(`/api/students?${params}`, {
        cache: "no-store",
      });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return studentsListSchema.parse(await response.json());
    },
  });
}

/**
 * 23.1 Board from GET /api/students/board: every matching active-journey student (newest 500),
 * with the chip, tile and column counts. Same filters and cache rules as the list, no paging.
 */
export function useStudentsBoard(filter: StudentsBoardParams) {
  const queryClient = useQueryClient();
  const trimmed = { ...filter, q: filter.q.trim() };
  return useQuery({
    queryKey: studentKeys.board(trimmed),
    ...cachedRead,
    queryFn: async () => {
      const response = await fetch(`/api/students/board?${filterParams(trimmed)}`, {
        cache: "no-store",
      });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return studentsBoardSchema.parse(await response.json());
    },
  });
}

/**
 * One student from GET /api/students/[id], cached until a write invalidates `studentKeys.all`.
 * `id` null (a non-numeric URL) never fetches. A 404 is not retried; check it with isNotFoundError.
 */
export function useStudent(id: number | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.detail(id ?? 0),
    enabled: id !== null,
    staleTime: Infinity,
    refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: noRetry4xx,
    queryFn: async () => {
      const response = await fetch(`/api/students/${id}`, {
        cache: "no-store",
      });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return studentDetailSchema.parse(await response.json());
    },
  });
}

/**
 * Owner picker suggestions from GET /api/staff-options: up to 10 staff whose name matches `q`
 * (blank = the first 10 by name). The caller debounces typing; each search is cached.
 */
export function useStaffOptions(q: string) {
  const queryClient = useQueryClient();
  const search = q.trim();
  return useQuery({
    queryKey: studentKeys.staffOptions(search),
    staleTime: Infinity,
    refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: noRetry4xx,
    queryFn: async () => {
      const params = new URLSearchParams(search ? { q: search } : {});
      const response = await fetch(`/api/staff-options?${params}`, {
        cache: "no-store",
      });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return staffOptionsSchema.parse(await response.json());
    },
  });
}

/**
 * The plan form's data from GET /api/students/[id]/plan, cached until a write invalidates
 * `studentKeys.all` (or a stale send refetches it). `id` null never fetches.
 */
export function useStudentPlan(id: number | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.plan(id ?? 0),
    enabled: id !== null,
    staleTime: Infinity,
    refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: noRetry4xx,
    queryFn: async () => {
      const response = await fetch(`/api/students/${id}/plan`, {
        cache: "no-store",
      });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return planPageSchema.parse(await response.json());
    },
  });
}

/**
 * The Long-term goals card from GET /api/students/[id]/long-term-goals (09.3). Refetched every 4 minutes
 * (signed slip links last 5) or when a write invalidates `studentKeys.all`. `id` null never fetches.
 */
export function useLongTermGoals(id: number | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.longTermGoals(id ?? 0),
    enabled: id !== null,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000, // slip links expire after 5 minutes: refresh them before they do
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: noRetry4xx,
    queryFn: async () => {
      const response = await fetch(`/api/students/${id}/long-term-goals`, {
        cache: "no-store",
      });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return longTermGoalsSchema.parse(await response.json());
    },
  });
}

/**
 * A student's checklist from GET /api/students/[id]/checklist?view=. The student confirms in the
 * app, so unlike the other student queries it refetches on page open and window focus. `id` null never fetches.
 */
export function useStudentChecklist(id: number | null, view: ChecklistView) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.checklist(id ?? 0, view),
    enabled: id !== null,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    retry: noRetry4xx,
    queryFn: async () => {
      const response = await fetch(
        `/api/students/${id}/checklist?view=${view}`,
        { cache: "no-store" },
      );
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return studentChecklistPageSchema.parse(await response.json());
    },
  });
}

/** Options shared by the review pages: the student sends from the app, so they refetch on open and focus. */
function reviewQueryOptions(queryClient: ReturnType<typeof useQueryClient>) {
  return {
    staleTime: 0,
    // The signed file links last 5 minutes: renew them every 4 while the page is visible.
    refetchInterval: 4 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnMount: "always" as const,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    retry: noRetry4xx,
    fetchJson: async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      if (response.status === 401) signInAgain(queryClient);
      if (!response.ok) throw new ResponseError(response.status);
      return (await response.json()) as unknown;
    },
  };
}

/**
 * A student's Passport, Photo or Application form review from GET /api/students/[id]/review/[document]: the
 * latest attempt, its signed file links (5 minutes), the checks and every decision. `id` null never fetches.
 */
export function useDocumentReview(
  id: number | null,
  /** 35.4: or a staff-added upload's "item-<stepKey>". */
  document: AttemptDocumentId | StaffItemDocumentId,
) {
  const { fetchJson, ...options } = reviewQueryOptions(useQueryClient());
  return useQuery({
    ...options,
    queryKey: studentKeys.review(id ?? 0, document),
    enabled: id !== null,
    queryFn: async () =>
      documentReviewSchema.parse(
        await fetchJson(`/api/students/${id}/review/${document}`),
      ),
  });
}

/**
 * A paper-scope review (Legalized papers, Bank papers, Visa papers): all stages (one for bank and
 * visa), and the chosen stage's papers and attempts (`stage` null = the default).
 */
export function useLegalizedReview(
  id: number | null,
  document: PaperDocumentId,
  stage: string | null,
  /** The stage to request; the page pins it after the first load while the cache key stays `stage`. */
  fetchStage: string | null = stage,
) {
  const { fetchJson, ...options } = reviewQueryOptions(useQueryClient());
  return useQuery({
    ...options,
    queryKey: studentKeys.review(id ?? 0, document, stage ?? ""),
    enabled: id !== null,
    queryFn: async () =>
      paperDocumentReviewSchema.parse(
        await fetchJson(
          `/api/students/${id}/review/${document}` +
            (fetchStage ? `?stage=${encodeURIComponent(fetchStage)}` : ""),
        ),
      ),
  });
}

/** 27.2 Remind: the dialog's reads and send. Server Actions, so no fetch and no `signInAgain`. */
const remindInfoKey = (id: number, taskId: string, stepKey: string | null) =>
  [...studentKeys.all, "remindInfo", id, taskId, stepKey] as const;

/** Last reminder (38.1: of that step when stepKey is given) and Task updates state, read each time the dialog opens. */
export function useTaskReminderInfo(id: number, taskId: string, stepKey?: string) {
  return useQuery({
    queryKey: remindInfoKey(id, taskId, stepKey ?? null),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: () => taskReminderInfo({ studentId: id, taskId, stepKey }),
  });
}

/** The send (38.1: stepId reminds one step); a stale task (NOT_TODO, NOT_FOUND, STUDENT_DEACTIVATED) reloads the checklist and the visa and arrival cards. */
export function useRemindTask(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { taskId: string; stepId?: string; requestKey: string }) =>
      remindTask({ studentId: id, ...input }),
    onSuccess: (result) => {
      if (
        !result.ok &&
        ["NOT_TODO", "NOT_FOUND", "STUDENT_DEACTIVATED"].includes(result.error)
      )
        for (const queryKey of [
          studentKeys.checklist(id, "active"),
          studentKeys.detail(id),
          studentKeys.visa(id),
          studentKeys.arrival(id),
          studentKeys.application(id),
        ])
          void queryClient.invalidateQueries({ queryKey, refetchType: "all" });
    },
  });
}
