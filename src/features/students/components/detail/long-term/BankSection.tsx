"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { yangonDate } from "@/features/students/lib/detail-labels";
import { ReportsList } from "@/features/students/components/long-term/GoalLists";
import { useLocale } from "@/providers/locale-provider";
import { dateOnly, number } from "./format";
import {
  Field,
  Fields,
  GoalSection,
  ReviewLink,
  StepBadge,
  wrapBadge,
} from "./parts";
import type { BankGoals } from "./types";

const shown = 5;

export function BankFacts({ bank }: { bank: BankGoals }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const { target, latest, holdBelowTarget } = bank;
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
  return (
      <Fields>
        <Field label={t.target} wide>
          {targetText}
        </Field>
        <Field label={t.latestReport} wide>
          {latest ? (
            <>
              <span>
                {mmk(latest.amountMmk)} · {owner(latest.owner)} ·{" "}
                {yangonDate(latest.reportedAt)}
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
  );
}

export function BankPapers({
  bank,
  studentId,
}: {
  bank: BankGoals;
  studentId: number;
}) {
  const t = useLocale().dictionary.studentWorkspace.goals;
  const { papers } = bank;
  return (
      <Field label={t.papers} wide>
        {papers?.status === "completed" && papers.issuedOn ? (
          <Badge variant="success" className={wrapBadge}>
            {t.approvedIssued.replace(
              "{date}",
              dateOnly(papers.issuedOn),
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
  );
}

export function BankSection({
  bank,
  studentId,
}: {
  bank: BankGoals;
  studentId: number;
}) {
  const t = useLocale().dictionary.studentWorkspace.goals;
  const [all, setAll] = useState(false);
  const { reports } = bank;
  const rows = all ? reports : reports.slice(0, shown);
  return (
    <GoalSection
      title={t.bankTitle}
      href={`/students/${studentId}/long-term/bank-balance`}
    >
      <BankFacts bank={bank} />

      <ReportsList rows={rows} />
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

      <BankPapers bank={bank} studentId={studentId} />
    </GoalSection>
  );
}
