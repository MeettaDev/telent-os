"use client";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { yangonDate } from "@/features/students/lib/yangon-date";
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
  const trigger = useRef<HTMLButtonElement>(null);
  const request = data.changeRequest;
  if (!request) return null;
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
          onClose={() => setDeclining(false)}
          returnFocus={() => trigger.current?.focus()}
        />
      )}
    </section>
  );
}
