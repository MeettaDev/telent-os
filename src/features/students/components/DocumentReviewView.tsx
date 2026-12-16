"use client";
import { useEffect, useRef, useState } from "react";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import {
  isNotFoundError,
  useDocumentReview,
  type AttemptDocumentId,
} from "@/features/students/queries";
import type { ReviewAttempt } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { pillActionClass } from "./detail/ConsultationSteps";
import { UploadDialog, type ReviewUpload } from "./long-term/UploadDialog";
import { ReviewDecisionPanel } from "./review/ReviewDecisionPanel";
import { ReviewFiles } from "./review/ReviewFiles";
import { ReviewHistory } from "./review/ReviewHistory";
import { ReviewPapers } from "./review/ReviewPapers";
import { ReviewSide } from "./review/ReviewSide";
import { reviewDocName } from "./review/format";
import { reviewDocuments, type StaffItemDocumentId } from "@/features/students/review-documents";
import { localized } from "@/features/task-templates/labels";
import type { Locale } from "@/common/i18n/dictionaries";

const isOlderThan4Minutes = (updatedAt: number) =>
  Date.now() - updatedAt >= 4 * 60_000;

const gridClass =
  "grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-12 xl:grid-rows-[auto_1fr] xl:px-8";

function statusBadge(
  attempt: ReviewAttempt | undefined,
  stepStatus: string | undefined,
  readOnly: boolean,
  p: { statusChecking: string; statusHandedIn: string; statusFix: string; statusApproved: string; statusToSend: string },
) {
  // Completed with no attempt: carried over or recorded by staff.
  if (!attempt)
    return stepStatus === "completed"
      ? { label: p.statusApproved, variant: "success" as const }
      : { label: p.statusToSend, variant: "secondary" as const };
  if (attempt.status === "approved")
    return { label: p.statusApproved, variant: "success" as const };
  if (attempt.status === "changes_requested")
    return { label: p.statusFix, variant: "warning" as const };
  // A read-only page (embassy receipt) is never checked: the student handed it in.
  if (readOnly)
    return { label: p.statusHandedIn, variant: "secondary" as const };
  return { label: p.statusChecking, variant: "purple" as const };
}

/** The Passport, Photo and Application form review page: files, the student's ticked lines, the checks, the decision and every attempt's history. */
export function DocumentReviewView({
  studentId,
  page = "passport",
}: {
  studentId: string;
  page?: AttemptDocumentId | StaffItemDocumentId;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const p = t.review.passport;
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  const { data, error, isError, refetch, dataUpdatedAt } =
    useDocumentReview(id, page);
  // The notice belongs to the attempt state it was raised on: a different attempt or review count drops it.
  const [notice, setNotice] = useState<{ message: string; key: string } | null>(
    null,
  );
  const latestKey = useRef("");
  // 36.1: the dialog keeps the upload block read at click; a refetch while it is open changes nothing it sends.
  const [uploading, setUploading] = useState<ReviewUpload | null>(null);
  if (id === null || (isError && isNotFoundError(error))) notFound();

  const step = data?.step ?? null;
  // A staff-added upload has no registry name: its page is named by the step's own title.
  const nameIn = (language: Locale) =>
    page in reviewDocuments
      ? reviewDocName(language, reviewDocuments[page as AttemptDocumentId].nameKey)
      : step
        ? localized(step.title, language)
        : "";
  const docName = nameIn(locale);
  const attempt = step?.attempts[0];
  const name = data?.student.name;
  const attemptKey = attempt ? attempt.id + ":" + attempt.expectedSequence : "";
  useEffect(() => {
    latestKey.current = attemptKey;
  });
  const badge = statusBadge(attempt, step?.status, data?.decide === false, p);
  const shownNotice = notice?.key === attemptKey ? notice.message : "";
  // Signed links last 5 minutes: renew them first when the data is older than 4.
  const freshUrl = async (fileId: string, current: string) => {
    if (!isOlderThan4Minutes(dataUpdatedAt)) return current;
    const result = await refetch();
    return (
      result.data?.step?.attempts[0]?.files.find((file) => file.id === fileId)
        ?.url ?? current
    );
  };
  // Staff upload (36.1): the pill shows while the server says the step takes one (or why not); never on a read-only page.
  const upload = data?.upload ?? null;
  const uploadPill =
    data && data.decide && upload && (upload.canUpload || upload.refusal) ? (
      <Button
        type="button"
        variant="outline"
        className={cn(pillActionClass, "border-primary/60")}
        onClick={() => setUploading(upload)}
      >
        {dictionary.reviewUpload.button}
      </Button>
    ) : null;
  const withUpload = (badge: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {badge}
      {uploadPill}
    </div>
  );
  const header = (actions?: React.ReactNode) => (
    <WorkspacePageHeader
      title={docName ? t.review.title + " · " + docName : t.review.title}
      description={
        name ? name + (attempt ? " · " + p.attempt.replace("{n}", String(attempt.attempt)) : "") : undefined
      }
      back={
        name
          ? { href: "/students/" + id, label: name }
          : { href: "/students", label: t.breadcrumb }
      }
      breadcrumbs={[
        { label: t.breadcrumb, href: "/students" },
        ...(name ? [{ label: name, href: "/students/" + id }] : []),
        ...(docName ? [{ label: docName }] : []),
      ]}
      actions={actions}
    />
  );

  const uploadDialog =
    uploading && data ? (
      <UploadDialog
        kind="attempt"
        studentId={data.student.id}
        studentName={data.student.name}
        documentId={page}
        documentName={docName}
        upload={uploading}
        onClose={() => setUploading(null)}
      />
    ) : null;
  if (isError && !data)
    return (
      <main id="main-content">
        {header()}
        <div role="alert" className="px-4 py-12 text-center md:px-6 xl:px-8">
          <p className="text-sm text-muted-foreground">{p.loadError}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void refetch()}
          >
            {p.retry}
          </Button>
        </div>
      </main>
    );
  if (!data)
    return (
      <main id="main-content" aria-busy="true">
        <LoadingStatus />
        {header()}
        <div className={gridClass}>
          <SkeletonBlock className="h-96 rounded-2xl xl:col-span-7" />
          <SkeletonBlock className="h-96 rounded-2xl xl:col-span-5" />
        </div>
      </main>
    );
  if (!step)
    return (
      <main id="main-content">
        {header()}
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card>
            <CardContent className="py-10 text-center">
              <h2 className="text-base font-semibold">
                {p.noStep.replace("{doc}", docName)}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {p.noStepBody
                  .replace("{doc}", docName)
                  .replace("{name}", data.student.name)}
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  if (!attempt)
    return (
      <main id="main-content">
        {/* First child in both branches: the dialog keeps its place (and its state) when a refetch switches branch. */}
        {uploadDialog}
        {header(withUpload(<Badge variant={badge.variant}>{badge.label}</Badge>))}
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {(step.status === "completed"
                ? p.approvedNoAttempt
                : step.status === "locked"
                  ? p.locked
                  : p.waitingStudent
              )
                .replace("{doc}", docName)
                .replace("{name}", data.student.name)}
            </CardContent>
          </Card>
        </div>
      </main>
    );
  return (
    <main id="main-content">
      {uploadDialog}
      {header(withUpload(<Badge variant={badge.variant}>{badge.label}</Badge>))}
      {shownNotice && (
        <div className="px-4 pb-5 md:px-6 xl:px-8">
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive-tint p-4 text-sm text-destructive"
          >
            {shownNotice}
          </p>
        </div>
      )}
      <div className={gridClass}>
        <div className="min-w-0 xl:col-span-3">
          <ReviewPapers attempt={attempt} docName={docName} readOnly={!data.decide} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <ReviewFiles
            attempt={attempt}
            previous={step.attempts[1]}
            docName={docName}
            freshUrl={freshUrl}
          />
        </div>
        <div className="min-w-0 space-y-5 xl:col-span-4 xl:row-span-2">
          {data.decide && (
            <ReviewDecisionPanel
              key={attempt.id + ":" + attempt.expectedSequence}
              studentId={data.student.id}
              docName={nameIn}
              step={step}
              attempt={attempt}
              onNotice={(message) =>
                setNotice(message ? { message, key: latestKey.current } : null)
              }
            />
          )}
          <ReviewSide side={data.side} />
        </div>
        <div className="min-w-0 xl:col-span-5 xl:col-start-4">
          <ReviewHistory step={step} readOnly={!data.decide} />
        </div>
      </div>
    </main>
  );
}
