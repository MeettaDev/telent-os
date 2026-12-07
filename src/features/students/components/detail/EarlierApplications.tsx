"use client";
import { Button } from "@/components/ui/button";
import { yangonDate } from "@/features/students/lib/detail-labels";
import { localized } from "@/features/task-templates/labels";
import { useLocale } from "@/providers/locale-provider";
import type { ApplicationRecord, ApplicationStepRead, EarlierApplication } from "./application-types";

/** Other programs' applications of this journey, read-only: the line and a History button. */
export function EarlierApplications({
  items,
  steps,
  onHistory,
}: {
  items: EarlierApplication[];
  /** The current checklist's steps name the step an earlier application reached (same template). */
  steps: ApplicationStepRead[];
  onHistory: (title: string, records: ApplicationRecord[], opener: HTMLElement) => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.application;
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="earlier-applications" className="mt-5 space-y-3 border-t pt-4">
      <h3 id="earlier-applications" className="text-sm font-semibold">
        {t.earlier.title}
      </h3>
      <ul className="space-y-3">
        {items.map((a) => {
          const reached = steps.find((s) => s.key === a.reachedStepKey);
          const result = a.result ? t.earlier[a.result.outcome] : reached ? localized(reached.title, locale) : "";
          const school = a.school ?? "";
          const program = a.program ?? "";
          const text = t.earlier.line
            .replace("{school}", school)
            .replace("{program}", program)
            .replace("{result}", result)
            .replace("{date}", yangonDate(a.date, locale));
          return (
            <li key={a.checklistId} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
              <p className="min-w-0 flex-1 basis-40 text-sm text-muted-foreground wrap-anywhere">{text}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 rounded-full border-primary/60 px-3 text-sm text-primary-hover"
                onClick={(e) => onHistory([school, program].filter(Boolean).join(" · "), a.records, e.currentTarget)}
              >
                {t.buttons.history}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
