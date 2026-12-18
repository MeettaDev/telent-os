"use client";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { localized } from "@/features/task-templates/labels";
import type { ReviewAttempt, PaperStep } from "@/features/students/types/review";
import { sideTitle } from "./PaperFiles";
import { useLocale } from "@/providers/locale-provider";
import { fileSize, reviewTime } from "../review/format";

function PaperBlock({
  attempt,
  code,
  step,
}: {
  attempt: ReviewAttempt;
  code: string;
  step: PaperStep;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.passport;
  const l = t.legalized;
  const paper = step.papers.find((item) => item.code === code);
  const files = attempt.files.filter((file) => file.paperCode === code);
  // A replaced send's replacement review is flagged by the server; the attempt badge says it instead.
  const reviews = attempt.reviews.filter((review) => review.paperCode === code && !review.replacement);
  return (
    <li className="space-y-2 rounded-xl bg-muted/60 p-4 text-sm leading-5">
      <p className="font-semibold wrap-anywhere">
        {paper ? localized(paper.title, locale) : code}
      </p>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((file) => {
            const side = file.side && paper ? sideTitle(paper, file.side, l, locale) : null;
            return (
            <li key={file.id}>
              {file.url ? (
                <a
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                  {side && <span className="whitespace-nowrap">{side} ·</span>}
                  <span className="max-w-40 truncate">{file.name}</span>
                  <span className="whitespace-nowrap font-normal text-muted-foreground">
                    {fileSize(file.sizeBytes)}
                  </span>
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">
                  <span className="max-w-40 truncate">{file.name}</span> ·{" "}
                  {p.fileUnavailable}
                </span>
              )}
            </li>
            );
          })}
        </ul>
      )}
      {reviews.length === 0 ? (
        !attempt.replaced && <p className="text-muted-foreground">{p.awaiting}</p>
      ) : (
        reviews
          .map((review, index) => {
            const label =
              review.status === "approved"
                ? l.decisionApproved
                : reviews[index - 1]?.status === "approved"
                  ? l.decisionReopened
                  : l.decisionFix;
            // The paper's own list first, then the stage's; an id in neither is dropped, never printed raw.
            const known = [...(paper?.checks ?? []), ...step.checks];
            const reasons = review.reasons.flatMap((id) => {
              if (id === "other") return [p.otherReason];
              const check = known.find((c) => c.id === id);
              return check ? [localized(check.label, locale)] : [];
            });
            return (
              <div key={review.id} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Badge
                    variant={review.status === "approved" ? "success" : "warning"}
                  >
                    {label}
                  </Badge>
                  <span className="text-muted-foreground">
                    {p.by
                      .replace("{name}", review.reviewer.name)
                      .replace("{time}", reviewTime(review.reviewedAt))}
                  </span>
                </div>
                {reasons.length > 0 && (
                  <p>
                    <span className="font-semibold">{p.reasons}: </span>
                    {reasons.join(" · ")}
                  </p>
                )}
                {review.feedback && (
                  <p className="wrap-anywhere">
                    <span className="font-semibold">{p.message}: </span>
                    {review.feedback}
                  </p>
                )}
                {review.staffNote && (
                  <p className="wrap-anywhere">
                    <span className="font-semibold">{p.note}: </span>
                    {review.staffNote}
                  </p>
                )}
              </div>
            );
          })
          .reverse()
      )}
    </li>
  );
}

/** Every attempt, newest first, with its papers, their files and each paper decision. */
export function LegalizedHistory({ step }: { step: PaperStep }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.passport;
  const l = t.legalized;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{l.historyTitle}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {step.attempts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{l.historyEmpty}</p>
        ) : (
          step.attempts.map((attempt) => (
            <section
              key={attempt.id}
              className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-sm font-bold">
                  {p.attemptHeading.replace("{n}", String(attempt.attempt))}
                </h3>
                <span className="text-xs text-muted-foreground">
                  {p.sentAt.replace("{time}", reviewTime(attempt.submittedAt))}
                  {" · "}
                  {attempt.papers.length === 1
                    ? l.papersSentOne
                    : l.papersSent.replace("{n}", String(attempt.papers.length))}
                </span>
                {attempt.carriedFrom && (
                  <Badge variant="secondary" className="text-xs">
                    {p.carried.replace("{n}", String(attempt.carriedFrom.attempt))}
                  </Badge>
                )}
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
              <ul className="space-y-2">
                {attempt.papers.map((code) => (
                  <PaperBlock key={code} attempt={attempt} code={code} step={step} />
                ))}
              </ul>
            </section>
          ))
        )}
      </CardContent>
    </Card>
  );
}
