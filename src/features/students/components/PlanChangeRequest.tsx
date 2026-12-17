"use client";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { pillActionClass } from "@/features/students/components/detail/ConsultationSteps";
import { cn } from "@/lib/utils";
import { yangonDate } from "@/features/students/lib/yangon-date";
import { LogChangeRequestDialog } from "@/features/students/components/booking-for-student/LogChangeRequestDialog";
import { DeclineChangeDialog } from "@/features/students/components/DeclineChangeDialog";
import type { PlanPage } from "@/features/students/types/plan";
import { useLocale } from "@/providers/locale-provider";

/** The pending change request above the plan form: what the student asked for, Decline, Prepare replacement. */
export function PlanChangeRequest({
  data,
  onPrepare,
}: {
  data: PlanPage;
  onPrepare: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.planChange;
  const [declining, setDeclining] = useState(false);
  const [logging, setLogging] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const logTrigger = useRef<HTMLButtonElement>(null);
  const request = data.changeRequest;
  const plan = data.plan;
  // A request appeared (the student's, another staff member's): the Log dialog is gone and must not reopen after a later decline.
  if (request && logging) setLogging(false);
  // 36.5: staff log a change the student asked for outside the app, on a sent or confirmed plan with nothing pending.
  if (!request) {
    if (!plan || !data.student.journeyId || plan.status === "draft") return null;
    const b = dictionary.bookingForStudent;
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button ref={logTrigger} type="button" size="sm" variant="outline" className={cn(pillActionClass, "border-primary/60 text-primary-hover")} onClick={() => setLogging(true)}>
          {b.buttons.logChange}
        </Button>
        <span className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground wrap-anywhere">{b.log.hint}</span>
        {logging && (
          <LogChangeRequestDialog
            studentId={data.student.id}
            studentName={data.student.name}
            target={{ planVersion: plan.version, backups: plan.backups }}
            onClose={() => setLogging(false)}
            returnFocus={() => logTrigger.current?.focus()}
          />
        )}
      </div>
    );
  }
  const sent = yangonDate(request.requestedAt, locale, true);
  return (
    <section
      aria-labelledby="plan-change-title"
      className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-foreground dark:border-amber-800 dark:bg-amber-950/40"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="plan-change-title" className="text-base font-semibold">
          {t.title}
        </h2>
        <Badge variant="warning">{t.categories[request.category]}</Badge>
        {request.loggedBy && <Badge variant="secondary">{dictionary.bookingForStudent.log.loggedBy}</Badge>}
        <span className="text-xs text-muted-foreground">
          {t.onVersion.replace("{version}", String(request.sourcePlanVersion))}
          {" · "}
          {t.sentAt.replace("{date}", sent)}
        </span>
      </div>
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-xs font-semibold text-muted-foreground">
            {t.message}
          </dt>
          <dd className="mt-1 whitespace-pre-wrap break-words">
            {request.message}
          </dd>
        </div>
        {request.requestedOptionLabel && (
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">
              {t.backup}
            </dt>
            <dd className="mt-1 break-words font-semibold">
              {request.requestedOptionLabel}
            </dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap gap-3">
        <Button
          ref={trigger}
          type="button"
          size="sm"
          variant="outline"
          className="text-sm"
          onClick={() => setDeclining(true)}
        >
          {t.decline}
        </Button>
        <Button type="button" size="sm" className="text-sm" onClick={onPrepare}>
          {t.prepare}
        </Button>
      </div>
      {declining && (
        <DeclineChangeDialog
          studentId={data.student.id}
          studentName={data.student.name}
          requestId={request.id}
          loggedBy={request.loggedBy}
          onClose={() => setDeclining(false)}
          returnFocus={() => trigger.current?.focus()}
        />
      )}
    </section>
  );
}
