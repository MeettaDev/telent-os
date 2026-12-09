import {
  journeyStages,
  type JourneyStage,
} from "@/features/students/types/list";
import { cn } from "@/lib/utils";

/** Six segments: stages before the current one green, the current one blue, the rest grey. `label` is "Step n of 6". */
export function ProgressSteps({
  stage,
  label,
  className,
}: {
  stage: JourneyStage;
  label: string;
  className?: string;
}) {
  const current = journeyStages.indexOf(stage);
  return (
    <div className={cn("w-28", className)}>
      <div aria-hidden="true" className="grid grid-cols-6 gap-1">
        {journeyStages.map((item, index) => (
          <span
            key={item}
            className={cn(
              "h-1.5 rounded-full",
              index < current
                ? "bg-emerald-700 dark:bg-emerald-500"
                : index === current
                  ? "bg-primary"
                  : "bg-border",
            )}
          />
        ))}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{label}</p>
    </div>
  );
}
