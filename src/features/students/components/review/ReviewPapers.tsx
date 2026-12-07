"use client";
import { Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { ReviewAttempt } from "@/features/students/types/review";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

/** The papers under review: one row for the Passport now (08 adds more). The selected row is filled and outlined. */
export function ReviewPapers({
  attempt,
  docName,
  readOnly = false,
}: {
  attempt: ReviewAttempt;
  docName: string;
  /** A view-only page (`decide: false`, e.g. the Embassy receipt): no OK count or review status. */
  readOnly?: boolean;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.passport;
  const approved = attempt.status === "approved";
  const fix = attempt.status === "changes_requested";
  return (
    <Card>
      <CardContent className="p-4">
        {!readOnly && (
          <h2 className="px-1 pb-3 text-xs font-semibold uppercase text-primary-hover">
            {p.paperCountOne.replace("{ok}", approved ? "1" : "0")}
          </h2>
        )}
        <div
          aria-current="true"
          className="flex items-center gap-3 rounded-xl border border-primary bg-primary-tint px-3 py-2.5"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-bold",
              approved
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : fix
                  ? "bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300"
                  : "bg-primary text-primary-foreground",
            )}
          >
            {approved ? <Check className="size-4" /> : fix ? "!" : "•"}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-5 wrap-anywhere">
              {docName}
            </span>
            <span className="mt-1 block text-xs leading-4.5 text-muted-foreground">
              v{attempt.attempt}
              {!readOnly && <> · {approved ? p.paperOk : fix ? p.paperFix : p.paperNew}</>}
            </span>
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
