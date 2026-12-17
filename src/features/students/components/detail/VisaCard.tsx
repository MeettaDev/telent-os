"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Dictionary, Locale } from "@/common/i18n/dictionaries";
import { yangonDateDay, yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys, useStudent } from "@/features/students/queries";
import type { VisaCase } from "@/lib/server/visa-case";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { EmbassyDetailsDialog } from "./EmbassyDetailsDialog";
import { showsAction } from "./shows-action";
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

// Same pill as the stage tasks rows; full width on a phone.
const actionPill = "h-11 w-full rounded-full border-primary-hover px-4 text-sm text-primary-hover @xl:h-9 @xl:w-auto";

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
  readOnly = false,
}: {
  studentId: number;
  stage: string;
  /** 16.2: a deactivated student: no Add or Change buttons; review links stay. */
  readOnly?: boolean;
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

  if (stage !== "visa") return null;
  if (isError)
    return (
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
    );
  if (!data)
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <SkeletonBlock className="h-24 rounded-xl" />
        </CardContent>
      </Card>
    );
  const visa = data.case;
  if (!visa) return null;

  const rows = visaRows(visa, studentId);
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
      <CardHeader className="pb-2">
        <CardTitle>{t.title}</CardTitle>
      </CardHeader>
      <CardContent className="@container">
        <ul>
          {rows.map((row) => (
            <VisaRowItem key={row.key} row={row} onOpen={openDialog} readOnly={readOnly} />
          ))}
        </ul>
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

function VisaRowItem({
  row,
  onOpen,
  readOnly,
}: {
  row: VisaRow;
  onOpen: (kind: Open["kind"], element: HTMLElement) => void;
  readOnly: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const detail = detailText(row.detail, t, dictionary.studentWorkspace.review.hospitals, locale);
  const title = t.rows[row.key];
  const actions = [row.action, row.confirm].filter((a): a is VisaAction => a !== null && showsAction(readOnly, a));

  return (
    <li
      aria-label={title}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t py-3 first:border-t-0 @xl:grid-cols-[minmax(0,1fr)_9rem_auto]"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 wrap-anywhere">{title}</p>
        {detail && <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">{detail}</p>}
      </div>
      <Badge variant={badgeVariant[row.badge]} className="justify-self-end text-xs @xl:justify-self-start">
        {t.badge[row.badge]}
      </Badge>
      {actions.length > 0 ? (
        <div className="col-span-full flex flex-col gap-2 @xl:col-span-1 @xl:flex-row @xl:items-start @xl:justify-self-end">
          {actions.map((action) => (
            <ActionControl key={action.kind} action={action} title={title} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <span aria-hidden="true" className="hidden @xl:block" />
      )}
    </li>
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
  const reason = useId();
  const label =
    action.kind === "sendForStudent"
      ? dictionary.sendForStudent.button
      : action.kind === "finishPapers" || action.kind === "chooseHospital"
        ? dictionary.confirmForStudent[action.kind]
        : t.actions[action.kind];
  const accessible = t.actionLabel.replace("{action}", label).replace("{row}", title);
  if ("href" in action)
    return (
      <Link
        href={action.href}
        aria-label={accessible}
        className={cn(buttonVariants({ variant: "outline" }), actionPill)}
      >
        {label}
      </Link>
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
  const blocked = action.kind === "finishPapers" && action.disabled;
  return (
    <div className="flex flex-col items-stretch gap-1 @xl:items-end">
      <Button
        type="button"
        variant="outline"
        aria-label={accessible}
        aria-describedby={blocked ? reason : undefined}
        className={actionPill}
        disabled={blocked}
        onClick={(event) => onOpen(kind, event.currentTarget)}
      >
        {label}
      </Button>
      {blocked && (
        <span id={reason} className="text-xs text-muted-foreground">
          {dictionary.confirmForStudent.papersBlocked}
        </span>
      )}
    </div>
  );
}
