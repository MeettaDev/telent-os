"use client";
import { useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { localized } from "@/features/task-templates/labels";
import type { ReviewAttempt, ReviewPaper, PaperStep } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { ReviewFixDialog } from "../ReviewFixDialog";
import { orangeOutlineButton } from "../review/styles";
import { latestReview } from "./paperState";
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
  onNotice,
}: {
  studentId: number;
  step: PaperStep;
  paper: ReviewPaper;
  /** The attempt the paper is decided on; undefined when the paper hasn't been sent. */
  attempt: ReviewAttempt | undefined;
  onNotice: (message: string) => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.legalized;
  const name = localized(paper.title, locale);
  const [staffNote, setStaffNote] = useState("");
  const [dialog, setDialog] = useState<"fix" | "newCopy" | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState(false);
  const [error, setError] = useState("");
  const { decide, pending } = usePaperDecision(onNotice, name);
  const target = paper.target;
  const open = attempt?.status === "submitted";
  const canReopen =
    !open && paper.status === "approved" && step.status !== "completed";
  const last = latestReview(attempt, paper.code);
  const base = target && {
    studentId,
    submissionId: target.submissionId,
    paperId: paper.id,
    expectedPaperCount: target.expectedPaperCount,
    staffNote: staffNote.trim() || undefined,
  };

  async function approve() {
    if (!base) return;
    setError(
      (await decide(
        { ...base, intent: "decide", decision: "approved", reasons: [] },
        "approved",
      )) ?? "",
    );
  }

  const status = !target ? (
    <p className="text-sm text-muted-foreground">{p.paperNotSentBody}</p>
  ) : open ? null : paper.status === "approved" ? (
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
      <Card>
        <CardHeader>
          <CardTitle>{p.checksTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{p.checksHint}</p>
          <ul className="list-disc space-y-2 ps-5 text-sm leading-5">
            {step.checks.map((check) => (
              <li key={check.id} className="wrap-anywhere">
                {localized(check.label, locale)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{p.decisionTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {open && base && (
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
                onClick={approve}
              >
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
      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => !next && !pending && setDialog(null)}
      >
        {dialog && base && (
          <ReviewFixDialog
            mode={dialog}
            scope="paper"
            docName={(language) => localized(paper.title, language)}
            checks={step.checks}
            selected={picked}
            onSelectedChange={setPicked}
            other={other}
            onOtherChange={setOther}
            hasStaffNote={Boolean(staffNote.trim())}
            pending={pending}
            onCancel={() => setDialog(null)}
            onSend={async (feedback) => {
              const message = await decide(
                {
                  ...base,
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
