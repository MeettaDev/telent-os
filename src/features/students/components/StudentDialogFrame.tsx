"use client";

import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";

/** The Add student look: title band, scrolling form, footer band. Full screen on a phone. */
export function StudentDialogFrame({
  title,
  description,
  busy,
  onClose,
  returnFocus,
  children,
  footer,
}: {
  title: string;
  description: string;
  busy: boolean;
  onClose: () => void;
  returnFocus: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const { dictionary } = useLocale();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        closeLabel={dictionary.studentWorkspace.close}
        onEscapeKeyDown={(event) => {
          // Escape first closes an open suggestions list (the owner picker), not the dialog.
          if (
            event.target instanceof Element &&
            event.target.closest('[aria-expanded="true"]')
          )
            event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        className="inset-0 m-0 flex h-dvh max-h-none max-w-none flex-col overflow-hidden rounded-none border-0 p-0 sm:inset-x-6 sm:top-10 sm:bottom-auto sm:mx-auto sm:h-auto sm:max-h-[calc(100dvh-5rem)] sm:max-w-160 sm:rounded-2xl sm:border"
      >
        <div className="shrink-0 border-b px-5 pt-5 pb-4 sm:px-8 sm:pt-8">
          <DialogTitle className="pr-6 text-[28px] leading-8 font-bold tracking-tight">
            {title}
          </DialogTitle>
          <DialogDescription className="mt-3 text-[16px] leading-6 text-muted-foreground">
            {description}
          </DialogDescription>
        </div>
        {children}
        <div className="shrink-0 space-y-2 border-t px-5 py-4 sm:px-8">{footer}</div>
      </DialogContent>
    </Dialog>
  );
}
