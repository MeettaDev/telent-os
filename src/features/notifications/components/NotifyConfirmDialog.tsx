"use client";

import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { NotifyStudentCheckbox } from "./NotifyStudentCheckbox";

type NotifyConfirmDialogProps = {
  open: boolean;
  /** "Mark as {status}?" */
  title: string;
  /** "Are you sure you want to mark this {status}?" */
  description: string;
  notifyLabel: string;
  notifyHelper: string;
  notify: boolean;
  onNotifyChange: (notify: boolean) => void;
  cancelLabel: string;
  /** The action's own label: Approve, Ask to fix, Mark completed, ... */
  confirmLabel: string;
  pendingLabel?: string;
  isPending?: boolean;
  /** Fix, No-show and Decline are destructive (red); Approve and Mark completed are not. */
  tone?: "destructive" | "default";
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
};

/** Small confirm dialog with the Notify the student tickbox: the 15/21 `ConfirmDialog` plus the tickbox. */
export function NotifyConfirmDialog({
  notify,
  notifyHelper,
  notifyLabel,
  onNotifyChange,
  isPending,
  ...dialog
}: NotifyConfirmDialogProps) {
  return (
    <ConfirmDialog isPending={isPending} tone="default" {...dialog}>
      <NotifyStudentCheckbox
        checked={notify}
        disabled={isPending}
        helper={notifyHelper}
        label={notifyLabel}
        onCheckedChange={onNotifyChange}
      />
    </ConfirmDialog>
  );
}
