import { journeyStages } from "@/features/students/types/list";
import { cn } from "@/lib/utils";

/** One segment per stage of the student's checklist (`order`, null = the six built-ins): before the current one green, the current one blue, the rest grey. `label` is "Step n of m". */
export function ProgressSteps({
  stage,
  order,
  label,
  className,
}: {
  stage: string;
  order: readonly string[] | null;
  label: string;
  className?: string;
}) {
  const stages = order ?? journeyStages;
  const current = stages.indexOf(stage);
  return (
    <div className={cn("w-28", className)}>
      <div
        aria-hidden="true"
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
      >
        {stages.map((item, index) => (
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
