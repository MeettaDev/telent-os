"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { deactivateStaff, reactivateStaff } from "@/features/staff/actions";
import { staffKeys } from "@/features/staff/queries";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

/** Confirm dialog for Deactivate (active row) and Reactivate (deactivated row). */
export function DeactivateStaffDialog({
  staffMember,
  mode,
}: {
  staffMember: { id: number; name: string };
  mode: "deactivate" | "reactivate";
}) {
  const { dictionary } = useLocale();
  const t = dictionary.staff.deactivate;
  const queryClient = useQueryClient();
  const router = useRouter();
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
      const result = await (re ? reactivateStaff : deactivateStaff)({
        userId: staffMember.id,
      });
      // Success or not, the list and every student view may be stale (owners are cleared).
      void queryClient.invalidateQueries({
        queryKey: staffKeys.all,
        refetchType: "all",
      });
      void queryClient.invalidateQueries({
        queryKey: studentKeys.all,
        refetchType: "all",
      });
      if (result.ok) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        toast.success(text.success.replace("{name}", () => staffMember.name));
        return;
      }
      if (result.error === "notFound") {
        // The row unmounts when the list refetches, so report outside the dialog.
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        toast.error(t.errors.notFound);
        return;
      }
      // Re-read the server's canManage so the manage buttons drop for a demoted caller.
      if (result.error === "forbidden") router.refresh();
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
          className={
            re ? undefined : "text-destructive-foreground hover:bg-destructive-tint"
          }
        >
          {text.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t.close} className="max-w-md">
        <DialogTitle className="pr-6 text-lg font-semibold wrap-anywhere">
          {text.title.replace("{name}", () => staffMember.name)}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {text.description}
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
