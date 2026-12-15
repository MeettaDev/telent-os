"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { RegistrationsList, ScoresList } from "@/features/students/components/long-term/GoalLists";
import { useLocale } from "@/providers/locale-provider";
import { dateOnly } from "./format";
import {
  Field,
  Fields,
  GoalSection,
  ReviewLink,
  StepBadge,
} from "./parts";
import type { TopikGoals } from "./types";

/** Target, status and session: the card's and the detail page's facts block. */
export function TopikFacts({ topik }: { topik: TopikGoals }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const { target, step, session, held } = topik;
  const source =
    target &&
    {
      plan: t.fromPlan,
      program: t.fromProgram,
      route: t.fromRoute,
    }[target.source];
  const sessionName = (label: string | null) =>
    label || dictionary.topikCalendar.defaultName;
  return (
      <Fields>
        <Field label={t.target}>
          {target
            ? `${t.level.replace("{level}", String(target.level))} · ${source}`
            : t.noLevel}
        </Field>
        <Field label={t.status}>
          <StepBadge
            status={step?.status ?? "locked"}
            opensOn={step?.opensOn ? dateOnly(step.opensOn) : null}
          />
          {held && (
            <Badge variant="purple">
              {held.level === null
                ? t.certificateHeld
                : t.heldLevel.replace("{level}", String(held.level))}
            </Badge>
          )}
        </Field>
        {!held && (
          <Field label={t.session} wide>
            {session ? (
              <>
                <span>
                  {sessionName(session.label)} ·{" "}
                  {t.testOn.replace(
                    "{date}",
                    dateOnly(session.testDate),
                  )}{" "}
                  ·{" "}
                  {t.scoreOn.replace(
                    "{date}",
                    dateOnly(session.scoreReleaseOn),
                  )}
                </span>
                {session.retired && (
                  <Badge variant="secondary">{t.retired}</Badge>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">{t.noSession}</span>
            )}
          </Field>
        )}
      </Fields>
  );
}

export function TopikCertificate({
  topik,
  studentId,
}: {
  topik: TopikGoals;
  studentId: number;
}) {
  const t = useLocale().dictionary.studentWorkspace.goals;
  const { certificate } = topik;
  return (
      <Field label={t.certificate} wide>
        <StepBadge status={certificate?.status ?? null} />
        <ReviewLink
          href={`/students/${studentId}/review/topik`}
          status={certificate?.status ?? null}
        />
      </Field>
  );
}

export function TopikSection({
  topik,
  studentId,
}: {
  topik: TopikGoals;
  studentId: number;
}) {
  const t = useLocale().dictionary.studentWorkspace.goals;
  const { registrations, scores } = topik;
  return (
    <GoalSection
      title={t.topikTitle}
      href={`/students/${studentId}/long-term/topik`}
    >
      <TopikFacts topik={topik} />

      <RegistrationsList registrations={registrations} />
      <ScoresList scores={scores} />

      <TopikCertificate topik={topik} studentId={studentId} />

      <Link
        href="/topik-calendar"
        className="inline-block text-sm font-semibold text-primary-hover underline-offset-2 hover:underline"
      >
        {t.calendarLink}
      </Link>
    </GoalSection>
  );
}
