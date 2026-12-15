"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useLocale } from "@/providers/locale-provider";
import { unlinkDepartment } from "../actions";
import { invalidateDepartments } from "../queries";

/** Remove one department link from an offering. A refusal (in use, changed, gone) closes the dialog and says why. */
export function DepartmentUnlinkDialog({
  target,
  onClose,
}: {
  target: {
    departmentId: string;
    departmentName: string;
    offeringId: string;
    version: number;
    /** "University → Route · Degree" as shown in the list. */
    where: string;
  };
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
      const result = await unlinkDepartment({
        departmentId: target.departmentId,
        offeringId: target.offeringId,
        expectedVersion: target.version,
      });
      if (result.ok) {
        await invalidateDepartments(queryClient);
        toast.success(t.unlinked);
      } else {
        void invalidateDepartments(queryClient);
        const messages = {
          STALE: t.errors.unlinkStale,
          IN_USE: t.errors.unlinkInUse,
          NOT_FOUND: t.errors.linkNotFound,
          INVALID: t.errors.invalid,
        } as const;
        toast.error(messages[result.code]);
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
      title={t.unlinkTitle}
      description={t.unlinkDescription
        .replace("{name}", target.departmentName)
        .replace("{where}", target.where)}
      cancelLabel={t.cancel}
      confirmLabel={t.unlink}
      pendingLabel={t.unlinking}
      isPending={isPending}
      onConfirm={() => void confirm()}
    />
  );
}
