"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { localized } from "@/features/task-templates/labels";
import type { PaperDocumentReview } from "@/features/students/types/review";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export const stageVariant = {
  locked: "secondary",
  current: "secondary",
  submitted: "purple",
  changes_requested: "warning",
  completed: "success",
} as const;

/** The four stages with their status; each opens that stage's review. */
export function StageSwitcher({
  studentId,
  stages,
  currentKey,
}: {
  studentId: number;
  stages: PaperDocumentReview["stages"];
  currentKey: string | null;
}) {
  const { dictionary, locale } = useLocale();
  const p = dictionary.studentWorkspace.review.legalized;
  // A document with one step (bank papers, visa papers) has nothing to switch.
  if (stages.length < 2) return null;
  return (
    <nav
      aria-label={p.stagesLabel}
      className="grid grid-cols-1 gap-2 px-4 pb-5 sm:grid-cols-2 md:px-6 xl:grid-cols-4 xl:px-8"
    >
      {stages.map((stage, index) => (
        <Link
          key={stage.key}
          href={`/students/${studentId}/review/legalized-papers?stage=${encodeURIComponent(stage.key)}`}
          aria-current={stage.key === currentKey ? "page" : undefined}
          className={cn(
            "flex min-w-0 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            stage.key === currentKey
              ? "border-primary bg-primary-tint"
              : "hover:bg-muted",
          )}
        >
          <span className="min-w-0 font-semibold leading-6 wrap-anywhere">
            {index + 1}. {localized(stage.title, locale)}
          </span>
          <Badge variant={stageVariant[stage.status]} className="shrink-0 text-xs">
            {p.stageStatus[stage.status]}
          </Badge>
        </Link>
      ))}
    </nav>
  );
}
