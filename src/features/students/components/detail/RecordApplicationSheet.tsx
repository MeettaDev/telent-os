"use client";

import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  changeTuitionInvoice,
  recordAdmissionCertificate,
  recordApplicationResult,
  recordApplicationSent,
  recordSchoolInterview,
} from "@/app/(workspace)/students/application-actions";
import { withdrawPlanReplacement } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { studentKeys } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";
import { ApplicationRecordFields } from "./ApplicationRecordFields";
import {
  defaultValues,
  existingFileOf,
  fileGate,
  requestIdFor,
  saveSignature,
  formResolver,
  schemaFor,
  type FormValues,
  type SheetKind,
} from "./application-form";
import type { ApplicationRecord } from "./application-types";

type Code =
  | "UNAUTHORIZED" | "NOT_FOUND" | "STEP_NOT_OPEN" | "STALE" | "RECORD_LOCKED"
  | "RECEIPT_MISSING" | "FILE_REQUIRED" | "FILE_INVALID" | "PLAN_PENDING" | "INVALID" | "STUDENT_DEACTIVATED";
type Outcome = { ok: true; recordId: string } | { ok: false; code: Code };

/** Errors that mean the step moved on or the sheet's `latest` is old: the sheet closes and the page refetches. */
const closing: Code[] = ["STALE", "RECORD_LOCKED", "STEP_NOT_OPEN", "NOT_FOUND", "UNAUTHORIZED", "STUDENT_DEACTIVATED"];

export type RecordApplicationSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: number;
  studentName: string;
  kind: SheetKind;
  /** Change: prefilled from `latest`, writes a new row of the same kind. */
  mode: "record" | "change";
  /** The step the record is written on (application-submit, school-interview, application-result, acceptance-tuition). */
  stepId: string;
  /** acceptance-tuition's step id: staff files upload there (result, invoice, certificate). */
  uploadStepId: string;
  /** The latest row of this sheet's kind (its id is expectedLatestId), or null. */
  latest: ApplicationRecord | null;
  /** Result sheet only: the latest tuition_invoice row, to prefill Change result. */
  invoice?: ApplicationRecord | null;
  /** The accepted result's date (Change invoice: Pay by can't be earlier). */
  decidedOn?: string | null;
  /** An open interview practice (interview sheet hint). */
  openPractice?: { startsAt: string } | null;
  /** A replacement plan waiting for the student (result sheet, Accepted). */
  pendingPlanVersion?: number | null;
  returnFocus?: () => void;
};

/** Record application sent / school interview / result / Change invoice / Record certificate, each also as Change (feature doc 10.2). */
export function RecordApplicationSheet(props: RecordApplicationSheetProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={props.open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        props.onOpenChange(next);
      }}
    >
      <SheetContent
        side="right"
        className="w-full sm:w-130"
        onCloseAutoFocus={(event) => {
          if (!props.returnFocus) return;
          event.preventDefault();
          props.returnFocus();
        }}
      >
        <RecordForm {...props} onBusy={setBusy} />
      </SheetContent>
    </Sheet>
  );
}

function RecordForm({
  onOpenChange,
  studentId,
  studentName,
  kind,
  mode,
  stepId,
  uploadStepId,
  latest,
  invoice = null,
  decidedOn = null,
  openPractice = null,
  pendingPlanVersion = null,
  onBusy,
}: RecordApplicationSheetProps & { onBusy: (busy: boolean) => void }) {
  const { dictionary } = useLocale();
  const app = dictionary.studentWorkspace.application;
  const t = app.sheet;
  const message = (code: string) => {
    // 16.1: shared copy, not an application error.
    if (code === "STUDENT_DEACTIVATED") return dictionary.errors.studentDeactivated;
    const text: unknown = Object.entries(app.errors).find(([key]) => key === code)?.[1];
    return typeof text === "string" ? text : app.errors.failed;
  };
  const queryClient = useQueryClient();
  const prefix = useId();
  const change = mode === "change";
  const form = useForm<FormValues>({
    resolver: formResolver(kind, decidedOn),
    defaultValues: defaultValues(change || kind === "invoice" ? latest : null, change ? invoice : null, kind),
  });
  const existingFile = change || kind === "invoice" ? existingFileOf(kind, latest, invoice) : null;
  const [file, setFile] = useState({ busy: false, blocked: false });
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [planPending, setPlanPending] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  // Same id for a retry after a lost response (the server replays); a new one after a definite answer.
  // Set after a lost response: the id and the exact values that were sent.
  const [lost, setLost] = useState<{ id: string; signature: string } | null>(null);
  const relocks = change && kind === "result" && latest?.outcome === "accepted";

  async function send(values: FormValues, acknowledge: boolean) {
    if (pending || fileGate(file).saveDisabled) return;
    const signature = saveSignature(values, acknowledge);
    const requestId = requestIdFor(lost, signature, () => crypto.randomUUID());
    setPending(true);
    onBusy(true);
    setFormError(null);
    const parsed = schemaFor(kind, decidedOn).parse(values);
    const common = {
      studentId,
      stepId,
      requestId,
      expectedLatestId: latest?.id ?? null,
    };
    let result: Outcome;
    try {
      if (kind === "sent") result = await recordApplicationSent({ ...common, ...parsed });
      else if (kind === "interview") result = await recordSchoolInterview({ ...common, ...parsed });
      else if (kind === "result")
        result = await recordApplicationResult({
          ...common,
          ...parsed,
          expectedInvoiceId: invoice?.id ?? null,
          ...(acknowledge ? { acknowledgePendingPlan: true } : {}),
        });
      else if (kind === "invoice") result = await changeTuitionInvoice({ ...common, ...parsed });
      else result = await recordAdmissionCertificate({ ...common, ...parsed });
    } catch {
      // Lost response: a retry with the same values replays instead of writing twice; changed values get a new id.
      setLost({ id: requestId, signature });
      void queryClient.invalidateQueries({ queryKey: studentKeys.all });
      setFormError(message("failed"));
      setPending(false);
      onBusy(false);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: studentKeys.all });
    setLost(null);
    setPending(false);
    onBusy(false);
    if (result.ok) {
      toast.success(change && kind !== "invoice" ? t.toast.changed : t.toast[kind]);
      onOpenChange(false);
      return;
    }
    if (result.code === "PLAN_PENDING") {
      setPlanPending(true);
      return;
    }
    if (closing.includes(result.code)) {
      toast.error(message(result.code));
      onOpenChange(false);
      return;
    }
    setFormError(message(result.code));
  }

  async function withdraw() {
    if (pendingPlanVersion === null || withdrawing) return;
    setWithdrawing(true);
    onBusy(true);
    let ok = false;
    try {
      ok = (await withdrawPlanReplacement({ studentId, expectedPlanVersion: pendingPlanVersion })).ok;
    } catch {
      ok = false;
    }
    void queryClient.invalidateQueries({ queryKey: studentKeys.all });
    setWithdrawing(false);
    onBusy(false);
    if (ok) {
      toast.success(t.toast.withdrawn);
      setPlanPending(false);
    } else setFormError(message("STALE"));
  }

  const gate = fileGate(file);
  const busyAny = pending || gate.sheetBusy || withdrawing;
  const formId = prefix + "form";
  const title = t.title[change ? "change" : "record"][kind];

  return (
    <>
      <div className="shrink-0 space-y-1 px-5 pt-5 pb-3 sm:px-8 sm:pt-8">
        <SheetTitle className="pe-8 text-[28px] leading-8 font-bold tracking-tight">
          {title}
        </SheetTitle>
        <SheetDescription className="text-base text-muted-foreground">
          {studentName}
        </SheetDescription>
      </div>
      <form
        id={formId}
        noValidate
        onSubmit={form.handleSubmit((values) => send(values, false))}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2 sm:px-8"
      >
        <fieldset disabled={busyAny} aria-busy={busyAny} className="min-w-0 space-y-5 pb-4">
          <ApplicationRecordFields
            kind={kind}
            form={form}
            prefix={prefix}
            studentId={studentId}
            uploadStepId={uploadStepId}
            existingFile={existingFile}
            openPractice={openPractice}
            relocks={relocks}
            onFile={({ fileId, busy, blocked }) => {
              form.setValue("fileId", fileId, { shouldValidate: form.formState.isSubmitted });
              setFile({ busy, blocked });
            }}
          />
        </fieldset>
      </form>
      <div className="shrink-0 space-y-3 border-t px-5 py-4 sm:px-8">
        {planPending && (
          <div role="alert" className="space-y-3 rounded-xl bg-warning/15 px-4 py-3 text-sm">
            <p>{t.pendingPlan}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-sm:w-full"
                disabled={busyAny || pendingPlanVersion === null}
                onClick={() => void withdraw()}
              >
                {t.withdrawPlan}
              </Button>
              <Button
                type="button"
                size="sm"
                className="max-sm:w-full"
                disabled={busyAny || gate.saveDisabled}
                onClick={form.handleSubmit((values) => send(values, true))}
              >
                {t.saveAnyway}
              </Button>
            </div>
          </div>
        )}
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="flex justify-end gap-3 max-sm:flex-col-reverse">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full px-6"
            disabled={busyAny}
            onClick={() => onOpenChange(false)}
          >
            {t.cancel}
          </Button>
          <Button
            type="submit"
            form={formId}
            className="h-11 rounded-full px-8"
            disabled={busyAny || gate.saveDisabled || planPending}
          >
            {pending ? t.saving : t.save}
          </Button>
        </div>
      </div>
    </>
  );
}
