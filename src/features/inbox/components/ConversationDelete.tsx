"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useLocale } from "@/providers/locale-provider";
import type { ThreadMessage } from "../lib/messages";

type Props = {
  message: ThreadMessage | null;
  onClose: () => void;
  remove: (id: string) => Promise<boolean>;
};

/** "Delete this message?" for staff's own messages; the files wording when it carries any. */
export function ConversationDelete({ message, onClose, remove }: Props) {
  const t = useLocale().dictionary.inboxWorkspace;
  const [pending, setPending] = useState(false);
  async function confirm() {
    if (!message) return;
    setPending(true);
    const ok = await remove(message.id);
    setPending(false);
    onClose();
    if (!ok) toast.error(t.deleteFailed);
  }
  return (
    <ConfirmDialog
      open={message !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t.deleteTitle}
      description={message && message.images.length + message.files.length > 0 ? t.deleteFilesBody : t.deleteBody}
      confirmLabel={t.deleteConfirm}
      cancelLabel={t.deleteCancel}
      isPending={pending}
      onConfirm={() => void confirm()}
    />
  );
}
