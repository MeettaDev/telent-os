"use client";
import { useState } from "react";
import { Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { NotifyConfirmDialog } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import { localized } from "@/features/task-templates/labels";
import {
  decisionIssue,
  type CheckValue,
  type ReviewAttempt,
  type ReviewStep,
} from "@/features/students/types/review";
import { cn } from "@/lib/utils";
import { reviewDate } from "./format";
import { useLocale } from "@/providers/locale-provider";
import { ReviewFixDialog } from "../ReviewFixDialog";
import { orangeOutlineButton } from "./styles";
import type { Locale } from "@/common/i18n/dictionaries";
import { useDecision } from "./useDecision";

/** The checks a form starts from: the attempt's last decision, so an approved Passport opens all OK. */
function startingChecks(attempt: ReviewAttempt) {
  const last = attempt.reviews[attempt.reviews.length - 1];
  return { ...(last?.checks ?? {}) } as Record<string, CheckValue>;
}

/**
 * The student's ticked lines, the checks, the staff-only note and the decision buttons for the latest
 * attempt. Mount it with a key per attempt and review count so a refetch starts it fresh.
 */
export function ReviewDecisionPanel({
  studentId,
  step,
  attempt,
  docName: nameIn,
  onNotice,
}: {
  studentId: number;
  /** The document's name in a language (a registry page's, or a staff-added step's title). */
  docName: (language: Locale) => string;
  step: ReviewStep;
  attempt: ReviewAttempt;
  onNotice: (message: string) => void;
}) {
  const { dictionary, locale } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  const t = dictionary.studentWorkspace.review;
  const [values, setValues] = useState(() => startingChecks(attempt));
  // No check lines (TOPIK certificate): Approve is open at once and a fix needs Other plus a message.
  const noChecks = step.checks.length === 0;
  const [other, setOther] = useState(noChecks);
  const [staffNote, setStaffNote] = useState("");
  const [dialog, setDialog] = useState<"fix" | "newCopy" | null>(null);
  const [error, setError] = useState("");
  const [approveOpen, setApproveOpen] = useState(false);
  const [notifyApprove, setNotifyApprove] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const docName = nameIn(locale);
  const { decide, pending } = useDecision(onNotice, docName, step.checks.length);
  const ids = step.checks.map((check) => check.id);
  const open = attempt.status === "submitted";
  const approved = attempt.status === "approved";
  // A new copy can be asked for only while the step is still completed.
  const canReopen = approved && step.status === "completed";
  const editable = open || approved;
  // The most recent message sent back, over every attempt.
  const lastSentBack = step.attempts
    .flatMap((item) => item.reviews)
    .filter((review) => review.status === "changes_requested" && review.feedback && !review.replacement)
    .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))[0];
  const base = {
    studentId,
    submissionId: attempt.id,
    expectedSequence: attempt.expectedSequence,
    staffNote,
  };
  const canApprove =
    open &&
    decisionIssue(
      { decision: "approved", checks: values, reasons: [], feedback: undefined },
      ids,
    ) ===
      null;

  async function approve() {
    setError("");
    const message = await decide(
        {
          ...base,
          decision: "approved",
          checks: values,
          reasons: [],
          notifyStudent: notifyApprove,
        },
        "approved",
      );
    setApproveOpen(false);
    setNotifyApprove(false);
    setError(message ?? "");
  }

  const chip = (selected: boolean) =>
    cn(
      "h-auto min-h-7 max-w-full whitespace-normal rounded-full border px-3 py-1 text-left text-xs leading-4",
      selected
        ? "border-orange-700 bg-transparent text-orange-700 hover:bg-orange-50 dark:text-orange-300 dark:hover:bg-orange-950/40"
        : "border-transparent bg-muted text-muted-foreground",
    );
  return (
    <div className="min-w-0 space-y-5">
      {!noChecks && (
      <Card>
        <CardHeader>
          <CardTitle>{p.checksTitle}</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          {step.checks.map((check) => {
            const label = localized(check.label, locale);
            const isTicked = attempt.acknowledgments.includes(check.id);
            return (
              <div
                key={check.id}
                className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-5 wrap-anywhere">{label}</p>
                  <p
                    className={cn(
                      "mt-0.5 flex items-center gap-1 text-xs",
                      isTicked
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-muted-foreground",
                    )}
                  >
                    {isTicked && (
                      <Check aria-hidden="true" className="size-3" />
                    )}
                    {isTicked ? p.ticked : p.notTicked}
                  </p>
                </div>
                <div
                  role="group"
                  aria-label={label}
                  className="flex shrink-0 rounded-xl bg-muted p-0.5"
                >
                  {(["ok", "fix"] as const).map((value) => (
                    <Button
                      key={value}
                      variant="ghost"
                      type="button"
                      disabled={!editable || pending}
                      aria-pressed={values[check.id] === value}
                      className={cn(
                        "h-8 rounded-lg px-3 text-xs",
                        values[check.id] === value &&
                          (value === "ok"
                            ? "bg-card text-emerald-700 shadow-sm dark:text-emerald-300"
                            : "bg-card text-orange-700 shadow-sm dark:text-orange-300"),
                      )}
                      onClick={() => {
                        setValues((current) => ({ ...current, [check.id]: value }));
                        setError("");
                      }}
                    >
                      {t[value]}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{t.decision}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {open && (
            <>
              <Button
                type="button"
                disabled={!canApprove || pending}
                className="h-auto min-h-10 w-full whitespace-normal rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold leading-5 text-white hover:bg-emerald-800"
                onClick={() => setApproveOpen(true)}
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
              {!canApprove && !noChecks && (
                <p className="text-xs text-muted-foreground">{p.needAllOk.replace("{count}", String(step.checks.length))}</p>
              )}
            </>
          )}
          {approved && (
            <>
              <p
                role="status"
                className="text-sm text-emerald-700 dark:text-emerald-300"
              >
                {p.approvedBody.replace("{doc}", docName)}
              </p>
              {canReopen && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  className={orangeOutlineButton}
                  onClick={() => setDialog("newCopy")}
                >
                  {p.newCopy}
                </Button>
              )}
            </>
          )}
          {attempt.status === "changes_requested" && (
            <p role="status" className="text-sm text-muted-foreground">
              {p.fixBody}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
      {editable && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock aria-hidden="true" className="size-4" />
              {p.staffNote}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <label
              htmlFor="staff-note"
              className="block text-xs text-muted-foreground"
            >
              {p.staffNoteHint}
            </label>
            <Textarea
              id="staff-note"
              className="min-h-20 px-3 py-2 leading-5 sm:text-sm"
              maxLength={2000}
              value={staffNote}
              placeholder={p.staffNotePlaceholder}
              disabled={pending}
              onChange={(event) => setStaffNote(event.target.value)}
            />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{p.fixCardTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {step.checks.map((check) => (
              <Button
                key={check.id}
                type="button"
                variant="ghost"
                disabled={!editable || pending}
                aria-pressed={values[check.id] === "fix"}
                className={chip(values[check.id] === "fix")}
                onClick={() =>
                  setValues((current) => ({
                    ...current,
                    [check.id]: current[check.id] === "fix" ? "ok" : "fix",
                  }))
                }
              >
                {localized(check.label, locale)}
              </Button>
            ))}
            <Button
              type="button"
              variant="ghost"
              disabled={!editable || pending}
              aria-pressed={other}
              className={chip(other)}
              onClick={() => setOther(!other)}
            >
              {p.fixDialog.other}
            </Button>
          </div>
          {lastSentBack?.feedback ? (
            <div className="rounded-xl bg-orange-50 p-4 dark:bg-orange-950/40">
              <p className="text-xs font-bold uppercase text-orange-800 dark:text-orange-300">
                {p.sentBackLabel.replace(
                  "{date}",
                  reviewDate(lastSentBack.reviewedAt),
                )}
              </p>
              <p className="mt-2 text-sm leading-5 wrap-anywhere">
                {lastSentBack.feedback}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{p.noSentBack}</p>
          )}
        </CardContent>
      </Card>
      <NotifyConfirmDialog
        cancelLabel={notifyCopy.cancelLabel}
        confirmLabel={notifyCopy.actions.approve}
        description={notifyCopy.description("approved")}
        isPending={pending}
        notify={notifyApprove}
        notifyHelper={notifyCopy.notifyHelper}
        notifyLabel={notifyCopy.notifyLabel}
        onConfirm={() => void approve()}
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
        {dialog && (
          <ReviewFixDialog
            mode={dialog}
            scope="attempt"
            docName={nameIn}
            checks={step.checks}
            selected={ids.filter((id) => values[id] === "fix")}
            other={other}
            onOtherChange={setOther}
            hasStaffNote={Boolean(staffNote)}
            pending={pending}
            onCancel={() => setDialog(null)}
            onSend={async (feedback, notifyStudent) => {
              const message = await decide(
                {
                  ...base,
                  decision: "changes_requested",
                  checks: values,
                  reasons: other ? ["other"] : [],
                  feedback,
                  notifyStudent,
                },
                dialog === "fix" ? "fix" : "newCopy",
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
