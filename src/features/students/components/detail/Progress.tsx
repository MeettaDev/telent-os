"use client";
import { Check } from "lucide-react";
import type { ChecklistStep, WorkflowStatus } from "@/features/students/types/checklist";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export type ProgressStep = { id: string; title: ChecklistStep["content"]["title"]; status: WorkflowStatus };

/** The long-term violet progress bar: one segment per top-level step, its name under it (28.2). */
export function Progress({ steps }: { steps: ProgressStep[] }) {
  const { locale } = useLocale();
  return (
    <ol className="order-5 col-span-full flex gap-1.5 @xl:order-none">
      {steps.map((step) => {
        const done = step.status === "completed";
        const active =
          step.status === "current" ||
          step.status === "submitted" ||
          step.status === "changes_requested";
        return (
          <li key={step.id} className="min-w-0 flex-1">
            <div
              className={cn(
                "h-1.5 rounded-full",
                done
                  ? "bg-violet-700 dark:bg-violet-400"
                  : active
                    ? "bg-violet-300 dark:bg-violet-700"
                    : "bg-border",
              )}
            />
            <p
              className={cn(
                "mt-1.5 flex items-center gap-1 text-xs leading-4",
                done
                  ? "text-violet-700 dark:text-violet-300"
                  : active
                    ? "font-semibold"
                    : "text-muted-foreground",
              )}
            >
              {done && <Check aria-hidden="true" className="size-3 shrink-0" />}
              <span className="truncate">{localized(step.title, locale)}</span>
            </p>
          </li>
        );
      })}
    </ol>
  );
}
