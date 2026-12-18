"use client";
import { useEffect, useRef, useState } from "react";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { localized } from "@/features/task-templates/labels";
import {
  isNotFoundError,
  useLegalizedReview,
  type PaperDocumentId,
} from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";
import type { LongTermUpload } from "@/features/students/types/long-term-goals";
import { reviewDocuments } from "@/features/students/review-documents";
import { reviewDocName } from "../review/format";
import { pillActionClass } from "../detail/ConsultationSteps";
import { UploadDialog, type PaperUpload } from "../long-term/UploadDialog";
import { LegalizedHistory } from "./LegalizedHistory";
import { PaperDecisionPanel } from "./PaperDecisionPanel";
import { PaperFiles } from "./PaperFiles";
import { PaperRail } from "./PaperRail";
import { ReviewSide } from "../review/ReviewSide";
import { StageSwitcher, stageVariant } from "./StageSwitcher";
import { firstPaper, previousUpload, targetAttempt } from "./paperState";

const gridClass =
  "grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-12 xl:grid-rows-[auto_1fr] xl:px-8";
const pad = "px-4 pb-10 md:px-6 xl:px-8";
const isOlderThan4Minutes = (updatedAt: number) =>
  Date.now() - updatedAt >= 4 * 60_000;

/** The Legalized papers review: stage switcher, the stage's papers, the selected paper's files, its decision and history. */
// Loading placeholders shaped like StageSwitcher, PaperRail, PaperFiles, PaperDecisionPanel and LegalizedHistory.
function StageTilesSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-2 px-4 pb-5 sm:grid-cols-2 md:px-6 xl:grid-cols-4 xl:px-8">
      {[0, 1, 2, 3].map((n) => (
        <div
          key={n}
          className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3"
        >
          <SkeletonBlock className="h-4 w-3/5" />
          <SkeletonBlock className="h-5 w-16 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function RailSkeleton() {
  return (
    <Card>
      <CardContent className="p-4">
        <SkeletonBlock className="mx-1 mb-4 h-3 w-2/3" />
        <SkeletonBlock className="h-10 sm:hidden" />
        <div className="hidden space-y-2 sm:block">
          {Array.from({ length: 6 }, (_, n) => (
            <div key={n} className="flex items-center gap-3 px-3 py-2.5">
              <SkeletonBlock className="size-6 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <SkeletonBlock className="h-4 w-4/5" />
                <SkeletonBlock className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function FilesSkeleton() {
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <SkeletonBlock className="h-5 w-1/2" />
          <SkeletonBlock className="h-9 w-24 rounded-full" />
        </div>
        <div className="rounded-2xl bg-slate-800 p-3 sm:p-4">
          <SkeletonBlock className="h-72 rounded-xl bg-slate-700" />
        </div>
      </CardContent>
    </Card>
  );
}

function DecisionSkeleton() {
  return (
    <>
      <Card>
        <CardHeader>
          <SkeletonBlock className="h-5 w-1/3" />
        </CardHeader>
        <CardContent className="space-y-3">
          <SkeletonBlock className="h-3 w-4/5" />
          {[0, 1, 2, 3].map((n) => (
            <SkeletonBlock key={n} className="h-4 w-11/12" />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <SkeletonBlock className="h-5 w-1/3" />
        </CardHeader>
        <CardContent className="space-y-3">
          <SkeletonBlock className="h-3 w-2/3" />
          <SkeletonBlock className="h-10 w-full rounded-full" />
          <SkeletonBlock className="h-10 w-full rounded-full" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <SkeletonBlock className="h-5 w-1/2" />
        </CardHeader>
        <CardContent className="space-y-2">
          <SkeletonBlock className="h-3 w-3/4" />
          <SkeletonBlock className="h-20 w-full" />
        </CardContent>
      </Card>
    </>
  );
}

function HistorySkeleton() {
  return (
    <Card>
      <CardHeader>
        <SkeletonBlock className="h-5 w-1/4" />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <SkeletonBlock className="h-4 w-20" />
          <SkeletonBlock className="h-3 w-1/3" />
        </div>
        {[0, 1].map((n) => (
          <SkeletonBlock key={n} className="h-14 w-full rounded-xl" />
        ))}
      </CardContent>
    </Card>
  );
}

export function LegalizedReviewView({
  studentId,
  stage,
  page,
}: {
  studentId: string;
  stage: string | null;
  /** The paper-scope review page: legalized-papers (four stages), bank-balance or visa-papers (one step each). */
  page: PaperDocumentId;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const p = t.review.passport;
  const l = t.review.legalized;
  const docName = reviewDocName(locale, reviewDocuments[page].nameKey);
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  // The shown stage is pinned on first load, so a decision that closes it doesn't jump to the next stage.
  const [pinned, setPinned] = useState(stage);
  const { data, error, isError, refetch, dataUpdatedAt } = useLegalizedReview(
    id,
    page,
    stage,
    pinned,
  );
  const [picked, setPicked] = useState<string | null>(null);
  // 36.3: the dialog keeps the block read at click (and the paper's name); a refetch while it is open changes nothing it sends.
  const [uploading, setUploading] = useState<
    { kind: "paper"; paperName: string; sideNames: (string | null)[]; stepKey: string; upload: PaperUpload } | { kind: "bank"; upload: LongTermUpload } | null
  >(null);
  // The notice belongs to the review state it was raised on: a different state drops it.
  const [notice, setNotice] = useState<{ message: string; key: string } | null>(
    null,
  );
  const latestKey = useRef("");
  if (id === null || (isError && isNotFoundError(error))) notFound();

  const step = data?.step ?? null;
  const name = data?.student.name;
  // 36.3: the Bank balance page header offers the 28.3 bank upload when the read says the task takes one.
  const bankUpload = data?.bankUpload ?? null;
  const bankPill = bankUpload ? (
    <Button
      type="button"
      variant="outline"
      className={cn(pillActionClass, "border-primary/60")}
      onClick={() => setUploading({ kind: "bank", upload: bankUpload })}
    >
      {dictionary.paperUpload.button}
    </Button>
  ) : null;
  const withBank = (badge: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {badge}
      {bankPill}
    </div>
  );
  const uploadDialog =
    uploading && data ? (
      uploading.kind === "bank" ? (
        <UploadDialog
          kind="bank"
          studentId={data.student.id}
          studentName={data.student.name}
          upload={uploading.upload}
          onClose={() => setUploading(null)}
        />
      ) : (
        <UploadDialog
          kind="paper"
          studentId={data.student.id}
          studentName={data.student.name}
          documentId={page as "legalized-papers" | "visa-papers"}
          stepKey={uploading.stepKey}
          paperName={uploading.paperName}
          sideNames={uploading.sideNames}
          upload={uploading.upload}
          onClose={() => setUploading(null)}
        />
      )
    ) : null;
  const stateKey = step
    ? step.status +
      step.attempts.map((a) => a.id + ":" + a.reviews.length).join()
    : "";
  useEffect(() => {
    latestKey.current = stateKey;
  });
  const shownKey = step?.key;
  if (!pinned && shownKey) setPinned(shownKey);
  useEffect(() => {
    if (stage || !pinned || (step && step.stageCount < 2)) return;
    window.history.replaceState(
      window.history.state,
      "",
      "?stage=" + encodeURIComponent(pinned),
    );
  }, [stage, pinned, step]);
  const shownNotice = notice?.key === stateKey ? notice.message : "";
  // Signed links last 5 minutes: renew them first when the data is older than 4.
  const freshUrl = async (fileId: string, current: string) => {
    if (!isOlderThan4Minutes(dataUpdatedAt)) return current;
    const result = await refetch();
    return (
      result.data?.step?.attempts
        .flatMap((a) => a.files)
        .find((file) => file.id === fileId)?.url ?? current
    );
  };
  const newest = step?.attempts[0];
  const paper = step
    ? (step.papers.find((item) => item.code === picked) ?? firstPaper(step))
    : undefined;
  // One-step documents (bank papers, visa papers) have no stage line and no switcher.
  const stageLine =
    step && step.stageCount > 1
      ? l.headerStage
          .replace("{stage}", localized(step.title, locale))
          .replace("{n}", String(step.stageIndex))
          .replace("{total}", String(step.stageCount))
      : "";
  const header = (actions?: React.ReactNode) => (
    <WorkspacePageHeader
      title={t.review.title + " · " + docName}
      description={
        name
          ? [
              name,
              stageLine,
              // Legalized sends each paper as its own attempt: the header names the selected paper's version.
              step && step.stageCount > 1
                ? paper && paper.versions > 0 && "v" + paper.versions
                : newest && p.attempt.replace("{n}", String(newest.attempt)),
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      back={
        name
          ? { href: "/students/" + id, label: name }
          : { href: "/students", label: t.breadcrumb }
      }
      breadcrumbs={[
        { label: t.breadcrumb, href: "/students" },
        ...(name ? [{ label: name, href: "/students/" + id }] : []),
        { label: docName },
      ]}
      actions={actions}
    />
  );
  const card = (title: string | null, body: string) => (
    <div className={pad}>
      <Card>
        <CardContent className="py-10 text-center">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          <p className="mt-1 text-sm text-muted-foreground">{body}</p>
        </CardContent>
      </Card>
    </div>
  );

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
        {page === "legalized-papers" && <StageTilesSkeleton />}
        <div className={gridClass}>
          <div className="min-w-0 xl:col-span-3">
            <RailSkeleton />
          </div>
          <div className="min-w-0 xl:col-span-5">
            <FilesSkeleton />
          </div>
          <div className="min-w-0 space-y-5 xl:col-span-4 xl:row-span-2">
            <DecisionSkeleton />
          </div>
          <div className="min-w-0 xl:col-span-5 xl:col-start-4">
            <HistorySkeleton />
          </div>
        </div>
      </main>
    );
  if (!step)
    return (
      <main id="main-content">
        {header()}
        {card(l.noStep, l.noStepBody.replace("{name}", data.student.name))}
      </main>
    );
  const badge = (
    <Badge variant={stageVariant[step.status]}>
      {l.stageStatus[step.status]}
    </Badge>
  );
  const switcher = (
    <StageSwitcher
      studentId={data.student.id}
      stages={data.stages}
      currentKey={step.key}
    />
  );
  // A stage with papers shows its rail even before anything is sent; a locked or carried stage has nothing to decide.
  if (
    !paper ||
    (!newest && (step.status === "locked" || step.status === "completed"))
  )
    return (
      <main id="main-content">
        {uploadDialog}
        {header(withBank(badge))}
        {switcher}
        {card(
          null,
          (step.status === "locked" ? l.locked : l.noAttempt).replace(
            "{name}",
            data.student.name,
          ),
        )}
      </main>
    );
  const attempt = targetAttempt(step, paper);
  const files = attempt?.files.filter((file) => file.paperCode === paper.code);
  const previous = previousUpload(step, paper);
  // Legalized papers go by their own versions (v1, v2…), not the stage's attempt numbers.
  const version = (a: { attempt: number }) =>
    step.stageCount > 1
      ? step.attempts.filter(
          (x) => x.papers.includes(paper.code) && x.attempt <= a.attempt,
        ).length
      : a.attempt;
  return (
    <main id="main-content">
      {uploadDialog}
      {header(withBank(badge))}
      {switcher}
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
          <PaperRail step={step} selected={paper.code} onSelect={setPicked} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <PaperFiles
            key={paper.code}
            paper={paper}
            current={
              attempt && files ? { attempt: version(attempt), files } : null
            }
            previous={
              previous
                ? { attempt: version(previous.attempt), files: previous.files }
                : null
            }
            freshUrl={freshUrl}
          />
        </div>
        <div className="min-w-0 space-y-5 xl:col-span-4 xl:row-span-2">
          <PaperDecisionPanel
            key={
              paper.id +
              ":" +
              (paper.target?.submissionId ?? "") +
              ":" +
              (paper.target?.expectedPaperCount ?? 0) +
              ":" +
              step.status
            }
            studentId={data.student.id}
            step={step}
            paper={paper}
            attempt={attempt}
            documentId={page}
            onNotice={(message) =>
              setNotice(message ? { message, key: latestKey.current } : null)
            }
            onUpload={(upload) =>
              setUploading({
                kind: "paper",
                paperName: localized(paper.title, locale),
                sideNames: paper.slots.map((slot) => {
                  const named = paper.sides.find((side) => side.id === slot)?.label;
                  return named ? localized(named, locale) : null;
                }),
                stepKey: step.key,
                upload,
              })
            }
          />
          <ReviewSide side={data.side} />
        </div>
        <div className="min-w-0 xl:col-span-5 xl:col-start-4">
          <LegalizedHistory step={step} />
        </div>
      </div>
    </main>
  );
}
