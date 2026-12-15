"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DialogFooter,
  dialogOverlayClassName,
  dialogPanelClassName,
} from "@/components/ui/dialog";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { ContentChecklist } from "../schemas";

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
  const [manual, setManual] = useState({
    style: false,
    facts: false,
    promises: false,
  });
  const ready = consentOk && manual.style && manual.facts && manual.promises;

  const row = (
    key: string,
    label: string,
    checked: boolean,
    locked: boolean,
    onChange?: (next: boolean) => void,
    note?: string,
  ) => (
    <li key={key}>
      <label
        className={cn(
          "flex items-start gap-3 text-sm",
          locked ? "cursor-default" : "cursor-pointer",
        )}
      >
        <Checkbox
          checked={checked}
          disabled={locked || pending}
          aria-disabled={locked}
          className="mt-0.5"
          onCheckedChange={(next) => onChange?.(next === true)}
        />
        <span className="min-w-0">
          {label}
          {note && (
            <span className="block text-xs text-muted-foreground">{note}</span>
          )}
        </span>
      </label>
    </li>
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) setManual({ style: false, facts: false, promises: false });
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
          <ul className="mt-4 space-y-3">
            {row(
              "consent",
              t.items.consent,
              consentOk,
              true,
              undefined,
              consentOk ? undefined : t.consentBlocked,
            )}
            {row("style", t.items.style, manual.style, false, (v) =>
              setManual((m) => ({ ...m, style: v })),
            )}
            {row("cta", t.items.cta, true, true)}
            {row("facts", t.items.facts, manual.facts, false, (v) =>
              setManual((m) => ({ ...m, facts: v })),
            )}
            {row("promises", t.items.promises, manual.promises, false, (v) =>
              setManual((m) => ({ ...m, promises: v })),
            )}
          </ul>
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
              onClick={() =>
                onConfirm({
                  consent: true,
                  style: true,
                  cta: true,
                  facts: true,
                  promises: true,
                })
              }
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
