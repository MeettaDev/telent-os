"use client";

import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Dialog } from "radix-ui";

import { Button } from "@/components/ui/button";
import {
  DialogFooter,
  dialogOverlayClassName,
  dialogPanelClassName,
} from "@/components/ui/dialog";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";

type ConfirmDialogProps = {
  /** Extra content between the description and the buttons (a tickbox). */
  children?: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  description: string;
  isPending?: boolean;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  pendingLabel?: string;
  title: string;
  /** destructive (default) renders the red confirm button; default tone renders the primary one. */
  tone?: "destructive" | "default";
};

export function ConfirmDialog({
  children,
  cancelLabel,
  confirmLabel,
  description,
  isPending = false,
  onConfirm,
  onOpenChange,
  open,
  pendingLabel,
  title,
  tone = "destructive",
}: ConfirmDialogProps) {
  return (
    <Dialog.Root
      onOpenChange={(nextOpen) => {
        if (!isPending) onOpenChange(nextOpen);
      }}
      open={open}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={cn("z-[70]", dialogOverlayClassName)} />
        <Dialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-[71] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2",
            dialogPanelClassName,
          )}
          onEscapeKeyDown={(event) => {
            if (isPending) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (isPending) event.preventDefault();
          }}
        >
          <Dialog.Title asChild>
            <Text as="h2" variant="section-title">
              {title}
            </Text>
          </Dialog.Title>
          <Dialog.Description asChild>
            <Text className="mt-2" variant="description">
              {description}
            </Text>
          </Dialog.Description>
          {children}
          <DialogFooter className="gap-3">
            <Button
              disabled={isPending}
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              {cancelLabel}
            </Button>
            <Button
              className={
                tone === "destructive"
                  ? "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600/40"
                  : undefined
              }
              disabled={isPending}
              onClick={onConfirm}
              type="button"
            >
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {isPending ? (pendingLabel ?? confirmLabel) : confirmLabel}
            </Button>
          </DialogFooter>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
