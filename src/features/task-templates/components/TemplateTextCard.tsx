"use client";

import { CircleCheck } from "lucide-react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useLocale } from "@/providers/locale-provider";
import { TemplateText } from "./TemplateText";
import type { Text } from "../schemas";

/** A task's or step's description and guidance points (inside the item dialog); `null` data draws the skeleton. */
export function TemplateTextCard({
  content,
}: {
  content: { description: Text | null; guidance: Text[] } | null;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.labels;
  return (
    <section className="space-y-4">
      {!content ? (
        <div className="space-y-3">
          <SkeletonBlock className="h-5 w-full" />
          <SkeletonBlock className="h-5 w-4/5" />
          <SkeletonBlock className="h-5 w-3/5" />
        </div>
      ) : (
        <>
          <div>
            <h3 className="text-base font-semibold">{t.about}</h3>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-foreground/90 wrap-anywhere">
              {content.description ? (
                <TemplateText text={content.description} />
              ) : (
                <span className="text-muted-foreground">{t.noDescription}</span>
              )}
            </p>
          </div>
          <div>
            <h3 className="text-base font-semibold">{t.guidance}</h3>
            {content.guidance.length === 0 ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                {t.noGuidance}
              </p>
            ) : (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {content.guidance.map((g, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm leading-5 wrap-anywhere"
                  >
                    <CircleCheck
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-primary-hover"
                    />
                    <span className="min-w-0">
                      <TemplateText text={g} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
