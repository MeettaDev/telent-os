"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import type { AnnouncementListItem } from "../schemas";
import { formatSent, phonesText } from "../list-format";

/** Read-only: the whole message, the sender, the time and the counts. No edit or delete anywhere. */
export function AnnouncementDetailDialog({
  item,
  onClose,
}: {
  item: AnnouncementListItem | null;
  onClose: () => void;
}) {
  const t = useLocale().dictionary.announcements;
  // Keep the last item on screen while the dialog fades out.
  const [shown, setShown] = useState(item);
  if (item && item !== shown) setShown(item);
  const phones = shown ? phonesText(shown, t) : null;
  return (
    <Dialog open={item !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent closeLabel={t.close} className="max-w-xl">
        {shown && phones && (
          <>
            <DialogTitle className="pr-8 wrap-anywhere">{shown.title}</DialogTitle>
            <DialogDescription className="sr-only">
              {t.detail.title}
            </DialogDescription>
            <p className="mt-4 max-h-[50dvh] overflow-y-auto whitespace-pre-wrap wrap-anywhere text-base">
              {shown.body}
            </p>
            <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t pt-4 text-sm">
              <dt className="text-muted-foreground">{t.detail.sentBy}</dt>
              <dd className="wrap-anywhere">{shown.sentByName}</dd>
              <dt className="text-muted-foreground">{t.detail.sent}</dt>
              <dd>{formatSent(shown.sentAt)}</dd>
              <dt className="text-muted-foreground">{t.detail.students}</dt>
              <dd className="tabular-nums">{shown.recipients}</dd>
              <dt className="text-muted-foreground">{t.detail.phones}</dt>
              <dd className={phones.warn ? "font-medium text-warning" : ""}>
                {phones.text}
              </dd>
            </dl>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
