"use client";
import { Card, CardContent } from "@/components/ui/card";
import { StageGlyph, useStageName } from "@/features/students/hooks/useStageName";
import { yangonDateDay } from "@/features/students/lib/detail-labels";
import type { StageInfo } from "@/shared/checklist/status";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { StatusBadgeKind } from "./StudentStatusBadge";

export type ConsultationState =
  { state: "notBooked" } | { state: "booked"; day: string } | { state: "done" };

export function JourneyStepper({
  stage,
  stages,
  badge,
  consultation,
  consultationDoneAt,
  dueByStage,
  selected,
  onSelect,
}: {
  stage: string;
  /** The active checklist's stages in order (35.5), staff stages with their title and icon. */
  stages: StageInfo[];
  selected: string;
  onSelect: (stage: string) => void;
  badge: StatusBadgeKind | null;
  consultation: ConsultationState;
  /** The completed consultation's instant, if any. */
  consultationDoneAt: string | null;
  /** Each stage's latest task due date (ISO), from the checklist. */
  dueByStage: Partial<Record<string, string>>;
}) {
  const { dictionary } = useLocale();
  const stageName = useStageName(stages);
  const order = stages.map((item) => item.key);
  const d = dictionary.detailLayout;
  const current = order.indexOf(stage);
  // The current stage's sub-label is the state the status badge shows.
  const currentLabel =
    stage === "consultation" && consultation.state === "booked"
      ? d.consultationBooked.replace(
          "{day}",
          yangonDateDay(consultation.day),
        )
      : badge
        ? d.badge[badge]
        : null;
  const dayOnly = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Yangon",
    }).format(new Date(iso));
  return (
    <Card className="overflow-hidden sm:rounded-full">
      <CardContent className="overflow-x-auto px-2 py-1.5 sm:px-2.5 sm:py-2">
        <div
          role="tablist"
          aria-label={d.stepperLabel}
          className="grid gap-1"
          style={{
            gridTemplateColumns: `repeat(${order.length}, minmax(0, 1fr))`,
            minWidth: `${order.length * 9}rem`,
          }}
        >
          {order.map((item, index) => {
            const done = index < current;
            const now = index === current;
            const isSelected = item === selected;
            const date =
              item === "consultation"
                ? consultationDoneAt && dayOnly(consultationDoneAt)
                : dueByStage[item] &&
                  d.by.replace("{date}", dayOnly(dueByStage[item]));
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
                  const n = order.length;
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? n - 1
                        : (index + step + n) % n;
                  onSelect(order[next]);
                  document
                    .getElementById("student-stage-" + order[next])
                    ?.focus();
                }}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2 py-1.5 text-start sm:px-2.5 sm:py-2 transition-colors hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected ? "border-primary bg-primary-tint/40" : "border-border",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    done
                      ? "bg-emerald-700 text-white"
                      : now
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted-foreground text-card",
                  )}
                >
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-xs leading-4 sm:text-[13px] sm:leading-5",
                      now || isSelected
                        ? "font-bold"
                        : "font-medium text-muted-foreground",
                    )}
                  >
                    <span className="flex items-start gap-1.5">
                      <StageGlyph stages={stages} stage={item} className="mt-0.5 size-3.5 shrink-0" />
                      <span className="min-w-0">{stageName(item)}</span>
                    </span>
                  </span>
                  {now && currentLabel && !date && (
                    <span className="block text-xs font-medium leading-4 text-primary-hover">
                      {currentLabel}
                    </span>
                  )}
                  {date && (
                    <span
                      className={cn(
                        "block text-xs leading-4",
                        done
                          ? "text-emerald-700 dark:text-emerald-300"
                          : now
                            ? "text-primary-hover"
                            : "text-muted-foreground",
                      )}
                    >
                      {date}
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
