import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { consultationKeys } from "@/features/consultations/queries";
import { bookingModeSchema, bookingStatusSchema } from "@/features/consultations/types";
import { textSchema } from "@/features/task-templates/schemas";
import { askForFile, bookCallForStudent, undoFileRequest } from "./actions";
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
  booking: (bookingId: string) => [...inboxKeys.all, "booking", bookingId] as const,
  requestableFiles: (studentId: number) => [...inboxKeys.all, "requestable-files", studentId] as const,
  bookingSlots: (studentId: number, mode: BookingMode) => [...inboxKeys.all, "booking-slots", studentId, mode] as const,
};

/** GET /api/inbox/students/[studentId]/requestable-files (13.4): every paper of the student's journey. */
export const requestableFileSchema = z.object({
  taskId: z.string(),
  taskStepId: z.string(),
  /** null for papers without their own id (TOPIK, application, arrival steps). */
  paperId: z.string().nullable(),
  paperCode: z.string(),
  title: textSchema,
  taskTitle: textSchema,
  stepTitle: textSchema,
  stage: z.string(),
  paperIndex: z.number().int(),
  paperCount: z.number().int(),
  state: z.enum(["needs_fix", "to_send", "checking", "approved", "locked"]),
  /** Why the paper can't be picked; null = selectable. */
  reason: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("locked"), opensAfter: textSchema.nullable() }),
      z.object({ kind: z.literal("opens_on"), date: z.string() }),
      z.object({ kind: z.literal("checking") }),
      z.object({ kind: z.literal("approved") }),
      z.object({ kind: z.literal("not_in_stage") }),
    ])
    .nullable(),
  /** Selectable and in the current stage: the drawer's top list. */
  current: z.boolean(),
  /** The step's due date now (one date per step). */
  stepDueAt: z.iso.datetime({ offset: true }).nullable(),
  sentAt: z.iso.datetime({ offset: true }).nullable(),
});
export const requestableFilesSchema = z.object({
  files: z.array(requestableFileSchema),
  /** No active checklist: the student's plan isn't confirmed. */
  noChecklist: z.boolean(),
  /** The student's account is deactivated: nothing can be asked. */
  studentDeactivated: z.boolean(),
  /** Yangon date of the server's now: chips and the date picker count from it. */
  today: z.string(),
});
export type RequestableFile = z.infer<typeof requestableFileSchema>;

type BookingMode = z.infer<typeof bookingModeSchema>;

/** GET .../booking-slots?mode=online|office (13.4): the open times the student would see. */
export const bookingSlotsSchema = z.object({
  hasJourney: z.boolean(),
  /** The student's one open booking; a new one is refused while it exists. */
  openBooking: z
    .object({
      id: z.string(),
      startsAt: z.iso.datetime({ offset: true }),
      mode: bookingModeSchema,
      status: z.string(),
      purpose: z.enum(["consultation", "interview_practice"]),
    })
    .nullable(),
  /** Yangon date of the server's now. */
  today: z.string(),
  /** The student's account is deactivated: no booking. */
  studentDeactivated: z.boolean().optional(),
  /** The student's consultation is already done: no new booking. */
  consultationCompleted: z.boolean(),
  days: z.array(z.object({ date: z.string(), times: z.array(z.object({ time: z.string(), open: z.boolean() })) })),
});
export type BookingSlots = z.infer<typeof bookingSlotsSchema>;

/** GET /api/inbox/bookings/[bookingId] (13.3): the booking card's current state. `startsAt` is ISO. */
export const inboxBookingSchema = z.object({
  id: z.string(),
  status: bookingStatusSchema,
  startsAt: z.iso.datetime(),
  mode: bookingModeSchema,
  /** https only; null for office bookings or before a link is set. */
  meetingLink: z.string().nullable(),
});
export type InboxBooking = z.infer<typeof inboxBookingSchema>;

const noRefetch = {
  // Fetch only with no data, after an invalidation, or on a full reload (repo rule).
  staleTime: Infinity,
  refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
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

/**
 * A booking card's current state (GET /api/inbox/bookings/[bookingId]). Read when the card first
 * shows; a later event line for the same booking should invalidate `inboxKeys.booking(id)`.
 */
export function useInboxBooking(bookingId: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: inboxKeys.booking(bookingId),
    ...noRefetch,
    // A booking that is gone (404) should not retry four times.
    retry: 1,
    queryFn: async () =>
      inboxBookingSchema.parse(await getJson(`/api/inbox/bookings/${encodeURIComponent(bookingId)}`, queryClient)),
  });
}

// Drawer data is volatile (a paper or slot can change between opens): read fresh on every open,
// and drop it when the drawer closes.
const drawerQuery = { staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 1 } as const;

/** The student's papers for the Ask for a file drawer; `enabled` is the drawer being open. */
export function useRequestableFiles(studentId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: inboxKeys.requestableFiles(studentId),
    enabled,
    ...drawerQuery,
    queryFn: async () =>
      requestableFilesSchema.parse(await getJson(`/api/inbox/students/${studentId}/requestable-files`, queryClient)),
  });
}

/** Open slots for one mode, for the Book a call drawer. */
export function useBookingSlots(studentId: number, mode: BookingMode, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: inboxKeys.bookingSlots(studentId, mode),
    enabled,
    ...drawerQuery,
    queryFn: async () =>
      bookingSlotsSchema.parse(await getJson(`/api/inbox/students/${studentId}/booking-slots?mode=${mode}`, queryClient)),
  });
}

/** Ask for a file. A refused paper (NOT_REQUESTABLE) reloads the list; every result refreshes threads and the student's papers. */
export function useAskForFile(studentId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof askForFile>[0]) => askForFile(input),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxKeys.threads() });
      void queryClient.invalidateQueries({ queryKey: inboxKeys.requestableFiles(studentId) });
    },
  });
}

export function useUndoFileRequest(studentId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof undoFileRequest>[0]) => undoFileRequest(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inboxKeys.threads() });
      void queryClient.invalidateQueries({ queryKey: inboxKeys.requestableFiles(studentId) });
    },
  });
}

/** Book a call for the student; invalidates the Inbox and the Consultations lists. */
export function useBookCall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof bookCallForStudent>[0]) => bookCallForStudent(input),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxKeys.all });
      void queryClient.invalidateQueries({ queryKey: consultationKeys.all });
    },
  });
}
