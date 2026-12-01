"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { draftErrorMessage } from "../labels";
import { taskTemplateKeys } from "../queries";
import type { Applies } from "../schemas";
import {
  AppliesPicker,
  hasEmptyCondition,
  keepDialogWhileListOpen,
  toAppliesInput,
  type AppliesInput,
} from "./AppliesPicker";

/**
 * "Where is it used" for one item. The caller runs the action and returns its outcome; the dialog
 * shows a stale draft with a Reload, closes when the draft is gone, and keeps other errors inline.
 */
export function AppliesDialog({
  title,
  applies,
  open,
  onOpenChange,
  onSubmit,
}: {
  /** The item's name, shown under the title. */
  title: string;
  /** What is stored now. The caller remounts the dialog when the draft version changes. */
  applies: Applies;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    applies: AppliesInput,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.applies;
  const queryClient = useQueryClient();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [value, setValue] = useState<AppliesInput>(() =>
    toAppliesInput(applies),
  );
  // The latest stored list, for Reload to show after the page refetches.
  const latest = useRef(applies);
  useEffect(() => {
    latest.current = applies;
  }, [applies]);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [formError, setFormError] = useState("");

  async function submit() {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await onSubmit(value);
      if (result.ok) return onOpenChange(false);
      if (result.error === "NO_DRAFT") {
        toast.error(draftErrorMessage(result.error, dictionary));
        return onOpenChange(false);
      }
      if (result.error === "STALE_VERSION") setStale(true);
      else setFormError(draftErrorMessage(result.error, dictionary));
    } catch {
      setFormError(draftErrorMessage("FAILED", dictionary));
    } finally {
      pending.current = false;
      setIsPending(false);
    }
  }

  // Reload refetches the page, then shows the item's latest list and clears the alert.
  async function reload() {
    setReloading(true);
    setReloadFailed(false);
    try {
      await queryClient.refetchQueries(
        { queryKey: taskTemplateKeys.all, type: "active" },
        { throwOnError: true },
      );
      await new Promise((resolve) => setTimeout(resolve, 0)); // let the new props commit
      setValue(toAppliesInput(latest.current));
      setStale(false);
    } catch {
      setReloadFailed(true);
    }
    setReloading(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending.current) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t.close}
        className="max-w-xl"
        onEscapeKeyDown={keepDialogWhileListOpen}
      >
        <DialogTitle>{t.dialogTitle}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {t.dialogDescription.replace("{title}", () => title)}
        </DialogDescription>
        <div className="mt-4 space-y-3">
          <AppliesPicker
            value={value}
            onChange={(next) => {
              setValue(next);
              setFormError("");
            }}
            disabled={isPending || stale}
          />
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          {stale && (
            <Alert role="alert">
              <AlertDescription className="flex flex-wrap items-center gap-3">
                {reloadFailed
                  ? t.reloadFailed
                  : draftErrorMessage("STALE_VERSION", dictionary)}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reloading}
                  onClick={() => void reload()}
                >
                  {t.reload}
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="mt-2">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            {t.cancel}
          </Button>
          <Button
            type="button"
            disabled={isPending || stale || hasEmptyCondition(value)}
            onClick={() => void submit()}
          >
            {isPending && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {isPending ? t.saving : t.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
