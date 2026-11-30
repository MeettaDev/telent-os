import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { staffMemberSchema } from "@/lib/staff-schemas";

type StaffListParams = { page: number; pageSize: number };

// The one key factory for staff data. Never build these keys inline.
export const staffKeys = {
  all: ["staff"] as const,
  list: (params: StaffListParams) => [...staffKeys.all, "list", params] as const,
};

const staffPageSchema = z.object({
  rows: z.array(staffMemberSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

/** One page of the staff list from GET /api/staff, cached per page until invalidated. */
export function useStaffList({ page, pageSize }: StaffListParams) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: staffKeys.list({ page, pageSize }),
    // Reuse cached pages across page switches; fetch only with no data, after an
    // invalidation (Add staff, Reset password), or on a full reload.
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Keep the current rows on screen while the next page loads.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const response = await fetch(`/api/staff?page=${page}&pageSize=${pageSize}`, { cache: "no-store" });
      if (response.status === 401) {
        // The session ended: drop everything cached for this user and sign in again. A full page
        // load (not the router) also resets all client state, and keeps this module importable
        // from Server Components that use staffKeys.
        queryClient.clear();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        throw new Error("Session ended");
      }
      if (!response.ok) throw new Error(`Staff list failed: ${response.status}`);
      return staffPageSchema.parse(await response.json());
    },
  });
}
