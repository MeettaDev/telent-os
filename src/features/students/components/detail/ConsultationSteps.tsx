"use client";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  yangonDateDay,
  yangonDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import type { OutcomeEntry } from "@/features/students/types/detail";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

type Props = {
  booking: { startsAt: string; mode: "office" | "online" } | null;
  /** "with <owner>" on the open booking's line. */
  ownerName: string | null;
  completed: {
    at: string;
    byName: string | null;
    startsAt: string;
    mode: "office" | "online";
  } | null;
  /** The latest completed outcome row of the completed booking. */
  outcome: OutcomeEntry | null;
  planSent: { version: number } | null;
  /** The journey's next check (Yangon day), shown on step 4 while the plan is due. */
  nextCheck: string | null;
  /** Both buttons pass their element so the opener can take focus back. */
  onReschedule: (opener: HTMLElement) => void;
  onViewNotes: (opener: HTMLElement) => void;
};

type StepState = "done" | "current" | "later";

// Design: green check when done, blue number for the first open step, grey number after it.
function Step({
  n,
  state,
  title,
  detail,
  action,
}: {
  n: number;
  state: StepState;
  title: string;
  detail: string;
  action?: { label: string; onClick: (opener: HTMLElement) => void };
}) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white",
          state === "done" && "bg-emerald-700",
          state === "current" && "bg-primary text-primary-foreground",
          state === "later" && "bg-muted-foreground/70",
        )}
      >
        {state === "done" ? <Check className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <p
          className={cn(
            "text-sm font-semibold leading-5",
            state === "later" && "text-muted-foreground",
          )}
        >
          {title}
        </p>
        {detail && (
          <p
            className={cn(
              "text-xs leading-5 wrap-anywhere",
              state === "current" ? "text-primary" : "text-muted-foreground",
            )}
          >
            {detail}
          </p>
        )}
      </div>
      {action && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 rounded-full border-primary/60 text-sm max-sm:ml-9"
          onClick={(event) => action.onClick(event.currentTarget)}
        >
          {action.label}
        </Button>
      )}
    </li>
  );
}

export function ConsultationSteps({
  booking,
  ownerName,
  completed,
  outcome: latestOutcome,
  planSent,
  nextCheck,
  onReschedule,
  onViewNotes,
}: Props) {
  const { dictionary, locale } = useLocale();
  const d = dictionary.detailLayout;
  const c = dictionary.consultationCard;
  // An open booking is a new call: the older call's outcome is not this step's.
  const outcome = booking ? null : latestOutcome;
  const time = (iso: string) => yangonTime(iso, locale);
  const day = (iso: string) => yangonDay(iso, locale);
  const modes = { online: d.steps.online, office: d.steps.office };
  const outcomes: Record<string, string> = dictionary.recordOutcome.outcomes;
  const routes: Record<string, string> = dictionary.universityWorkspace.routes;

  // The open booking's time, else the completed booking's time.
  const slot = booking ?? completed;
  const bookDetail = slot
    ? d.steps.bookDetail
        .replace("{day}", day(slot.startsAt))
        .replace("{time}", time(slot.startsAt))
        .replace("{mode}", modes[slot.mode])
    : d.steps.bookNone;
  // An open booking is the open call, even when an older booking was completed.
  const callDetail = booking
    ? [
        day(booking.startsAt),
        time(booking.startsAt),
        ownerName ? c.withOwner.replace("{name}", ownerName) : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : completed
      ? completed.byName
        ? c.callDone
            .replace("{date}", day(completed.at))
            .replace("{name}", completed.byName)
        : c.callDoneNoName.replace("{date}", day(completed.at))
      : d.steps.callNone;
  const outcomeLabel = outcome?.outcome
    ? (outcomes[outcome.outcome] ?? outcome.outcome)
    : "";
  const routeLabel = outcome?.routeId
    ? (routes[outcome.routeId] ?? outcome.routeId)
    : "";
  const recordDetail = outcome
    ? [outcomeLabel, routeLabel].filter(Boolean).join(" · ")
    : planSent
      ? c.notRecorded
      : "";
  const planDetail = planSent
    ? c.sent.replace("{version}", String(planSent.version))
    : outcome?.outcome === "ready_for_plan" && nextCheck
      ? c.due.replace("{date}", yangonDateDay(nextCheck, locale))
      : "";
  const steps = [
    { done: !!booking || !!completed, title: d.steps.book, detail: bookDetail },
    {
      done: !!completed && !booking,
      title: c.call,
      detail: callDetail,
      action:
        booking
          ? { label: c.reschedule, onClick: onReschedule }
          : undefined,
    },
    {
      done: !!outcome || !!planSent,
      title: c.record,
      detail: recordDetail,
      action: outcome
        ? { label: c.viewNotes, onClick: onViewNotes }
        : undefined,
    },
    { done: !!planSent, title: c.plan, detail: planDetail },
  ];
  // Only Ready for a plan makes the plan step current (user, 02 UAT 2026-12-03).
  const planDue = !outcome?.outcome || outcome.outcome === "ready_for_plan";
  const firstOpen = steps.findIndex(
    (step, index) => !step.done && (index < 3 || planDue),
  );
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{d.steps.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {steps.map((step, index) => (
            <Step
              key={step.title}
              n={index + 1}
              state={
                step.done
                  ? "done"
                  : index === firstOpen
                    ? "current"
                    : "later"
              }
              title={step.title}
              detail={step.detail}
              action={step.action}
            />
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
