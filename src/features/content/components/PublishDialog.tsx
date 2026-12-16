"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  DialogFooter,
  dialogOverlayClassName,
  dialogPanelClassName,
} from "@/components/ui/dialog";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { ContentChecklist } from "../schemas";
import {
  checklistReady,
  FULL_CHECKLIST,
  NO_TICKS,
  PublishChecklist,
  type ManualTicks,
} from "./PublishChecklist";

/**
 * "Publish to the website?": five ticks, Publish stays off until all are ticked. Consent and the next-step button tick
 * themselves (consent only when no student is named or a consent date is set; otherwise it stays unticked and locked).
 */
export function PublishDialog({
  open,
  onOpenChange,
  consentOk,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** No student named, or a consent date is set. */
  consentOk: boolean;
  pending: boolean;
  onConfirm: (checklist: ContentChecklist) => void;
}) {
  const t = useLocale().dictionary.content.publishDialog;
  const [manual, setManual] = useState<ManualTicks>(NO_TICKS);
  const ready = checklistReady(consentOk, manual);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) setManual(NO_TICKS);
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={cn("z-[70]", dialogOverlayClassName)} />
        <Dialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-[71] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2",
            dialogPanelClassName,
          )}
        >
          <Dialog.Title asChild>
            <Text as="h2" variant="section-title">
              {t.title}
            </Text>
          </Dialog.Title>
          <Dialog.Description asChild>
            <Text className="mt-2" variant="description">
              {t.description}
            </Text>
          </Dialog.Description>
          <PublishChecklist
            className="mt-4"
            consentOk={consentOk}
            ticks={manual}
            disabled={pending}
            onChange={setManual}
          />
          <DialogFooter className="gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              {t.cancel}
            </Button>
            <Button
              type="button"
              disabled={!ready || pending}
              onClick={() => onConfirm(FULL_CHECKLIST)}
            >
              {pending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {pending ? t.publishing : t.publish}
            </Button>
          </DialogFooter>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
