"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pillActionClass } from "@/features/students/components/detail/ConsultationSteps";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { BankGoals, TopikGoals } from "@/features/students/components/detail/long-term/types";
import { dateOnly } from "@/features/students/components/detail/long-term/format";
import { yangonDate } from "@/features/students/lib/detail-labels";
import type { ChecklistStep, ChecklistTask, WorkflowStatus } from "@/features/students/types/checklist";
import { localized } from "@/features/task-templates/labels";
import { useLocale } from "@/providers/locale-provider";
import type { LongTermUpload } from "@/features/students/types/long-term-goals";
import { StepConfirmDialog, type ConfirmKind } from "./StepConfirmDialog";
import { AddReportDialog, ScoreDialog, SessionDialog } from "./StepFormDialogs";
import { UploadDialog } from "./UploadDialog";

const tone = {
  locked: "secondary",
  current: "warning",
  submitted: "tint",
  changes_requested: "destructive",
  completed: "success",
} as const satisfies Record<WorkflowStatus, string>;

type ActionName =
  | "markStudy"
  | "held"
  | "register"
  | "changeSession"
  | "markTest"
  | "recordScore"
  | "retake"
  | "confirmPlan"
  | "addReport"
  | "confirmHold"
  | "uploadCertificate"
  | "uploadBank";

/** The buttons on a step: only the current one has any (Change session sits on a done Register while the test waits). */
export function stepActions(
  task: ChecklistTask,
  step: ChecklistStep,
  topik: TopikGoals | null,
): ActionName[] {
  const status = (key: string) => task.steps.find((s) => s.stepKey === key)?.status;
  switch (step.stepKey) {
    case "topik:study":
      // Already has a certificate: only with no registration at all (server rule).
      return step.status === "current"
        ? topik && (topik.registrations.length > 0 || topik.currentRegistrationId)
          ? ["markStudy"]
          : ["markStudy", "held"]
        : [];
    case "topik:register":
      if (step.status === "current") return ["register"];
      return step.status === "completed" && status("topik:test") === "current" && topik?.session
        ? ["changeSession"]
        : [];
    case "topik:test":
      return step.status === "current" ? ["markTest", "retake"] : [];
    case "topik:score":
      // Retake only while the current-cycle score is below target (not any older score).
      return step.status === "current"
        ? topik?.currentScoreId &&
          topik.scores.find((score) => score.id === topik.currentScoreId)?.outcome === "below_target"
          ? ["recordScore", "retake"]
          : ["recordScore"]
        : [];
    case "topik:upload": {
      // Upload: current, changes_requested, or a waiting student send (asks first). Retake: server rule, current with no attempt yet, or changes_requested.
      const open = step.status === "current" || step.status === "changes_requested" || step.status === "submitted";
      const retake =
        step.status === "changes_requested" ||
        (step.status === "current" && task.latestAttempt?.stepKey !== "topik:upload");
      return [...(open ? ["uploadCertificate" as const] : []), ...(retake ? ["retake" as const] : [])];
    }
    case "bank-balance:plan":
      return step.status === "current" ? ["confirmPlan"] : [];
    case "bank-balance:save":
      return step.status === "current" ? ["addReport"] : [];
    case "bank-balance:hold":
      return step.status === "current" ? ["confirmHold"] : [];
    case "bank-balance:upload":
      return step.status === "current" || step.status === "changes_requested" || step.status === "submitted"
        ? ["uploadBank"]
        : [];
    default:
      return [];
  }
}

type Open =
  | { type: "confirm"; action: ConfirmKind }
  | { type: "session"; change: boolean; expectedLatestId: string | null }
  | { type: "score"; held: boolean; expectedLatestId: string | null }
  | { type: "report" }
  | { type: "upload"; kind: "topik" | "bank"; upload: LongTermUpload };

/** One row per top-level step: status, who and when, and the button for the current step. */
export function StepsCard({
  studentId,
  studentName,
  task,
  steps,
  topik,
  upload,
  readOnly,
}: {
  studentId: number;
  studentName: string;
  task: ChecklistTask;
  /** Done-by info from the goals read (topik.steps / bank.steps). */
  steps: (TopikGoals | BankGoals)["steps"];
  topik: TopikGoals | null;
  /** 28.3: the upload step's goals read (formats, papers left, a waiting send). */
  upload: LongTermUpload | null;
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.longTermPage;
  // Frozen at click so a refetch while a dialog is open can't change what it confirms.
  const [open, setOpen] = useState<Open | null>(null);
  const label = (name: ActionName) => t.actions[name];
  const run = (name: ActionName, step: ChecklistStep) => {
    switch (name) {
      case "markStudy":
        return setOpen({ type: "confirm", action: { kind: "study" } });
      case "markTest":
        return setOpen({ type: "confirm", action: { kind: "test" } });
      case "confirmPlan":
        return setOpen({ type: "confirm", action: { kind: "plan" } });
      case "confirmHold":
        return setOpen({ type: "confirm", action: { kind: "hold" } });
      case "retake":
        return setOpen({
          type: "confirm",
          action: { kind: "retake", stepKey: step.stepKey as "topik:test" | "topik:score" | "topik:upload" },
        });
      case "register":
        return setOpen({ type: "session", change: false, expectedLatestId: topik?.currentRegistrationId ?? null });
      case "changeSession":
        return setOpen({ type: "session", change: true, expectedLatestId: topik?.currentRegistrationId ?? null });
      case "held":
        return setOpen({ type: "score", held: true, expectedLatestId: null });
      case "recordScore":
        return setOpen({ type: "score", held: false, expectedLatestId: topik?.currentScoreId ?? null });
      case "addReport":
        return setOpen({ type: "report" });
      case "uploadCertificate":
      case "uploadBank":
        return upload && setOpen({ type: "upload", kind: name === "uploadBank" ? "bank" : "topik", upload });
    }
  };
  const close = () => setOpen(null);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>{t.stepsTitle}</CardTitle>
      </CardHeader>
      <CardContent>
        <ol>
          {task.steps.map((step) => {
            const info = steps.find((s) => s.key === step.stepKey);
            const actions = readOnly ? [] : stepActions(task, step, topik);
            const gated = step.opensOn && (step.status === "locked" || step.status === "current");
            const done = step.status === "completed";
            const who = info?.doneBy
              ? info.doneBy.role === "student"
                ? t.doneByStudent
                : info.doneBy.name || t.meetta
              : null;
            const when = info?.doneAt ?? step.completedAt;
            const doneLine = done
              ? [who, when && yangonDate(when)].filter(Boolean).join(" · ")
              : null;
            return (
              <li
                key={step.id}
                className="flex flex-col gap-2 border-t py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold leading-5 wrap-anywhere">
                    {localized(step.content.title, locale)}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <Badge variant={tone[step.status]} className="text-xs">
                      {gated ? t.opensOn.replace("{date}", dateOnly(step.opensOn!)) : t.status[step.status]}
                    </Badge>
                    {doneLine && <span>{doneLine}</span>}
                  </p>
                </div>
                {actions.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {actions.map((name, index) => (
                      <Button
                        key={name}
                        type="button"
                        size="sm"
                        className={cn(pillActionClass, index > 0 && "border-primary/60")}
                        variant={index === 0 ? "default" : "outline"}
                        onClick={() => run(name, step)}
                      >
                        {label(name)}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {open?.type === "confirm" && (
          <StepConfirmDialog
            studentId={studentId}
            studentName={studentName}
            action={open.action}
            onClose={close}
          />
        )}
        {open?.type === "session" && (
          <SessionDialog
            studentId={studentId}
            studentName={studentName}
            change={open.change}
            expectedLatestId={open.expectedLatestId}
            onClose={close}
          />
        )}
        {open?.type === "score" && (
          <ScoreDialog
            studentId={studentId}
            studentName={studentName}
            held={open.held}
            expectedLatestId={open.expectedLatestId}
            onClose={close}
          />
        )}
        {open?.type === "report" && (
          <AddReportDialog studentId={studentId} studentName={studentName} onClose={close} />
        )}
        {open?.type === "upload" && (
          <UploadDialog
            studentId={studentId}
            studentName={studentName}
            kind={open.kind}
            upload={open.upload}
            onClose={close}
          />
        )}
      </CardContent>
    </Card>
  );
}

