"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  yangonDate,
  yangonDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import type {
  OutcomeEntry,
  StudentDetail,
} from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";
import { RecordOutcomeSheet } from "./RecordOutcomeSheet";

function OutcomeRow({ entry }: { entry: OutcomeEntry }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.outcomeNotes;
  const routeNames: Record<string, string> =
    dictionary.universityWorkspace.routes;
  const outcomes: Record<string, string> = dictionary.recordOutcome.outcomes;
  const stamp = (iso: string) =>
    yangonDay(iso, locale) + " · " + yangonTime(iso, locale);
  const fields: [string, string][] = [];
  if (entry.outcome)
    fields.push([t.outcome, outcomes[entry.outcome] ?? entry.outcome]);
  if (entry.routeId)
    fields.push([t.program, routeNames[entry.routeId] ?? entry.routeId]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-base font-semibold">{t.results[entry.result]}</p>
        <p className="text-sm text-muted-foreground">
          {t.by
            .replace("{name}", entry.recordedByName)
            .replace("{time}", yangonDate(entry.recordedAt, locale) + " " + yangonTime(entry.recordedAt, locale))}
        </p>
      </div>
      {entry.previousStartsAt && entry.newStartsAt && (
        <p className="text-sm">
          {t.movedFromTo
            .replace("{from}", stamp(entry.previousStartsAt))
            .replace("{to}", stamp(entry.newStartsAt))}
        </p>
      )}
      {fields.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {fields.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {entry.result !== "moved" && (
        <div className="text-sm">
          <p className="text-muted-foreground">{t.notes}</p>
          <p className="whitespace-pre-wrap wrap-anywhere">
            {entry.notes ?? t.noNotes}
          </p>
        </div>
      )}
    </div>
  );
}

/** View notes: the latest outcome, earlier rows below, and Change outcome (a new row, nothing overwritten). */
export function OutcomeNotesSheet({
  student,
  open,
  onOpenChange,
  returnFocus,
}: {
  student: StudentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.outcomeNotes;
  const [changing, setChanging] = useState(false);
  const latest = student.latestOutcome;
  const earlier = student.outcomes.filter((entry) => entry.id !== latest?.id);
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:w-130"
          onCloseAutoFocus={(event) => {
            if (changing || !returnFocus) return;
            event.preventDefault();
            returnFocus();
          }}
        >
          <div className="shrink-0 space-y-1 px-5 pt-5 pb-3 sm:px-8 sm:pt-8">
            <SheetTitle className="pe-8 text-[28px] leading-8 font-bold tracking-tight">
              {t.title}
            </SheetTitle>
            <SheetDescription className="text-base text-muted-foreground">
              {student.name}
            </SheetDescription>
          </div>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-2 sm:px-8">
            {latest ? (
              <section aria-labelledby="outcome-latest" className="space-y-2">
                <h3
                  id="outcome-latest"
                  className="text-sm font-semibold text-muted-foreground"
                >
                  {t.latest}
                </h3>
                <div className="rounded-xl bg-primary-tint px-4 py-3">
                  <OutcomeRow entry={latest} />
                </div>
              </section>
            ) : (
              <p className="text-sm text-muted-foreground">{t.empty}</p>
            )}
            {earlier.length > 0 && (
              <section aria-labelledby="outcome-earlier" className="space-y-3">
                <h3
                  id="outcome-earlier"
                  className="text-sm font-semibold text-muted-foreground"
                >
                  {t.earlier}
                </h3>
                <ul className="divide-y">
                  {earlier.map((entry) => (
                    <li key={entry.id} className="py-3 first:pt-0">
                      <OutcomeRow entry={entry} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <div className="shrink-0 border-t px-5 py-4 sm:px-8">
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-full px-6"
                onClick={() => onOpenChange(false)}
              >
                {t.close}
              </Button>
              {latest && student.lastCompleted && (
                <Button
                  type="button"
                  className="h-11 rounded-full px-8"
                  onClick={() => {
                    setChanging(true);
                    onOpenChange(false);
                  }}
                >
                  {t.change}
                </Button>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <RecordOutcomeSheet
        student={student}
        mode="change"
        open={changing}
        onOpenChange={setChanging}
        returnFocus={returnFocus}
      />
    </>
  );
}
