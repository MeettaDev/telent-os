"use client";
import { Card, CardContent } from "@/components/ui/card";
import {
  journeyStages,
  type JourneyStage,
} from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";

// The database calls the last stage "study"; the dictionary says "career".
const dictionaryKey = (stage: JourneyStage) =>
  stage === "study" ? "career" : stage;

export function JourneyProgress({ stage }: { stage: JourneyStage }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const active = journeyStages.indexOf(stage) + 1;
  return (
    <Card className="overflow-hidden">
      <CardContent className="overflow-x-auto px-4 py-3.5 lg:px-5">
        <ol
          aria-label={t.journeyLabel.replace("{step}", String(active))}
          className="grid min-w-4xl grid-cols-6 gap-2"
        >
          {journeyStages.map((stage, index) => (
            <li
              key={index}
              aria-current={index === active - 1 ? "step" : undefined}
            >
              <div
                className={cn(
                  "mb-2 h-1.5 rounded-full",
                  index < active - 1
                    ? "bg-emerald-700"
                    : index === active - 1
                      ? "bg-primary"
                      : "bg-border",
                )}
              />
              <p
                className={cn(
                  "text-sm font-semibold leading-5",
                  index >= active && "text-muted-foreground",
                )}
              >
                {index + 1} {t.stages[dictionaryKey(stage)]}
              </p>
              <p
                className={cn(
                  "mt-1 min-h-5 text-xs leading-5",
                  index < active - 1
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-primary-hover",
                )}
              >
                {index < active - 1
                  ? dictionary.students.detailStageDone
                  : index === active - 1
                    ? dictionary.students.detailStageNow
                    : ""}
              </p>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
