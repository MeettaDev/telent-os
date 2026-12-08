"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmForStudent } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

/** Staff confirm a sent plan for a student who agreed in person; creates the student's checklist. */
export function ConfirmForStudentDialog({
  studentId,
  studentName,
  journeyId,
  planVersion,
  planLabel,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  journeyId: string;
  planVersion: number;
  /** School and program of the version being confirmed. */
  planLabel: string;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const c = dictionary.planConfirm;
  const queryClient = useQueryClient();
  const checkId = useId();
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = useMutation({
    mutationFn: async () => {
      try {
        return await confirmForStudent({
          studentId,
          journeyId,
          expectedPlanVersion: planVersion,
          agreedInPerson: true,
        });
      } catch {
        return { ok: false as const, code: "NETWORK" as const };
      }
    },
    async onSuccess(result) {
      if (result.ok) {
        toast.success(c.success);
        onClose();
        await queryClient.invalidateQueries({ queryKey: studentKeys.all });
        return;
      }
      if (result.code === "FORBIDDEN") {
        // The session ended: sign in again, same as the other student queries.
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(
          `/login?next=${encodeURIComponent(window.location.pathname)}`,
        );
        return;
      }
      // The plan changed under us: reload it so the page shows what is true now.
      if (result.code !== "FAILED" && result.code !== "NETWORK")
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
      if (result.code === "STUDENT_DEACTIVATED") {
        // 16.1: the student's account is closed; nothing to confirm.
        toast.error(dictionary.errors.studentDeactivated);
        onClose();
        return;
      }
      const message = c.errors[result.code];
      if (result.code === "STALE_PLAN" || result.code === "PLAN_NOT_SENT") {
        // Close so the tick can't carry over to the newer version.
        toast.error(message);
        onClose();
        return;
      }
      setError(message);
      toast.error(message);
    },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!agreed || confirm.isPending) return;
    setError(null);
    confirm.mutate();
  }

  const formId = checkId + "form";
  return (
    <StudentDialogFrame
      title={c.title}
      description={studentName}
      busy={confirm.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button
              type="submit"
              form={formId}
              className="h-11 px-5 sm:px-10"
              disabled={!agreed || confirm.isPending}
            >
              {confirm.isPending ? c.confirming : c.confirm}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={confirm.isPending}
              onClick={onClose}
            >
              {c.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={submit}
      >
        <p className="text-sm font-semibold">{planLabel}</p>
        <p className="text-sm text-muted-foreground">{c.intro}</p>
        <label className="flex items-center gap-2.5 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={agreed}
            disabled={confirm.isPending}
            onChange={(event) => setAgreed(event.target.checked)}
          />
          {c.agreed}
        </label>
      </form>
    </StudentDialogFrame>
  );
}
