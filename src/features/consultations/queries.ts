import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { z } from "zod";
import {
  consultationDaySchema,
  consultationMonthSchema,
  consultationTodaySchema,
} from "./types";

type MonthParams = { month: string; cancelled: boolean };
type DayParams = { date: string; cancelled: boolean };

// The one key factory for consultation data. Never build these keys inline.
export const consultationKeys = {
  all: ["consultations"] as const,
  month: (params: MonthParams) =>
    [...consultationKeys.all, "month", params] as const,
  today: () => [...consultationKeys.all, "today"] as const,
  day: (params: DayParams) => [...consultationKeys.all, "day", params] as const,
};

// Reuse the cached data across page switches; fetch only with no data, or after a write invalidates it.
const cached = {
  staleTime: Infinity,
  refetchOnMount: true, // only an invalidated query is stale, so this refetches after a write and nothing else
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

async function getJson<T extends z.ZodType>(
  queryClient: QueryClient,
  url: string,
  schema: T,
): Promise<z.infer<T>> {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 401) {
    // Same as staff queries: the session ended, so clear the cache and sign in again.
    queryClient.clear();
    window.location.replace(
      `/login?next=${encodeURIComponent(window.location.pathname)}`,
    );
    throw new Error("Session ended");
  }
  if (!response.ok)
    throw new Error(`Consultations request failed: ${response.status}`);
  return schema.parse(await response.json());
}

/** Refresh button: refetch every consultation month and day (active ones now, others on next view). */
export function refreshConsultations(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: consultationKeys.all });
}

const flag = (cancelled: boolean) => (cancelled ? "1" : "0");

/** Booking counts and block state per day of a month (YYYY-MM). */
export function useConsultationMonth({ month, cancelled }: MonthParams) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: consultationKeys.month({ month, cancelled }),
    ...cached,
    queryFn: () =>
      getJson(
        queryClient,
        `/api/consultations/month?month=${month}&cancelled=${flag(cancelled)}`,
        consultationMonthSchema,
      ),
  });
}

/** The 12 hourly slots of a Yangon day; disabled while no day is selected. */
export function useConsultationDay({
  date,
  cancelled,
}: {
  date: string | null;
  cancelled: boolean;
}) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: consultationKeys.day({ date: date ?? "", cancelled }),
    ...cached,
    // Bookings come from the mobile app, not admin writes, so opening a day always refetches it.
    refetchOnMount: "always",
    enabled: date !== null,
    queryFn: () =>
      getJson(
        queryClient,
        `/api/consultations/day?date=${date}&cancelled=${flag(cancelled)}`,
        consultationDaySchema,
      ),
  });
}

/** Count of today's (Yangon) open bookings, for the My Work tile. */
export function useConsultationsToday() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: consultationKeys.today(),
    ...cached,
    // Bookings come from the mobile app (and the Yangon day rolls over), so this count refreshes on its own.
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    queryFn: () =>
      getJson(queryClient, "/api/consultations/today", consultationTodaySchema),
  });
}
