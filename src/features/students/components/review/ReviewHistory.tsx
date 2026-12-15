"use client";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { localized } from "@/features/task-templates/labels";
import type {
  ReviewAttempt,
  ReviewDecision,
  ReviewStep,
} from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { fileSize, reviewTime } from "./format";

function Decision({
  decision,
  label,
  attempt,
  step,
}: {
  decision: ReviewDecision;
  label: string;
  attempt: ReviewAttempt;
  step: ReviewStep;
}) {
  const { dictionary, locale } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  const reasons = decision.reasons.map((id) =>
    id === "other"
      ? p.otherReason
      : localized(
          step.checks.find((check) => check.id === id)?.label ?? {
            en: id,
            mm: "",
          },
          locale,
        ),
  );
  return (
    <li className="space-y-2 rounded-xl bg-muted/60 p-4 text-sm leading-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge
          variant={
            decision.status === "approved" ? "success" : "warning"
          }
        >
          {label}
        </Badge>
        <span className="text-muted-foreground">
          {p.by
            .replace("{name}", decision.reviewer.name)
            .replace("{time}", reviewTime(decision.reviewedAt))}
        </span>
        {decision.carried && attempt.carriedFrom && (
          <span className="text-xs text-muted-foreground">
            {p.carried.replace("{n}", String(attempt.carriedFrom.attempt))}
          </span>
        )}
      </div>
      {reasons.length > 0 && (
        <p>
          <span className="font-semibold">{p.reasons}: </span>
          {reasons.join(" · ")}
        </p>
      )}
      {decision.feedback && (
        <p className="wrap-anywhere">
          <span className="font-semibold">{p.message}: </span>
          {decision.feedback}
        </p>
      )}
      {decision.staffNote && (
        <p className="wrap-anywhere">
          <span className="font-semibold">{p.note}: </span>
          {decision.staffNote}
        </p>
      )}
    </li>
  );
}

function AttemptBlock({
  attempt,
  step,
  readOnly,
}: {
  attempt: ReviewAttempt;
  step: ReviewStep;
  readOnly: boolean;
}) {
  const { dictionary } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  // Newest first. A change request that follows an approval is a reopen.
  // A replaced attempt shows its badge, not the replacement review (the server flags it).
  const shown = attempt.replaced
    ? attempt.reviews.filter((review) => !review.replacement)
    : attempt.reviews;
  const decisions = shown.map((decision, index) => ({
    decision,
    label:
      decision.status === "approved"
        ? p.decisionApproved
        : shown[index - 1]?.status === "approved"
          ? p.decisionReopened
          : p.decisionFix,
  }));
  return (
    <section className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold">
          {p.attemptHeading.replace("{n}", String(attempt.attempt))}
        </h3>
        <span className="text-xs text-muted-foreground">
          {p.sentAt.replace("{time}", reviewTime(attempt.submittedAt))}
        </span>
        {attempt.carriedFrom && (
          <Badge variant="secondary" className="text-xs">
            {p.carried.replace("{n}", String(attempt.carriedFrom.attempt))}
          </Badge>
        )}
        {/* 28.3: a staff upload, or a student send a staff upload replaced (never shown as Fix needed). */}
        {attempt.replaced ? (
          <Badge variant="secondary" className="text-xs">
            {p.replaced}
          </Badge>
        ) : attempt.submittedBy.role === "staff" ? (
          <Badge variant="success" className="text-xs">
            {p.uploadedByApproved.replace("{name}", () => attempt.submittedBy.name)}
          </Badge>
        ) : null}
      </div>
      {attempt.files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {attempt.files.map((file) => (
            <li key={file.id}>
              {file.url ? (
                <a
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                  <span className="max-w-48 truncate">{file.name}</span>
                  <span className="font-normal text-muted-foreground">
                    {fileSize(file.sizeBytes)}
                  </span>
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">
                  <span className="max-w-48 truncate">{file.name}</span> ·{" "}
                  {p.fileUnavailable}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {decisions.length === 0 ? (
        !attempt.replaced && (
          <p className="text-sm text-muted-foreground">{readOnly ? p.statusHandedIn : p.awaiting}</p>
        )
      ) : (
        <ul className="space-y-2">
          {decisions
            .slice()
            .reverse()
            .map(({ decision, label }) => (
              <Decision
                key={decision.id}
                decision={decision}
                label={label}
                attempt={attempt}
                step={step}
              />
            ))}
        </ul>
      )}
    </section>
  );
}

/** Every attempt, newest first, with its files and each decision. */
export function ReviewHistory({
  step,
  readOnly = false,
}: {
  step: ReviewStep;
  readOnly?: boolean;
}) {
  const { dictionary } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{p.historyTitle}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {step.attempts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{p.historyEmpty}</p>
        ) : (
          step.attempts.map((attempt) => (
            <AttemptBlock
              key={attempt.id}
              attempt={attempt}
              step={step}
              readOnly={readOnly}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}
