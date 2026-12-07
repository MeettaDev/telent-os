"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useLocale } from "@/providers/locale-provider";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Screen-reader description (who it is for). */
  description: string;
  /** A `<form>` holding DrawerBody and DrawerFooter; mounted only while open, so its state resets on every open. */
  children: ReactNode;
};

/** Right drawer from 768 px, full screen below (SCREEN-009/011). */
export function ActionDrawer({ open, onOpenChange, title, description, children }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full md:w-[34rem] md:rounded-l-3xl">
        <div className="shrink-0 px-5 pt-5 pb-2 sm:px-6">
          <SheetTitle className="text-2xl font-bold">{title}</SheetTitle>
          <SheetDescription className="sr-only">{description}</SheetDescription>
        </div>
        {open && children}
      </SheetContent>
    </Sheet>
  );
}

export function DrawerBody({ children }: { children: ReactNode }) {
  return <div className="inbox-scroll min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-3 sm:px-6">{children}</div>;
}

/** Cancel and the primary button, pinned under the scrolling body. */
export function DrawerFooter({ children }: { children: ReactNode }) {
  const t = useLocale().dictionary.inboxWorkspace.action;
  return (
    <div className="flex shrink-0 flex-wrap justify-end gap-3 border-t px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
      <SheetClose asChild>
        <Button type="button" variant="outline" className="min-h-11 rounded-full px-6">
          {t.cancel}
        </Button>
      </SheetClose>
      {children}
    </div>
  );
}

/** A small uppercase section label (FILE, DUE DATE, ...). */
export function DrawerLabel({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h3 id={id} className="mb-2 text-xs font-bold uppercase text-muted-foreground">
      {children}
    </h3>
  );
}
