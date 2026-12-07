"use client";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  yangonDate,
  yangonDateDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";
import type { Locale } from "@/common/i18n/dictionaries";
import type { ApplicationRecord } from "./application-types";

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Same format as the card's invoice line: KRW whole won, USD cents. */
function money(minor: unknown, currency: unknown, locale: Locale) {
  const usd = currency === "USD";
  return new Intl.NumberFormat(locale === "my" ? "my-MM" : "en-US", {
    style: "currency",
    currency: usd ? "USD" : "KRW",
  }).format(usd ? Number(minor) / 100 : Number(minor));
}

function HistoryRow({ record }: { record: ApplicationRecord }) {
  const { dictionary, locale } = useLocale();
  const app = dictionary.studentWorkspace.application;
  const t = app.history;
  const d = record.details;
  const day = (value: unknown) => (text(value) ? yangonDateDay(text(value), locale) : "");
  const fields: [string, string][] = [];
  switch (record.kind) {
    case "application_sent":
      fields.push([t.sentOn, day(d.sentOn)]);
      if (text(d.applicationNumber)) fields.push([t.number, text(d.applicationNumber)]);
      break;
    case "school_interview":
      fields.push([t.interviewOn, day(d.interviewOn)]);
      break;
    case "application_result":
      fields.push([
        t.result,
        record.outcome === "accepted" ? app.earlier.accepted : app.earlier.rejected,
      ]);
      fields.push([t.decidedOn, day(d.decidedOn)]);
      break;
    case "tuition_invoice":
      fields.push([t.amount, money(d.amountMinor, d.currency, locale)]);
      fields.push([t.payBy, day(d.payBy)]);
      break;
    case "admission_certificate":
      fields.push([t.receivedOn, day(d.receivedOn)]);
      break;
    case "practice_done":
      break;
  }
  const when =
    yangonDate(record.recordedAt, locale) + " " + yangonTime(record.recordedAt, locale);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-base font-semibold">{t.kinds[record.kind]}</p>
        <p className="text-sm text-muted-foreground">
          {record.recordedBy.name} · {when}
        </p>
      </div>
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
      <div className="text-sm">
        <p className="text-muted-foreground">{t.staffNote}</p>
        <p className="whitespace-pre-wrap wrap-anywhere">
          {record.staffNote ?? t.noNote}
        </p>
      </div>
      {record.files.length > 0 && (
        <div className="text-sm">
          <p className="text-muted-foreground">{t.file}</p>
          <ul>
            {record.files.map((file) => (
              <li key={file.id}>
                {file.url ? (
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-primary underline-offset-4 wrap-anywhere hover:underline"
                  >
                    {file.name}
                  </a>
                ) : (
                  <span className="text-muted-foreground wrap-anywhere">
                    {file.name} · {t.fileUnavailable}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * History (10.2, copy of OutcomeNotesSheet): every row of a step, newest first, with staff, time,
 * staff note and files. Read-only; also used by Earlier applications.
 */
export function ApplicationHistorySheet({
  open,
  onOpenChange,
  studentName,
  title,
  records,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentName: string;
  /** What the rows belong to: the step name, or the school of an earlier application. */
  title?: string | null;
  records: ApplicationRecord[];
  returnFocus?: () => void;
}) {
  const t = useLocale().dictionary.studentWorkspace.application.history;
  const sorted = [...records].sort(
    (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt) || (a.id < b.id ? 1 : -1),
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:w-130"
        onCloseAutoFocus={(event) => {
          if (!returnFocus) return;
          event.preventDefault();
          returnFocus();
        }}
      >
        <div className="shrink-0 space-y-1 px-5 pt-5 pb-3 sm:px-8 sm:pt-8">
          <SheetTitle className="pe-8 text-[28px] leading-8 font-bold tracking-tight">
            {t.title}
          </SheetTitle>
          <SheetDescription className="text-base text-muted-foreground">
            {title ? `${studentName} · ${title}` : studentName}
          </SheetDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2 sm:px-8">
          {sorted.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.empty}</p>
          ) : (
            <ul className="divide-y">
              {sorted.map((record, index) => (
                <li
                  key={record.id}
                  className={index === 0 ? "rounded-xl bg-primary-tint px-4 py-3" : "py-3"}
                >
                  <HistoryRow record={record} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="shrink-0 border-t px-5 py-4 sm:px-8">
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-full px-6 max-sm:w-full"
              onClick={() => onOpenChange(false)}
            >
              {t.close}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
