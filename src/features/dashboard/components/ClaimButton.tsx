"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { changeOwner } from "@/app/(workspace)/students/actions";
import { useStaffSession } from "@/common/auth/staff-session";
import { Button } from "@/components/ui/button";
import { dashboardKeys } from "@/features/dashboard/queries";
import type { DashboardRow } from "@/features/dashboard/types";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys } from "@/features/students/queries";
import type { ChangeOwnerResult } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

type Journey = NonNullable<DashboardRow["journey"]>;

/** Sets the signed-in staff member as owner through the 15.3 changeOwner action (history row and guards included). */
export function ClaimButton({
  student,
  journey,
}: {
  student: DashboardRow["student"];
  journey: Journey;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.today;
  const me = useStaffSession();
  const queryClient = useQueryClient();

  const claim = useMutation({
    mutationFn: async (): Promise<ChangeOwnerResult | { ok: false; code: "NETWORK" }> => {
      try {
        return await changeOwner({
          studentId: student.id,
          journeyId: journey.id,
          expectedRevision: journey.revision,
          ownerId: me.id,
        });
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },
    async onSuccess(result) {
      if (!result.ok && (result.code === "FORBIDDEN" || result.code === "OWNER_UNAVAILABLE")) {
        // The session ended, or this account was deactivated meanwhile: leave, like the sibling dialogs.
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      if (!result.ok && result.code === "NETWORK") {
        toast.error(t.claim.network);
        return;
      }
      // Every other answer means the queue may be old.
      if (result.ok) {
        toast.success(t.claim.success.replace("{name}", () => student.name));
      } else {
        toast.error(
          result.code === "STALE"
            ? t.claim.stale
            : result.code === "STUDENT_DEACTIVATED"
              ? dictionary.errors.studentDeactivated
              : t.claim.failed,
        );
      }
      void queryClient.invalidateQueries({ queryKey: studentKeys.all, refetchType: "all" });
      // Awaited: the button stays disabled until the fresh revision is in, so a second tap can't send the old one.
      await queryClient.invalidateQueries({ queryKey: dashboardKeys.all, refetchType: "all" });
    },
  });

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={claim.isPending}
      aria-label={t.action.claimLabel.replace("{name}", () => student.name)}
      onClick={() => claim.mutate()}
    >
      {claim.isPending ? t.action.claiming : t.action.claim}
    </Button>
  );
}
