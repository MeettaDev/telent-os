"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useLocale } from "@/providers/locale-provider";
import { deleteDepartment } from "../actions";
import { invalidateDepartments } from "../queries";

/** Delete a department nobody links. A refusal (in use, changed, gone) closes the dialog and says why. */
export function DepartmentDeleteDialog({
  target,
  onClose,
}: {
  target: { id: string; name: string };
  onClose: () => void;
}) {
  const t = useLocale().dictionary.departmentsPage;
  const queryClient = useQueryClient();
  const [isPending, setIsPending] = useState(false);
  const pendingRef = useRef(false);

  async function confirm() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    try {
      const result = await deleteDepartment({
        id: target.id,
        expectedName: target.name,
      });
      if (result.ok) {
        await invalidateDepartments(queryClient);
        toast.success(t.deleted);
      } else {
        const { code } = result;
        if (code === "IN_USE") {
          void invalidateDepartments(queryClient);
          toast.error(t.errors.deleteInUse.replace("{name}", target.name));
        } else if (code === "STALE") {
          void invalidateDepartments(queryClient);
          toast.error(
            t.errors.deleteStale.replace("{name}", result.current.name),
          );
        } else if (code === "NOT_FOUND") {
          void invalidateDepartments(queryClient);
          toast.error(t.errors.gone);
        } else toast.error(t.errors.invalid);
      }
    } catch {
      void invalidateDepartments(queryClient);
      toast.error(t.errors.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
    onClose();
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t.deleteTitle}
      description={t.deleteDescription.replace("{name}", target.name)}
      cancelLabel={t.cancel}
      confirmLabel={t.delete}
      pendingLabel={t.deleting}
      isPending={isPending}
      onConfirm={() => void confirm()}
    />
  );
}
