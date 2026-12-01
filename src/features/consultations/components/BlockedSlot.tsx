"use client";

import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/common/i18n/dictionaries";
import type { ConsultationBlock } from "@/features/consultations/types";
import { yangonDate } from "@/features/consultations/lib/yangon";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

// ends_at is the exclusive end, so the last blocked day is 1 ms earlier.
function rangeLabel(block: ConsultationBlock, t: Dictionary["consultations"]) {
  const from = yangonDate(Date.parse(block.startsAt));
  const to = yangonDate(Date.parse(block.endsAt) - 1);
  const part = (date: string, withYear: boolean) =>
    `${Number(date.slice(8))} ${t.months[Number(date.slice(5, 7)) - 1]}${withYear ? ` ${date.slice(0, 4)}` : ""}`;
  const crossYear = from.slice(0, 4) !== to.slice(0, 4);
  const start =
    from.slice(0, 7) === to.slice(0, 7)
      ? String(Number(from.slice(8)))
      : part(from, crossYear);
  return `${start}–${part(to, crossYear)}`;
}

export function BlockedSlot({
  block,
  onUnblock,
  pending,
  compact,
  children,
}: {
  block: ConsultationBlock;
  onUnblock: () => void;
  pending?: boolean;
  /** Short row for later hours of the same block: no note, no Unblock. */
  compact?: boolean;
  children?: ReactNode;
}) {
  const t = useLocale().dictionary.consultations;
  const label = compact
    ? t.blocked
    : block.kind === "day"
      ? t.blockedWholeDay
      : block.kind === "range"
        ? t.blockedRange.replace("{range}", rangeLabel(block, t))
        : t.blocked;
  return (
    <div
      data-block={block.id}
      className={cn(
        "space-y-2 rounded-xl border border-dashed border-muted-foreground/40 bg-muted bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--border)_6px_7px)]",
        compact ? "px-3 py-1.5" : "p-3",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          <span className="wrap-anywhere">{label}</span>
        </p>
        {!compact && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={onUnblock}
            className="bg-card"
          >
            {t.blockedUnblock}
          </Button>
        )}
      </div>
      {!compact && block.note && (
        <p className="text-sm text-muted-foreground wrap-anywhere">
          {block.note}
        </p>
      )}
      {children}
    </div>
  );
}
