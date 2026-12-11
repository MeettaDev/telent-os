"use client";

import { useLocale } from "@/providers/locale-provider";

type Status = "approved" | "completed" | "noShow";

/** Copy for `NotifyConfirmDialog` and `NotifyStudentCheckbox` (`confirmNotify.*`). */
export function useConfirmNotifyCopy() {
  const { dictionary } = useLocale();
  const copy = dictionary.confirmNotify;
  return {
    notifyLabel: copy.notifyLabel,
    notifyHelper: copy.notifyHelper,
    cancelLabel: copy.cancel,
    pendingLabel: copy.pending,
    actions: copy.actions,
    title: (status: Status) => copy.title.replace("{status}", copy.status[status]),
    description: (status: Status) => copy.description.replace("{status}", copy.status[status]),
  };
}
