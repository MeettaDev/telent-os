"use client";

import { useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmForStudentDialog } from "@/features/students/components/ConfirmForStudentDialog";
import { yangonDate } from "@/features/students/lib/yangon-date";
import type { PlanPage } from "@/features/students/types/plan";
import { useLocale } from "@/providers/locale-provider";

/** Confirm for student on a sent plan; once confirmed, who confirmed it and when. */
export function PlanConfirmBar({
  part,
  data,
  locked,
  dirty,
}: {
  /** The header button (and its dialog) or the status/hint line above the form. */
  part: "actions" | "notes";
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
    if (part === "actions") return null;
    const date = yangonDate(plan.confirmedAt, locale);
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
      >
        <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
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
  if (part === "notes")
    return hint ? (
      <p id="plan-confirm-hint" className="text-sm text-muted-foreground">
        {hint}
      </p>
    ) : null;
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        size="sm"
        variant="outline"
        className="rounded-full px-4 text-sm"
        disabled={changePending || dirty}
        aria-describedby={hint ? "plan-confirm-hint" : undefined}
        onClick={() => setOpen(true)}
      >
        {c.button}
      </Button>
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
    </>
  );
}
