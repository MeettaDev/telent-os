import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApplicationRead } from "@/features/students/components/detail/application-types";
import { studentKeys } from "@/features/students/queries";

/** GET /api/students/[id]/application; refetches on invalidation (every record action invalidates studentKeys.all). */
export function useApplication(id: number, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.application(id),
    enabled,
    staleTime: Infinity,
    retry: (failures, error) => !(error instanceof Error && /\b4\d\d\b/.test(error.message)) && failures < 3,
    queryFn: async (): Promise<ApplicationRead> => {
      const response = await fetch(`/api/students/${id}/application`, { cache: "no-store" });
      if (response.status === 401) {
        queryClient.clear();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      if (!response.ok) throw new Error(`Application request failed: ${response.status}`);
      return response.json();
    },
  });
}
