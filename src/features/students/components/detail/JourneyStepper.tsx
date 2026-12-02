"use client";
import { Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { stageKey, yangonDateDay } from "@/features/students/lib/detail-labels";
import {
  journeyStages,
  type JourneyStage,
} from "@/features/students/types/list";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { StatusBadgeKind } from "./StudentStatusBadge";

export type ConsultationState =
  { state: "notBooked" } | { state: "booked"; day: string } | { state: "done" };

export function JourneyStepper({
  stage,
  badge,
  consultation,
  selected,
  onSelect,
}: {
  stage: JourneyStage;
  selected: JourneyStage;
  onSelect: (stage: JourneyStage) => void;
  badge: StatusBadgeKind | null;
  consultation: ConsultationState;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const d = dictionary.detailLayout;
  const current = journeyStages.indexOf(stage);
  // The current stage's sub-label is the state the status badge shows.
  const currentLabel =
    stage === "consultation" && consultation.state === "booked"
      ? d.consultationBooked.replace(
          "{day}",
          yangonDateDay(consultation.day, locale),
        )
      : badge
        ? d.badge[badge]
        : null;
  return (
    <Card className="overflow-hidden">
      <CardContent className="overflow-x-auto px-3 py-3">
        <div
          role="tablist"
          aria-label={d.stepperLabel}
          className="grid min-w-4xl grid-cols-6 gap-1"
        >
          {journeyStages.map((item, index) => {
            const done = index < current;
            const now = index === current;
            const isSelected = item === selected;
            return (
              <button
                key={item}
                id={"student-stage-" + item}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-current={now ? "step" : undefined}
                aria-controls="student-stage-panel"
                tabIndex={isSelected ? 0 : -1}
                onClick={() => onSelect(item)}
                onKeyDown={(event) => {
                  const step =
                    event.key === "ArrowRight"
                      ? 1
                      : event.key === "ArrowLeft"
                        ? -1
                        : 0;
                  if (!step && event.key !== "Home" && event.key !== "End")
                    return;
                  event.preventDefault();
                  const n = journeyStages.length;
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? n - 1
                        : (index + step + n) % n;
                  onSelect(journeyStages[next]);
                  document
                    .getElementById("student-stage-" + journeyStages[next])
                    ?.focus();
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-start transition-colors hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected ? "border-primary" : "border-transparent",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                    done
                      ? "bg-emerald-700 text-white"
                      : now
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted-foreground text-card",
                  )}
                >
                  {done ? <Check className="size-4" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-sm leading-5",
                      now || isSelected
                        ? "font-bold"
                        : "font-medium text-muted-foreground",
                    )}
                  >
                    {t.stages[stageKey(item)]}
                  </span>
                  {now && currentLabel && (
                    <span className="block text-sm font-medium leading-5 text-primary-hover">
                      {currentLabel}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
