"use client";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { yangonDate } from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";
import { dateOnly, enteredByText, number } from "@/features/students/components/detail/long-term/format";
import { changeParts } from "@/features/students/components/detail/long-term/labels";
import { ListBlock, listItem } from "@/features/students/components/detail/long-term/parts";
import type { BankGoals, TopikGoals } from "@/features/students/components/detail/long-term/types";

/** The 09.3 lists, shared by the student page card and the 28.2 detail pages. */
export function RegistrationsList({
  registrations,
  hideTitle,
}: {
  registrations: TopikGoals["registrations"];
  hideTitle?: boolean;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const sessionName = (label: string | null) => label || dictionary.topikCalendar.defaultName;
  return (
    <ListBlock hideLabel={hideTitle} label={t.registrations} empty={registrations.length ? null : t.noRegistration}>
      {registrations.map((row) => (
        <li key={row.id} className={listItem}>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 wrap-anywhere">
            <span className="font-semibold">
              {row.session
                ? `${sessionName(row.session.label)} · ${dateOnly(row.session.testDate)}`
                : dictionary.topikCalendar.defaultName}
            </span>
            {row.retakeFollowed && <Badge variant="tint">{t.retake}</Badge>}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground wrap-anywhere">
            <span>{yangonDate(row.sentAt)}</span>
            {enteredByText(row.enteredBy, t) && (
              <>
                <span aria-hidden="true">·</span>
                <span>{enteredByText(row.enteredBy, t)}</span>
              </>
            )}
            {row.slip ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{t.slipVersion.replace("{n}", String(row.slip.attempt))}</span>
                {row.slip.files.map((file) =>
                  file.url ? (
                    <a
                      key={file.id}
                      href={file.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-primary-hover underline-offset-2 hover:underline"
                    >
                      {row.slip!.files.length > 1 ? file.name : t.view}
                    </a>
                  ) : null,
                )}
              </>
            ) : row.enteredBy.role === "staff" ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{t.addedByStaff}</span>
              </>
            ) : null}
          </p>
        </li>
      ))}
    </ListBlock>
  );
}

export function ScoresList({ scores, hideTitle }: { scores: TopikGoals["scores"]; hideTitle?: boolean }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  return (
    <ListBlock hideLabel={hideTitle} label={t.scores} empty={scores.length ? null : t.noScore}>
      {scores.map((row) => (
        <li key={row.id} className={listItem}>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5">
            <span className="font-semibold">
              {t.level.replace("{level}", String(row.level))}
              {row.totalScore !== null && ` · ${t.total.replace("{total}", String(row.totalScore))}`}
            </span>
            <Badge variant={row.outcome === "target_level_reached" ? "success" : "warning"}>
              {row.outcome === "target_level_reached" ? t.passed : t.belowTarget}
            </Badge>
          </p>
          <p className="text-xs text-muted-foreground wrap-anywhere">
            {[yangonDate(row.recordedAt), enteredByText(row.enteredBy, t)].filter(Boolean).join(" · ")}
          </p>
        </li>
      ))}
    </ListBlock>
  );
}

/** `action` renders at the end of a row (the page's Remove); the card passes none. */
export function ReportsList({
  rows,
  action,
  hideTitle,
}: {
  rows: BankGoals["reports"];
  hideTitle?: boolean;
  action?: (row: BankGoals["reports"][number]) => ReactNode;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const mmk = (amount: number) => t.mmk.replace("{amount}", number(amount, locale));
  const owner = (value: string) =>
    Object.hasOwn(t.owners, value) ? t.owners[value as keyof typeof t.owners] : value;
  return (
    <ListBlock hideLabel={hideTitle} label={t.reports} empty={rows.length ? null : t.noReport}>
      {rows.map((row) => {
        const c = changeParts(row.change);
        const by = enteredByText(row.enteredBy, t);
        return (
          <li key={row.id} className={listItem}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 wrap-anywhere">
                  <span className="font-semibold">{mmk(row.amountMmk)}</span>
                  {row.lowerThanLast && <Badge variant="warning">{t.lowerThanLast}</Badge>}
                </p>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {[
                    yangonDate(row.reportedAt),
                    owner(row.owner),
                    c.kind === "first" ? t.firstReport : c.kind === "same" ? t.noChange : `${c.sign}${number(c.amount, locale)}`,
                    by,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {action?.(row)}
            </div>
          </li>
        );
      })}
    </ListBlock>
  );
}
