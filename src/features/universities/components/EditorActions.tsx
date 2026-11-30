"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";

/** The stale-save alert, a form message and the Cancel / Save row shared by the catalog edit dialogs. */
export function EditorActions({
  stale,
  formError,
  isPending,
  canSave = true,
  onCancel,
  onReload,
}: {
  stale: boolean;
  formError: string;
  isPending: boolean;
  /** False while an edit has no changes, so a no-op save writes no history. */
  canSave?: boolean;
  onCancel: () => void;
  /** Resolves false when the reload failed. */
  onReload: () => Promise<boolean>;
}) {
  const t = useLocale().dictionary.universityWorkspace.editor;
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  return (
    <>
      {stale && (
        <Alert role="alert">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {reloadFailed ? t.reloadFailed : t.stale}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reloading}
              onClick={async () => {
                setReloading(true);
                setReloadFailed(false);
                const ok = await onReload();
                // On success the form re-renders without the alert; only a failure stays here.
                if (!ok) setReloadFailed(true);
                setReloading(false);
              }}
            >
              {t.reload}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={onCancel}
        >
          {t.cancel}
        </Button>
        <Button type="submit" disabled={isPending || stale || !canSave}>
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {isPending ? t.saving : t.save}
        </Button>
      </DialogFooter>
    </>
  );
}
