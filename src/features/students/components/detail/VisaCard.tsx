"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Dictionary, Locale } from "@/common/i18n/dictionaries";
import { yangonDateDay, yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys, useStudent, useStudentChecklist } from "@/features/students/queries";
import type { VisaCase } from "@/lib/server/visa-case";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import { useLocale } from "@/providers/locale-provider";
import { EmbassyDetailsDialog } from "./EmbassyDetailsDialog";
import { showsAction } from "./shows-action";
import { KindStepRow, StepButton, StepLink, useRemindStep, useRemindable } from "./KindStepRow";
import { StepList, StepListSkeleton, TurnBadge, useStepColumns } from "./step-columns";
import { StageStepsCard, KindStepRows } from "./StageStepsCard";
import { StepRow, stepLineTone } from "./StepRow";
import { orderSteps, stageStepEntries, stepState } from "./stage-step-entries";
import { VisaResultDialog } from "./VisaResultDialog";
import { ChooseHospitalDialog, type HospitalTarget } from "@/features/students/components/long-term/ChooseHospitalDialog";
import { ConfirmForStudentDialog, type ConfirmTarget } from "@/features/students/components/long-term/ConfirmForStudentDialog";
import { UploadDialog } from "@/features/students/components/long-term/UploadDialog";
import { visaRows, type VisaAction, type VisaBadge, type VisaRow } from "./visa-card-rows";

const badgeVariant = {
  locked: "secondary",
  todo: "warning",
  checking: "tint",
  fixNeeded: "destructive",
  done: "success",
  issued: "success",
  moreDocuments: "warning",
  refused: "destructive",
  waiting: "secondary",
} as const satisfies Record<VisaBadge, string>;

/** The Visa card's read: GET /api/students/[id]/visa, cached until a write invalidates `studentKeys.all`. */
function useVisaCase(studentId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.visa(studentId),
    enabled,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: false,
    retry: (count, error) => !(error instanceof Error && /: 4\d\d$/.test(error.message)) && count < 3,
    queryFn: async (): Promise<{ case: VisaCase | null }> => {
      const response = await fetch(`/api/students/${studentId}/visa`, { cache: "no-store" });
      if (response.status === 401) {
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      if (!response.ok) throw new Error(`Visa request failed: ${response.status}`);
      return response.json();
    },
  });
}

type Open = { kind: "embassy" | "result" | "send" | "papers" | "hospital"; nonce: number };

/** The student page's Visa card (feature doc 11.2): one row per visa step, with its dialogs. */
export function VisaCard({
  studentId,
  stage,
  readOnly,
}: {
  studentId: number;
  stage: string;
  /** 16.2: a deactivated student: no Add or Change buttons; review links stay. */
  readOnly: boolean;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const { data, isError, refetch } = useVisaCase(studentId, stage === "visa");
  const [open, setOpen] = useState<Open | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const studentName = useStudent(stage === "visa" ? studentId : null).data?.name ?? "";
  // 36.2: the hand-in send block at click; the dialog keeps it.
  const [sending, setSending] = useState<SendBlock | null>(null);
  // 36.4: the confirm's ids and version at click; the dialogs keep them.
  const [finishing, setFinishing] = useState<ConfirmTarget | null>(null);
  const [choosing, setChoosing] = useState<HospitalTarget | null>(null);
  const checklist = useStudentChecklist(studentId, "active").data?.checklist ?? null;

  if (stage !== "visa") return null;
  if (isError)
    return (
      <>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="alert" className="text-sm text-muted-foreground">
            {t.loadError}{" "}
            <button type="button" className="font-semibold underline" onClick={() => void refetch()}>
              {t.retry}
            </button>
          </p>
        </CardContent>
      </Card>
      <StageStepsCard studentId={studentId} stage="visa" readOnly={readOnly} staffOnly />
      </>
    );
  if (!data)
    return (
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <StepListSkeleton rows={5} />
        </CardContent>
      </Card>
    );
  const visa = data.case;
  // No Visa case (task locked or missing): the staff-added steps still need their menu and Remind.
  // Visa not open yet: the checklist still lists its steps, locked.
  if (!visa) return <StageStepsCard studentId={studentId} stage="visa" readOnly={readOnly} />;

  const rows = visaRows(visa, studentId);
  const entries = checklist ? stageStepEntries(checklist.tasks, "visa") : null;
  const items = orderSteps(entries?.builtIn ?? null, rows);
  const staff = entries?.staff ?? [];
  const statuses = [...items.map((i) => (i.kind === "known" ? i.row.status : i.entry.step.status)), ...staff.map((e) => e.step.status)];
  const allDone = statuses.length > 0 && statuses.every((status) => status === "completed");
  const { visaNumber, visaResult } = visa.steps;

  const openDialog = (kind: Open["kind"], element: HTMLElement) => {
    trigger.current = element;
    if (kind === "send") return setSending(visa.steps.embassySubmit?.send ?? null);
    const { visaPapers, tbTest } = visa.steps;
    if (kind === "papers")
      return setFinishing(visaPapers && { kind: "finishPapers", stepId: visaPapers.stepId, expectedLatestId: visaPapers.latestRecordId });
    if (kind === "hospital")
      return setChoosing(
        tbTest && {
          stepId: tbTest.stepId,
          accepted: tbTest.acceptedHospitals,
          current: tbTest.hospitalId,
          expectedLatestId: tbTest.latestRecordId,
        },
      );
    setOpen({ kind, nonce: 0 });
  };
  const close = () => setOpen(null);
  // Someone else saved first: load the latest, then reopen the dialog on it only if the row still
  // offers that action; a failed load closes the dialog.
  const reload = async () => {
    const latest = await refetch();
    const next = latest.isError ? null : latest.data?.case;
    if (!next) {
      toast.error(t.errors.failed);
      close();
      return;
    }
    const offered = visaRows(next, studentId).some((row) =>
      open?.kind === "result"
        ? row.action?.kind === "recordResult" || row.action?.kind === "changeResult"
        : row.action?.kind === "addEmbassy" || row.action?.kind === "changeEmbassy",
    );
    if (!offered) {
      close();
      return;
    }
    setOpen((current) => (current ? { ...current, nonce: current.nonce + 1 } : current));
  };
  const returnFocus = () => trigger.current?.focus();

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <CardTitle>{t.title}</CardTitle>
        {allDone && <Badge variant="success">{t.badge.done}</Badge>}
      </CardHeader>
      <CardContent>
        <StepList first="step">
          {items.map((item, i) =>
            item.kind === "known" ? (
              <VisaStepRow key={item.row.stepId} n={i + 1} row={item.row} studentId={studentId} onOpen={openDialog} readOnly={readOnly} />
            ) : (
              <KindStepRow key={item.entry.step.id} n={i + 1} entry={item.entry} studentId={studentId} readOnly={readOnly} />
            ),
          )}
          <KindStepRows entries={staff} startAt={items.length + 1} studentId={studentId} readOnly={readOnly} />
        </StepList>
      </CardContent>
      {sending && (
        <UploadDialog
          kind="send"
          studentId={studentId}
          studentName={studentName}
          stepKey="embassy-submit"
          document="embassyReceipt"
          send={sending}
          onClose={() => setSending(null)}
        />
      )}
      {finishing && (
        <ConfirmForStudentDialog studentId={studentId} studentName={studentName} target={finishing} onClose={() => setFinishing(null)} />
      )}
      {choosing && (
        <ChooseHospitalDialog studentId={studentId} studentName={studentName} target={choosing} onClose={() => setChoosing(null)} />
      )}
      {open?.kind === "embassy" && visaNumber && (
        <EmbassyDetailsDialog
          key={open.nonce}
          stepId={visaNumber.stepId}
          visa={visa}
          latest={visaNumber.appointment}
          onClose={close}
          onStale={() => void reload()}
          returnFocus={returnFocus}
        />
      )}
      {open?.kind === "result" && visaResult && (
        <VisaResultDialog
          key={open.nonce}
          stepId={visaResult.stepId}
          latest={visaResult.result}
          embassyAt={visa.embassyAt}
          handedInAt={visa.steps.embassySubmit?.handedInAt ?? null}
          resent={visaResult.resent}
          paperOptions={visa.paperOptions}
          onClose={close}
          onStale={() => void reload()}
          returnFocus={returnFocus}
        />
      )}
    </Card>
  );
}

type VisaText = Dictionary["studentWorkspace"]["visa"];

/** A row's one line of detail (feature doc 11.2 table); dates on the Yangon day. */
function detailText(d: VisaRow["detail"], t: VisaText, hospitals: Record<string, string>, locale: Locale): string | null {
  if (!d) return null;
  switch (d.kind) {
    case "notAdded":
      return t.detail.notAdded;
    case "waiting":
      return t.detail.waiting;
    case "embassy":
      return t.detail.embassy
        .replace("{number}", d.applicationNumber)
        .replace("{date}", yangonDay(d.embassyAt))
        .replace("{time}", yangonTime(d.embassyAt))
        .replace("{location}", locale === "my" && d.location.mm ? d.location.mm : d.location.en);
    case "tb": {
      const hospital = d.hospitalId ? (hospitals[d.hospitalId] ?? d.hospitalId) : t.detail.tbNoHospital;
      return d.attempt === null
        ? t.detail.tbNoAttempt.replace("{hospital}", hospital)
        : t.detail.tb.replace("{hospital}", hospital).replace("{n}", String(d.attempt));
    }
    case "papers":
      return t.detail.papers
        .replace("{approved}", String(d.approved))
        .replace("{total}", String(d.total))
        .replace("{reused}", String(d.reused));
    case "handedIn":
      return d.at ? t.detail.handedIn.replace("{date}", yangonDay(d.at)) : null;
    case "result":
      return d.outcome === "issued" && d.issuedOn
        ? t.detail.issued.replace("{date}", yangonDateDay(d.issuedOn))
        : t.detail.result
            .replace("{outcome}", t.badge[d.outcome === "issued" ? "issued" : d.outcome === "refused" ? "refused" : "moreDocuments"])
            .replace("{date}", yangonDay(d.at));
  }
}

function VisaStepRow({
  n,
  row,
  studentId,
  onOpen,
  readOnly,
}: {
  n: number;
  row: VisaRow;
  studentId: number;
  onOpen: (kind: Open["kind"], element: HTMLElement) => void;
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const state = stepState(row.status);
  const detail = detailText(row.detail, t, dictionary.studentWorkspace.review.hospitals, locale);
  const title = t.rows[row.key];
  const actions = [row.action, row.confirm].filter((a): a is VisaAction => a !== null && showsAction(readOnly, a));
  const blocked = actions.some((a) => a.kind === "finishPapers" && a.disabled);
  const remind = useRemindStep(studentId, useRemindable(studentId, row.stepId, readOnly));
  const columns = useStepColumns(studentId, row.stepId);
  return (
    <>
      <StepRow
        n={n}
        state={state}
        title={title}
        status={
          <Badge variant={badgeVariant[row.badge]} className="text-xs">
            {t.badge[row.badge]}
          </Badge>
        }
        turn={<TurnBadge turn={columns.turn} />}
        due={columns.due}
        lines={[
          ...(detail ? [<p key="detail" className={stepLineTone(state)}>{detail}</p>] : []),
          ...(blocked ? [<p key="blocked" className={stepLineTone(state)}>{dictionary.confirmForStudent.papersBlocked}</p>] : []),
        ]}
        buttons={[
          ...actions.map((action) => <ActionControl key={action.kind} action={action} title={title} onOpen={onOpen} />),
          ...remind.buttons,
        ]}
      />
      {remind.dialog}
    </>
  );
}

function ActionControl({
  action,
  title,
  onOpen,
}: {
  action: VisaAction;
  title: string;
  onOpen: (kind: Open["kind"], element: HTMLElement) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const label =
    action.kind === "sendForStudent"
      ? dictionary.sendForStudent.button
      : action.kind === "finishPapers" || action.kind === "chooseHospital"
        ? dictionary.confirmForStudent[action.kind]
        : t.actions[action.kind];
  const accessible = t.actionLabel.replace("{action}", label).replace("{row}", title);
  if ("href" in action)
    return (
      <StepLink href={action.href} label={accessible}>
        {label}
      </StepLink>
    );
  const kind =
    action.kind === "sendForStudent"
      ? "send"
      : action.kind === "finishPapers"
        ? "papers"
        : action.kind === "chooseHospital"
          ? "hospital"
          : action.kind === "recordResult" || action.kind === "changeResult"
            ? "result"
            : "embassy";
  return (
    <StepButton label={accessible} disabled={action.kind === "finishPapers" && action.disabled} onClick={(element) => onOpen(kind, element)}>
      {label}
    </StepButton>
  );
}
