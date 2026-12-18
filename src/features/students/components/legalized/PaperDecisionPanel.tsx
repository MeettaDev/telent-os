"use client";
import { useState } from "react";
import Link from "next/link";
import { LoaderCircle, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { NotifyConfirmDialog } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import { localized } from "@/features/task-templates/labels";
import { fixReasonChecks, type ReviewAttempt, type ReviewPaper, type PaperStep } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { ReviewFixDialog } from "../ReviewFixDialog";
import { IssueDateDialog } from "../review/IssueDateDialog";
import { pillActionClass } from "../detail/ConsultationSteps";
import type { PaperUpload } from "../long-term/UploadDialog";
import { orangeOutlineButton } from "../review/styles";
import { latestReview, noUploadReason } from "./paperState";
import { usePaperDecision } from "./usePaperDecision";

/**
 * The stage's checks, the decision for the selected paper (Approve, Fix; a new copy once its attempt is closed
 * and the stage still open) and the staff-only note. Mount it with a key per paper and review count so a refetch starts it fresh.
 */
export function PaperDecisionPanel({
  studentId,
  step,
  paper,
  attempt,
  documentId,
  onNotice,
  onUpload,
}: {
  studentId: number;
  step: PaperStep;
  paper: ReviewPaper;
  /** The attempt the paper is decided on; undefined when the paper hasn't been sent. */
  attempt: ReviewAttempt | undefined;
  /** The review page's document id: the reason line is Visa-only. */
  documentId: string;
  onNotice: (message: string) => void;
  /** 36.3: opens the upload dialog with this paper's block (the view keeps it, so a refetch doesn't close it). */
  onUpload: (upload: PaperUpload) => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.legalized;
  const reuse = t.reuse;
  const sources = t.reuseSource;
  const name = localized(paper.title, locale);
  // L8: the paper's own list when it has one, else the stage's.
  const checks = fixReasonChecks(paper.checks, step.checks);
  const [staffNote, setStaffNote] = useState("");
  const [dialog, setDialog] = useState<"fix" | "newCopy" | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState(false);
  const [error, setError] = useState("");
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueError, setIssueError] = useState("");
  const [approveOpen, setApproveOpen] = useState(false);
  const [notifyApprove, setNotifyApprove] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const { decide, pending } = usePaperDecision(onNotice, name);
  const upload: PaperUpload | null = paper.upload ?? null;
  const uploadReason = noUploadReason(documentId, step.status, paper);
  // Set once Approve is saved so the buttons give way to the approved note before the page refetches.
  const [approvedNow, setApprovedNow] = useState(false);
  const target = paper.target;
  const open = attempt?.status === "submitted";
  const canReopen =
    !open &&
    !paper.reusedFrom &&
    paper.status === "approved" &&
    step.status !== "completed";
  const last = latestReview(attempt, paper.code);
  const base = target && {
    studentId,
    submissionId: target.submissionId,
    paperId: paper.id,
    expectedPaperCount: target.expectedPaperCount,
    staffNote: staffNote.trim() || undefined,
  };

  async function approve(issuedOn?: string, notifyStudent = false) {
    if (!base) return;
    const message =
      (await decide(
        {
          ...base,
          intent: "decide",
          decision: "approved",
          reasons: [],
          notifyStudent,
          ...(issuedOn ? { issuedOn } : {}),
        },
        "approved",
      )) ?? "";
    setApproveOpen(false);
    setNotifyApprove(false);
    if (!message) setApprovedNow(true);
    if (issuedOn) {
      // The date dialog shows the refusal under its field; it closes on success.
      setIssueError(message);
      if (!message) setIssueOpen(false);
    } else setError(message);
  }

  const reused = paper.reusedFrom;
  const status = reused ? (
    <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
      {reuse.approvedFrom.replace(
        "{source}",
        sources[reused.source],
      )}
      {reused.documentId && (
        <>
          {" · "}
          <Link
            href={`/students/${studentId}/review/${reused.documentId}`}
            className="underline underline-offset-2"
          >
            {reuse.openSource.replace(
              "{source}",
              sources[reused.source],
            )}
          </Link>
        </>
      )}
    </p>
  ) : !target ? (
    <p className="text-sm text-muted-foreground">{p.paperNotSentBody}</p>
  ) : open && !approvedNow ? null : paper.status === "approved" ? (
    <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
      {canReopen
        ? p.approvedBody
        : step.status === "completed"
          ? p.approvedClosed
          : p.approvedEarlier.replace("{n}", String(target.attempt))}
    </p>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      {p.fixBody}
    </p>
  );
  return (
    <div className="min-w-0 space-y-5">
      {checks.length > 0 && (
      <Card>
        <CardHeader>
          <CardTitle>{paper.checks.length > 0 ? p.paperChecksTitle : p.checksTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{p.checksHint}</p>
          <ul className="list-disc space-y-2 ps-5 text-sm leading-5">
            {checks.map((check) => (
              <li key={check.id} className="wrap-anywhere">
                {localized(check.label, locale)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      )}
      <Card>
        <CardHeader className={upload ? "flex-row flex-wrap items-center justify-between gap-2" : undefined}>
          <CardTitle>{p.decisionTitle}</CardTitle>
          {upload && (
            <Button
              type="button"
              variant="outline"
              className={cn(pillActionClass, "border-primary/60")}
              disabled={pending}
              onClick={() => onUpload(upload)}
            >
              {dictionary.paperUpload.button}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {uploadReason && (
            <p role="status" className="text-sm text-muted-foreground">
              {dictionary.paperUpload.noAnchor}
            </p>
          )}
          {open && !approvedNow && base && (
            <>
              {last && (
                <p role="status" className="text-xs text-muted-foreground">
                  {p.markedBy
                    .replace(
                      "{decision}",
                      last.status === "approved" ? p.decisionOk : p.decisionFix,
                    )
                    .replace("{name}", last.reviewer.name)}
                </p>
              )}
              <Button
                type="button"
                disabled={pending}
                className="h-auto min-h-10 w-full whitespace-normal rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold leading-5 text-white hover:bg-emerald-800"
                onClick={() => {
                  if (paper.issueDate) {
                    setIssueError("");
                    setIssueOpen(true);
                  } else setApproveOpen(true);
                }}
              >
                {pending && (
                  <LoaderCircle
                    aria-hidden="true"
                    className="animate-spin motion-reduce:animate-none"
                  />
                )}
                {p.approve}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                className={orangeOutlineButton}
                onClick={() => setDialog("fix")}
              >
                {p.askFix}
              </Button>
            </>
          )}
          {status}
          {canReopen && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              className={orangeOutlineButton}
              onClick={() => setDialog("newCopy")}
            >
              {p.reopen}
            </Button>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
      {target && (open || canReopen) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock aria-hidden="true" className="size-4" />
              {t.passport.staffNote}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <label
              htmlFor="staff-note"
              className="block text-xs text-muted-foreground"
            >
              {t.passport.staffNoteHint}
            </label>
            <Textarea
              id="staff-note"
              className="min-h-20 px-3 py-2 leading-5 sm:text-sm"
              maxLength={2000}
              value={staffNote}
              placeholder={t.passport.staffNotePlaceholder}
              disabled={pending}
              onChange={(event) => setStaffNote(event.target.value)}
            />
          </CardContent>
        </Card>
      )}
      {paper.issueDate && (
        <IssueDateDialog
          open={issueOpen}
          docName={name}
          allowed={paper.issueDate}
          pending={pending}
          error={issueError}
          onCancel={() => setIssueOpen(false)}
          onConfirm={(issuedOn, notify) => void approve(issuedOn, notify)}
        />
      )}
      <NotifyConfirmDialog
        cancelLabel={notifyCopy.cancelLabel}
        confirmLabel={notifyCopy.actions.approve}
        description={notifyCopy.description("approved")}
        isPending={pending}
        notify={notifyApprove}
        notifyHelper={notifyCopy.notifyHelper}
        notifyLabel={notifyCopy.notifyLabel}
        onConfirm={() => void approve(undefined, notifyApprove)}
        onNotifyChange={setNotifyApprove}
        onOpenChange={(next) => {
          if (!next && !pending) {
            setApproveOpen(false);
            setNotifyApprove(false);
          }
        }}
        open={approveOpen}
        pendingLabel={notifyCopy.pendingLabel}
        title={notifyCopy.title("approved")}
      />
      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => !next && !pending && setDialog(null)}
      >
        {dialog && base && (
          <ReviewFixDialog
            mode={dialog}
            scope="paper"
            docName={(language) => localized(paper.title, language)}
            checks={checks}
            selected={picked}
            onSelectedChange={setPicked}
            other={other}
            onOtherChange={setOther}
            hasStaffNote={Boolean(staffNote.trim())}
            pending={pending}
            onCancel={() => setDialog(null)}
            onSend={async (feedback, notifyStudent) => {
              const message = await decide(
                {
                  ...base,
                  notifyStudent,
                  intent: dialog === "newCopy" ? "reopen" : "decide",
                  decision: "changes_requested",
                  reasons: other ? [...picked, "other"] : picked,
                  feedback,
                },
                dialog === "fix" ? "fix" : "reopen",
              );
              if (!message) setDialog(null);
              return message;
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
