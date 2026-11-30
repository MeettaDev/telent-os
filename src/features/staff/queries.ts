import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { staffMemberSchema } from "@/lib/staff-schemas";

// The one key factory for staff data. Never build these keys inline.
export const staffKeys = {
  all: ["staff"] as const,
  list: () => [...staffKeys.all, "list"] as const,
};

const staffListSchema = z.array(staffMemberSchema);

/** The staff list from GET /api/staff, loaded in the client and kept until invalidated. */
export function useStaffList() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: staffKeys.list(),
    // Reuse the cached list across page switches; fetch only with no data, after an
    // invalidation (Add staff, Reset password), or on a full reload.
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const response = await fetch("/api/staff", { cache: "no-store" });
      if (response.status === 401) {
        // The session ended: drop everything cached for this user and sign in again. A full page
        // load (not the router) also resets all client state, and keeps this module importable
        // from the Server Component that prefetches with staffKeys.
        queryClient.clear();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        throw new Error("Session ended");
      }
      if (!response.ok) throw new Error(`Staff list failed: ${response.status}`);
      return staffListSchema.parse(await response.json());
    },
  });
}
