"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { setSuccessFlashToast } from "@/common/toasts/flash-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { createEmployer } from "../actions";
import { employerKeys } from "../queries";
import { EmployerForm } from "./EmployerForm";
import { ErrorBanner } from "./ErrorBanner";
import { useEmployerSubmit } from "./useEmployerSubmit";

/** Add employer. Closing discards the typed values; a save opens the new employer with a toast. */
export function EmployerAddDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useLocale().dictionary.employers;
  const pendingRef = useRef(false); // no closing while a save is in flight
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pendingRef.current) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t.dialog.close}
        className="flex max-h-[calc(100dvh-2rem)] max-w-4xl flex-col overflow-y-auto"
      >
        <DialogTitle>{t.addTitle}</DialogTitle>
        <DialogDescription className="sr-only">
          {t.dialog.description}
        </DialogDescription>
        <AddForm pendingRef={pendingRef} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Inside the dialog content, so its state (banner, errors) and the form's values go with the close.
function AddForm({
  pendingRef,
  onClose,
}: {
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const t = useLocale().dictionary.employers;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { pending, banner, fieldErrors, submit } = useEmployerSubmit();
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending, pendingRef]);
  return (
    <div className="mt-5">
      {banner && <ErrorBanner>{banner.text}</ErrorBanner>}
      <EmployerForm
        layout="dialog"
        onSubmit={(values) =>
          void submit(
            () => createEmployer(values),
            (result) => {
              void queryClient.invalidateQueries({
                queryKey: employerKeys.lists(),
              });
              setSuccessFlashToast(t.toast.saved);
              router.push("/employers/" + encodeURIComponent(result.id));
              onClose();
            },
          )
        }
        submitting={pending}
        fieldErrors={fieldErrors}
        submitLabel={t.form.saveEmployer}
        onCancel={onClose}
      />
    </div>
  );
}
