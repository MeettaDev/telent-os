"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";

import {
  deactivateStudent,
  reactivateStudent,
  type DeactivateStudentResult,
} from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { pillActionClass } from "@/features/students/components/detail/ConsultationSteps";
import { inboxKeys } from "@/features/inbox/queries";
import { studentKeys } from "@/features/students/queries";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

/** 16.2: confirm dialog for Deactivate (active student) and Reactivate (either kind of deactivated). */
export function DeactivateStudentDialog({
  student,
  mode,
  expectedKind,
}: {
  student: { id: number; name: string };
  mode: "deactivate" | "reactivate";
  /** Reactivate only: the kind of deactivation this page shows; the server refuses if it changed. */
  expectedKind?: "self" | "staff";
}) {
  const { dictionary } = useLocale();
  const t = dictionary.students.deactivation;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [formError, setFormError] = useState("");
  const re = mode === "reactivate";
  const text = re
    ? {
        trigger: t.reactivateTrigger,
        title: t.reactivateTitle,
        description: t.reactivateDescription,
        submit: t.reactivateSubmit,
        submitting: t.reactivateSubmitting,
        success: t.reactivateSuccess,
      }
    : {
        trigger: t.trigger,
        title: t.title,
        description: t.description,
        submit: t.submit,
        submitting: t.submitting,
        success: t.success,
      };

  function close(next: boolean) {
    if (pending.current) return;
    setOpen(next);
    setFormError("");
  }

  async function onConfirm() {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    setFormError("");
    try {
      let result: DeactivateStudentResult;
      if (!re) result = await deactivateStudent({ studentId: student.id });
      else if (expectedKind)
        result = await reactivateStudent({ studentId: student.id, expectedKind });
      else throw new Error("Reactivate needs the page's deactivation kind");
      // Success or not, the page, lists, counts and consultations may be stale.
      void queryClient.invalidateQueries({
        queryKey: studentKeys.all,
        refetchType: "all",
      });
      void queryClient.invalidateQueries({
        queryKey: inboxKeys.all,
        refetchType: "all",
      });
      void queryClient.invalidateQueries({
        queryKey: ["consultations"],
        refetchType: "all",
      });
      if (result.ok) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        toast.success(text.success.replace("{name}", () => student.name));
        return;
      }
      setFormError(t.errors[result.error]);
    } catch {
      setFormError(t.errors.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          type="button"
          variant="outline"
          className={cn(
            pillActionClass,
            !re && "text-destructive-foreground hover:bg-destructive-tint",
          )}
        >
          {text.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t.close} className="max-w-md">
        <DialogTitle className="pr-6 text-lg font-semibold wrap-anywhere">
          {text.title.replace("{name}", () => student.name)}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {text.description}
          {re && expectedKind === "self" && " " + t.reactivateSelfNote}
        </DialogDescription>
        {formError && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => close(false)}
          >
            {t.cancel}
          </Button>
          <Button
            type="button"
            disabled={isPending}
            onClick={() => void onConfirm()}
            className={
              re
                ? undefined
                : "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600/40"
            }
          >
            {isPending && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {isPending ? text.submitting : text.submit}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
