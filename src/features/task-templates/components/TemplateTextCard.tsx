"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useLocale } from "@/providers/locale-provider";
import { TemplateText } from "./TemplateText";
import type { Text } from "../schemas";

/** A task's or step's description and guidance points; `null` data draws the skeleton. */
export function TemplateTextCard({
  content,
}: {
  content: { description: Text | null; guidance: Text[] } | null;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.labels;
  return (
    <Card className="min-w-0">
      <CardHeader className="min-h-12 pb-2">
        <CardTitle>{t.about}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        {!content ? (
          <div className="space-y-3">
            <SkeletonBlock className="h-5 w-full" />
            <SkeletonBlock className="h-5 w-4/5" />
            <SkeletonBlock className="h-5 w-3/5" />
          </div>
        ) : (
          <>
            <p className="whitespace-pre-line text-sm leading-6 wrap-anywhere">
              {content.description ? (
                <TemplateText text={content.description} />
              ) : (
                <span className="text-muted-foreground">{t.noDescription}</span>
              )}
            </p>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t.guidance}
              </h3>
              {content.guidance.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  {t.noGuidance}
                </p>
              ) : (
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 marker:text-muted-foreground">
                  {content.guidance.map((g, i) => (
                    <li key={i} className="wrap-anywhere">
                      {<TemplateText text={g} />}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
