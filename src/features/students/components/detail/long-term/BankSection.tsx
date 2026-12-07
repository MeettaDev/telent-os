"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { yangonDate } from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";
import { dateOnly, number } from "./format";
import { changeParts } from "./labels";
import {
  Field,
  Fields,
  GoalSection,
  ListBlock,
  ReviewLink,
  StepBadge,
  listItem,
  wrapBadge,
} from "./parts";
import type { BankGoals } from "./types";

const shown = 5;

export function BankSection({
  bank,
  studentId,
}: {
  bank: BankGoals;
  studentId: number;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const [all, setAll] = useState(false);
  const { target, latest, reports, holdBelowTarget, papers } = bank;
  const mmk = (amount: number) =>
    t.mmk.replace("{amount}", number(amount, locale));
  const owner = (value: string) =>
    Object.hasOwn(t.owners, value)
      ? t.owners[value as keyof typeof t.owners]
      : value;
  const targetText = !target
    ? t.noBankTarget
    : target.source === "none"
      ? t.noSavings
      : [
          t.krw.replace("{amount}", number(target.krw, locale)),
          target.mmk === null
            ? t.mmkRateNotSet
            : t.aboutMmk.replace("{mmk}", number(target.mmk, locale)),
          { program: t.fromProgram, route: t.fromRoute }[target.source],
        ].join(" · ");
  const rows = all ? reports : reports.slice(0, shown);
  return (
    <GoalSection title={t.bankTitle}>
      <Fields>
        <Field label={t.target} wide>
          {targetText}
        </Field>
        <Field label={t.latestReport} wide>
          {latest ? (
            <>
              <span>
                {mmk(latest.amountMmk)} · {owner(latest.owner)} ·{" "}
                {yangonDate(latest.reportedAt, locale)}
              </span>
              {latest.belowTarget && (
                <Badge variant="warning">{t.belowTarget}</Badge>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">{t.noReport}</span>
          )}
        </Field>
        {holdBelowTarget && (
          <Field label={t.status} wide>
            <Badge variant="warning">{t.holdBelowTarget}</Badge>
          </Field>
        )}
      </Fields>

      <ListBlock label={t.reports} empty={reports.length ? null : t.noReport}>
        {rows.map((row) => (
          <li key={row.id} className={listItem}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 wrap-anywhere">
              <span className="font-semibold">{mmk(row.amountMmk)}</span>
              {row.lowerThanLast && (
                <Badge variant="warning">{t.lowerThanLast}</Badge>
              )}
            </p>
            <p className="text-xs text-muted-foreground wrap-anywhere">
              {yangonDate(row.reportedAt, locale)} · {owner(row.owner)} ·{" "}
              {(() => {
                const c = changeParts(row.change);
                return c.kind === "first"
                  ? t.firstReport
                  : c.kind === "same"
                    ? t.noChange
                    : `${c.sign}${number(c.amount, locale)}`;
              })()}
            </p>
          </li>
        ))}
      </ListBlock>
      {reports.length > shown && !all && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-sm"
          onClick={() => setAll(true)}
        >
          {t.showAll}
        </Button>
      )}

      <Field label={t.papers} wide>
        {papers?.status === "completed" && papers.issuedOn ? (
          <Badge variant="success" className={wrapBadge}>
            {t.approvedIssued.replace(
              "{date}",
              dateOnly(papers.issuedOn, locale),
            )}
          </Badge>
        ) : (
          <StepBadge status={papers?.status ?? null} />
        )}
        <ReviewLink
          href={`/students/${studentId}/review/bank-balance`}
          status={papers?.status ?? null}
        />
      </Field>
    </GoalSection>
  );
}
