"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { yangonDate } from "@/features/students/lib/detail-labels";
import { useLocale } from "@/providers/locale-provider";
import { dateOnly, enteredByText } from "./format";
import {
  Field,
  Fields,
  GoalSection,
  ListBlock,
  ReviewLink,
  StepBadge,
  listItem,
} from "./parts";
import type { TopikGoals } from "./types";

export function TopikSection({
  topik,
  studentId,
}: {
  topik: TopikGoals;
  studentId: number;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const { target, step, session, held, registrations, scores, certificate } =
    topik;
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
    <GoalSection title={t.topikTitle}>
      <Fields>
        <Field label={t.target}>
          {target
            ? `${t.level.replace("{level}", String(target.level))} · ${source}`
            : t.noLevel}
        </Field>
        <Field label={t.status}>
          <StepBadge
            status={step?.status ?? "locked"}
            opensOn={step?.opensOn ? dateOnly(step.opensOn, locale) : null}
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
                    dateOnly(session.testDate, locale),
                  )}{" "}
                  ·{" "}
                  {t.scoreOn.replace(
                    "{date}",
                    dateOnly(session.scoreReleaseOn, locale),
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

      <ListBlock
        label={t.registrations}
        empty={registrations.length ? null : t.noRegistration}
      >
        {registrations.map((row) => (
          <li key={row.id} className={listItem}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 wrap-anywhere">
              <span className="font-semibold">
                {row.session
                  ? `${sessionName(row.session.label)} · ${dateOnly(row.session.testDate, locale)}`
                  : dictionary.topikCalendar.defaultName}
              </span>
              {row.retakeFollowed && <Badge variant="tint">{t.retake}</Badge>}
            </p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground wrap-anywhere">
              <span>{yangonDate(row.sentAt, locale)}</span>
              {enteredByText(row.enteredBy, t) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{enteredByText(row.enteredBy, t)}</span>
                </>
              )}
              {row.slip ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t.slipVersion.replace("{n}", String(row.slip.attempt))}
                  </span>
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

      <ListBlock label={t.scores} empty={scores.length ? null : t.noScore}>
        {scores.map((row) => (
          <li key={row.id} className={listItem}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5">
              <span className="font-semibold">
                {t.level.replace("{level}", String(row.level))}
                {row.totalScore !== null &&
                  ` · ${t.total.replace("{total}", String(row.totalScore))}`}
              </span>
              <Badge
                variant={
                  row.outcome === "target_level_reached" ? "success" : "warning"
                }
              >
                {row.outcome === "target_level_reached"
                  ? t.passed
                  : t.belowTarget}
              </Badge>
            </p>
            <p className="text-xs text-muted-foreground wrap-anywhere">
              {[
                yangonDate(row.recordedAt, locale),
                enteredByText(row.enteredBy, t),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ListBlock>

      <Field label={t.certificate} wide>
        <StepBadge status={certificate?.status ?? null} />
        <ReviewLink
          href={`/students/${studentId}/review/topik`}
          status={certificate?.status ?? null}
        />
      </Field>

      <Link
        href="/topik-calendar"
        className="inline-block text-sm font-semibold text-primary-hover underline-offset-2 hover:underline"
      >
        {t.calendarLink}
      </Link>
    </GoalSection>
  );
}
