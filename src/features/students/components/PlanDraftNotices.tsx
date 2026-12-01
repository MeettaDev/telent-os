"use client";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";

const box =
  "flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300";

/** Read-only note, the restored-draft note, or the offer to restore a draft typed against an older version. */
export function PlanDraftNotices({
  locked,
  restored,
  offeredFor,
  onDiscard,
  onRestore,
  onDismiss,
}: {
  locked: boolean;
  restored: boolean;
  /** The plan version sent since the draft was typed, when a draft is on offer. */
  offeredFor: number | null | undefined;
  onDiscard: () => void;
  onRestore: () => void;
  onDismiss: () => void;
}) {
  const { dictionary } = useLocale();
  const p = dictionary.studentWorkspace.plan;
  if (locked)
    return (
      <p role="status" className="rounded-xl bg-primary-tint/70 p-3 text-sm">
        {p.confirmedNote}
      </p>
    );
  if (offeredFor !== undefined)
    return (
      <p role="status" className={box}>
        <span>
          {offeredFor === null
            ? p.offerNone
            : p.offerNewer.replace("{version}", String(offeredFor))}
        </span>
        <span className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onRestore}>
            {p.restore}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onDismiss}>
            {p.discard}
          </Button>
        </span>
      </p>
    );
  if (restored)
    return (
      <p role="status" className={box}>
        <span>{p.unsent}</span>
        <Button type="button" variant="outline" size="sm" onClick={onDiscard}>
          {p.discard}
        </Button>
      </p>
    );
  return null;
}
