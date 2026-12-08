"use client";
import Link from "next/link";
import { Check } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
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
  /** The plan page, linked from step 4 while it is the current step. */
  planHref: string;
  /** The open booking's start time has passed: Mark as completed is enabled. */
  callStarted: boolean;
  /** Buttons pass their element so the opener can take focus back. */
  onReschedule: (opener: HTMLElement) => void;
  onMarkCompleted: (opener: HTMLElement) => void;
  /** Step 3 while current: Record outcome on the completed call. */
  onRecordOutcome: (opener: HTMLElement) => void;
  onViewNotes: (opener: HTMLElement) => void;
  /** 16.2: a deactivated student: Reschedule is hidden; recording a past call stays. */
  readOnly?: boolean;
};

type StepState = "done" | "current" | "later";
type StepAction = {
  label: string;
  primary?: boolean;
  /** Shown but not clickable yet; the hint says when it opens. */
  disabledHint?: string;
} & ({ onClick: (opener: HTMLElement) => void } | { href: string });

// One size for every step action and the student header's buttons.
export const pillActionClass =
  "h-auto min-h-9 max-w-full rounded-full px-4 py-1.5 text-sm whitespace-normal";

// Design: green check when done, blue number for the first open step, grey number after it.
function Step({
  n,
  state,
  title,
  detail,
  actions,
}: {
  n: number;
  state: StepState;
  title: string;
  detail: string;
  actions?: StepAction[];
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
      {actions && (
        <div className="flex min-w-0 flex-wrap gap-2 max-sm:ml-9 sm:justify-end">
          {actions.map((action) => {
            const className = cn(
              pillActionClass,
              !action.primary && "border-primary/60",
            );
            const variant = action.primary ? "default" : "outline";
            if ("href" in action)
              return (
                <Link
                  key={action.label}
                  href={action.href}
                  className={cn(buttonVariants({ variant, size: "sm" }), className)}
                >
                  {action.label}
                </Link>
              );
            const hint = action.disabledHint;
            return (
              <Button
                key={action.label}
                type="button"
                variant={variant}
                size="sm"
                className={cn(
                  className,
                  hint && "cursor-not-allowed opacity-50",
                )}
                aria-disabled={hint ? true : undefined}
                title={hint}
                aria-description={hint}
                onClick={(event) => {
                  if (!hint) action.onClick(event.currentTarget);
                }}
              >
                {action.label}
              </Button>
            );
          })}
        </div>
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
  planHref,
  callStarted,
  onReschedule,
  onMarkCompleted,
  onRecordOutcome,
  onViewNotes,
  readOnly = false,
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
  // Mark as completed shows on the open call; the server refuses it before the start time.
  const callActions: StepAction[] = [
    ...(readOnly ? [] : [{ label: c.reschedule, onClick: onReschedule }]),
    {
      label: c.markCompleted,
      onClick: onMarkCompleted,
      primary: true,
      disabledHint:
        booking && !callStarted
          ? c.markCompletedAt.replace("{time}", time(booking.startsAt))
          : undefined,
    },
  ];
  const steps: {
    done: boolean;
    title: string;
    detail: string;
    actions?: StepAction[];
  }[] = [
    { done: !!booking || !!completed, title: d.steps.book, detail: bookDetail },
    {
      done: !!completed && !booking,
      title: c.call,
      detail: callDetail,
      actions: booking ? callActions : undefined,
    },
    {
      done: !!outcome || !!planSent,
      title: c.record,
      detail: recordDetail,
      actions: outcome
        ? [{ label: c.viewNotes, onClick: onViewNotes }]
        : undefined,
    },
    { done: !!planSent, title: c.plan, detail: planDetail },
  ];
  // Only Ready for a plan makes the plan step current (user, 02 UAT 2026-12-03).
  const planDue = !outcome?.outcome || outcome.outcome === "ready_for_plan";
  const firstOpen = steps.findIndex(
    (step, index) => !step.done && (index < 3 || planDue),
  );
  if (firstOpen === 2)
    steps[2].actions = [
      { label: c.recordAction, onClick: onRecordOutcome, primary: true },
    ];
  if (firstOpen === 3 && !readOnly)
    steps[3].actions = [{ label: c.createPlan, href: planHref, primary: true }];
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
              actions={step.actions}
            />
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
