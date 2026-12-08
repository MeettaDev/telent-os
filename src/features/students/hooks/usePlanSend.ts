"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { sendPlan } from "@/app/(workspace)/students/actions";
import type { PlanValues } from "@/features/students/lib/plan-form";
import { studentKeys } from "@/features/students/queries";
import type { PlanPage } from "@/features/students/types/plan";
import { useLocale } from "@/providers/locale-provider";

/** Sends the form's values. The typed values stay in the form on every failure; STALE_PLAN reloads the latest plan. */
export function usePlanSend(
  data: PlanPage,
  values: PlanValues,
  /** The form was unlocked through Prepare replacement. */
  replace: boolean,
  setError: (message: string | null) => void,
  onSent: (latest: PlanPage | undefined) => void,
) {
  const { dictionary } = useLocale();
  const p = dictionary.studentWorkspace.plan;
  const queryClient = useQueryClient();
  const { student, plan } = data;
  return useMutation({
    mutationFn: async () => {
      try {
        return await sendPlan({
          studentId: student.id,
          journeyId: student.journeyId ?? "",
          expectedPlanVersion: plan?.version ?? null,
          routeId: values.routeId,
          universityProgramId: values.programId,
          visaId: values.visaId,
          schedule: values.schedule,
          topik: values.topik,
          why: values.why,
          backupProgramIds: values.backupIds,
          switchIf: values.switchIf,
          note: values.note,
          replace,
        });
      } catch {
        return { ok: false as const, code: "NETWORK" as const };
      }
    },
    async onSuccess(result) {
      if (result.ok) {
        toast.success(p.sentToast.replace("{version}", String(result.version)));
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        // The form restarts from what the server now holds; the unsent draft is gone.
        onSent(
          queryClient.getQueryData<PlanPage>(studentKeys.plan(student.id)),
        );
        return;
      }
      const messages: Record<string, string> = {
        INVALID: p.errorInvalid,
        NO_CONSULTATION: p.noConsultation,
        PROGRAM_UNAVAILABLE: p.errorUnavailable,
        STALE_PLAN: p.errorStale,
        PLAN_CONFIRMED: p.errorConfirmed,
        FORBIDDEN: p.errorForbidden,
        FAILED: p.errorFailed,
        // 16.1: shared copy.
        STUDENT_DEACTIVATED: dictionary.errors.studentDeactivated,
      };
      setError(messages[result.code] ?? p.errorNetwork);
      // Reload the latest plan; the typed values stay because they live in this component.
      if (
        result.code === "STALE_PLAN" ||
        result.code === "PLAN_CONFIRMED" ||
        result.code === "NO_CONSULTATION"
      )
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
    },
  });
}
