"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmForStudentDialog } from "@/features/students/components/ConfirmForStudentDialog";
import type { PlanPage } from "@/features/students/types/plan";
import { useLocale } from "@/providers/locale-provider";

/** Confirm for student on a sent plan; once confirmed, who confirmed it and when. */
export function PlanConfirmBar({
  data,
  locked,
  dirty,
}: {
  data: PlanPage;
  /** The editor's own read-only flag: the plan is not `sent`. */
  locked: boolean;
  /** The editor holds unsent edits on the sent plan. */
  dirty: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const c = dictionary.planConfirm;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { plan, student, changePending } = data;
  if (!plan) return null;

  if (plan.status === "confirmed" && plan.confirmedAt) {
    const date = new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Yangon",
    }).format(new Date(plan.confirmedAt));
    return (
      <p role="status" className="text-sm font-semibold">
        {c.status
          .replace("{name}", plan.confirmedByName ?? c.unknownName)
          .replace("{date}", date)
          .replace(
            "{how}",
            plan.confirmationMethod === "admin_confirmation"
              ? c.inPerson
              : c.inApp,
          )}
      </p>
    );
  }
  if (locked || !student.journeyId) return null;

  const hint = changePending ? c.changeHint : dirty ? c.dirtyHint : null;
  return (
    <div className="space-y-2">
      <Button
        ref={trigger}
        type="button"
        size="sm"
        variant="outline"
        className="text-sm"
        disabled={changePending || dirty}
        aria-describedby={hint ? "plan-confirm-hint" : undefined}
        onClick={() => setOpen(true)}
      >
        {c.button}
      </Button>
      {hint && (
        <p id="plan-confirm-hint" className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {open && (
        <ConfirmForStudentDialog
          key={plan.version}
          studentId={student.id}
          studentName={student.name}
          journeyId={student.journeyId}
          planVersion={plan.version}
          planLabel={c.target
            .replace("{version}", String(plan.version))
            .replace("{school}", plan.university)
            .replace("{program}", plan.program)}
          onClose={() => setOpen(false)}
          returnFocus={() => trigger.current?.focus()}
        />
      )}
    </div>
  );
}
