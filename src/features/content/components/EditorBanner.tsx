"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";
import type { Banner } from "./useContentWrite";

/** The red notice above the form after a refused write; Reload replaces the form with the latest saved item. */
export function EditorBanner({
  banner,
  onReload,
}: {
  banner: Banner;
  onReload: () => void;
}) {
  const t = useLocale().dictionary.content;
  const text: Record<Banner, string> = {
    stale: t.editor.stale,
    kindLocked: t.errors.kindLocked,
    status: t.editor.wrongStatus,
    failed: t.editor.failed,
  };
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive-tint px-3 py-2 text-sm"
    >
      <span className="min-w-0">{text[banner]}</span>
      {banner !== "failed" && banner !== "kindLocked" && (
        <Button type="button" size="sm" variant="outline" onClick={onReload}>
          {t.editor.reload}
        </Button>
      )}
    </div>
  );
}
