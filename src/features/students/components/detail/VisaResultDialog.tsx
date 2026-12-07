"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { DueDateField, fieldLabel } from "@/features/students/components/NextActionFields";
import {
  MESSAGE_MAX,
  STAFF_NOTE_MAX,
  issueMinDate,
  visaResultSchema,
  type ResultForm,
  type VisaOutcome,
} from "@/features/students/lib/visa-records";
import type { VisaCase } from "@/lib/server/visa-case";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { yangonToday } from "@/shared/checklist/status";
import { recordSchemas } from "@/shared/steps/record-kinds";
import { Choices } from "./OutcomeChoices";
import { Field } from "./OutcomeField";
import { useVisaRecord } from "./useVisaRecord";

const FIELD_ORDER = ["outcome", "issuedOn", "paperCodes", "message", "staffNote"] as const;
type FieldKey = (typeof FIELD_ORDER)[number];

function formOf(
  result: NonNullable<VisaCase["steps"]["visaResult"]>["result"],
  knownCodes: string[],
): Omit<ResultForm, "outcome"> & {
  outcome: VisaOutcome | "";
} {
  const empty = { outcome: "" as const, issuedOn: "", paperCodes: [], message: "", staffNote: "" };
  if (!result) return empty;
  const staffNote = result.staffNote ?? "";
  // The stored row's outcome and details are separate fields; the record schema narrows them.
  const record = recordSchemas.visa_result.safeParse({ outcome: result.outcome, details: result.details });
  if (!record.success) return { ...empty, staffNote };
  const r = record.data;
  if (r.outcome === "issued") return { ...empty, outcome: "issued", issuedOn: r.details.issuedOn, staffNote };
  if (r.outcome === "more_documents")
    return { ...empty, outcome: "more_documents", paperCodes: r.details.paperCodes.filter((code) => knownCodes.includes(code)), message: r.details.message, staffNote };
  return { ...empty, outcome: "refused", staffNote };
}

/**
 * Visa result (feature doc 11.2): Issued (issue date), More documents (papers and a message) or
 * Refused, with an optional staff note. A correction opens prefilled with the latest and sends its
 * id as `expectedLatestId`. The look is RecordOutcomeSheet's: a right sheet, full screen on a phone.
 */
export function VisaResultDialog({
  stepId,
  latest,
  embassyAt,
  handedInAt,
  resent,
  paperOptions,
  onClose,
  onStale,
  returnFocus,
}: {
  stepId: string;
  /** The latest saved result, or null for a first save. Fixed when the dialog opens. */
  latest: NonNullable<VisaCase["steps"]["visaResult"]>["result"];
  embassyAt: string | null;
  /** When the student handed in at the Embassy, if they did. */
  handedInAt: string | null;
  /** The student sent papers after the current More documents record. */
  resent: boolean;
  paperOptions: VisaCase["paperOptions"];
  onClose: () => void;
  onStale: () => void;
  returnFocus: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const r = t.result;
  const prefix = useId();
  const [initial] = useState(latest);
  const [form, setForm] = useState(() => formOf(initial, paperOptions.map((paper) => paper.code)));
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const { save, pending } = useVisaRecord();

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setFormError(null);
  };
  const messages: Record<string, string> = t.fieldErrors;
  const errorText = (key: FieldKey) => (errors[key] ? (messages[errors[key]] ?? t.fieldErrors.invalid) : undefined);
  const errorProps = (key: FieldKey) => ({
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `${prefix}${key}-error` : undefined,
  });
  const embassyDay = issueMinDate(embassyAt, handedInAt);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const found: Partial<Record<FieldKey, string>> = {};
    const parsed = form.outcome
      ? visaResultSchema({ today: yangonToday(), embassyAt, handedInAt }).safeParse(form)
      : null;
    if (!parsed) found.outcome = "required";
    else if (!parsed.success)
      for (const issue of parsed.error.issues) {
        const key = FIELD_ORDER.find((name) => name === issue.path[0]);
        if (key && !found[key]) found[key] = issue.message;
      }
    if (!parsed?.success) {
      setErrors(found);
      const first = FIELD_ORDER.find((name) => found[name]);
      if (first) document.getElementById(prefix + first)?.focus();
      else setFormError(t.errors.INVALID);
      return;
    }
    setErrors({});
    const { outcome, details, staffNote } = parsed.data;
    const result = await save({
      stepId,
      kind: "visa_result",
      outcome,
      details,
      staffNote,
      expectedLatestId: initial?.id ?? null,
    });
    if (!result) return;
    if (result.ok) {
      toast.success(t.saved);
      onClose();
      return;
    }
    const codes: Record<string, string> = t.errors;
    const message = codes[result.code] ?? t.errors.failed;
    if (result.code === "STALE") {
      toast.error(message);
      onStale();
      return;
    }
    if (["STEP_NOT_OPEN", "LOCKED_AFTER_ARRIVAL", "NOT_FOUND", "UNAUTHORIZED"].includes(result.code)) {
      toast.error(message);
      onClose();
      return;
    }
    setFormError(message);
  }

  const formId = prefix + "form";
  const message = form.message.trim().length;
  const note = form.staffNote.trim().length;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-full sm:w-130"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <div className="shrink-0 space-y-1 px-5 pt-5 pb-3 sm:px-8 sm:pt-8">
          <SheetTitle className="pe-8 text-[28px] leading-8 font-bold tracking-tight">{r.title}</SheetTitle>
          <SheetDescription className="text-base text-muted-foreground">{r.description}</SheetDescription>
        </div>
        <form
          id={formId}
          noValidate
          onSubmit={submit}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2 sm:px-8"
        >
          <fieldset disabled={pending} aria-busy={pending} className="min-w-0 space-y-5 pb-4">
            <div className="space-y-1.5">
              <p id={prefix + "outcome-label"} className={fieldLabel}>
                {r.outcome}
              </p>
              <Choices
                name={prefix + "outcome"}
                labelledBy={prefix + "outcome-label"}
                variant="chip"
                value={form.outcome}
                options={[
                  { value: "issued", label: r.issued },
                  { value: "more_documents", label: r.moreDocuments },
                  { value: "refused", label: r.refused },
                ]}
                onChange={(value) => {
                  set("outcome", value);
                  setErrors({});
                }}
              />
              {/* Focus target for the missing-result error. */}
              <span id={prefix + "outcome"} tabIndex={-1} className="sr-only" />
              {errors.outcome && (
                <p role="alert" className="text-sm text-destructive">
                  {errorText("outcome")}
                </p>
              )}
            </div>

            {form.outcome === "issued" && (
              <DueDateField
                id={prefix + "issuedOn"}
                label={r.issuedOn}
                value={form.issuedOn}
                onChange={(value) => set("issuedOn", value)}
                getMinDate={embassyDay ? () => embassyDay : undefined}
                getMaxDate={yangonToday}
                error={errorText("issuedOn")}
              />
            )}

            {form.outcome === "more_documents" && (
              <>
                <fieldset className="min-w-0 space-y-2" aria-describedby={errors.paperCodes ? `${prefix}paperCodes-error` : undefined}>
                  <legend className={fieldLabel}>{r.papers}</legend>
                  <span id={prefix + "paperCodes"} tabIndex={-1} className="sr-only" />
                  <ul className="space-y-1">
                    {paperOptions.map((paper) => {
                      const id = `${prefix}paper-${paper.code}`;
                      const checked = form.paperCodes.includes(paper.code);
                      return (
                        <li key={paper.code}>
                          <label
                            htmlFor={id}
                            className={cn(
                              "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-transparent bg-muted px-4 py-2 text-sm has-focus-visible:ring-2 has-focus-visible:ring-primary/40",
                              checked && "border-primary bg-primary-tint font-semibold",
                            )}
                          >
                            <input
                              id={id}
                              type="checkbox"
                              className="size-4 shrink-0 accent-primary"
                              checked={checked}
                              onChange={() =>
                                set(
                                  "paperCodes",
                                  checked
                                    ? form.paperCodes.filter((code) => code !== paper.code)
                                    : [...form.paperCodes, paper.code],
                                )
                              }
                            />
                            <span className="min-w-0 wrap-anywhere">{locale === "my" ? paper.title.mm : paper.title.en}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  {errors.paperCodes && (
                    <p id={`${prefix}paperCodes-error`} role="alert" className="text-sm text-destructive">
                      {errorText("paperCodes")}
                    </p>
                  )}
                </fieldset>
                {resent && (
                  <p role="note" className="rounded-xl bg-primary-tint px-4 py-3 text-sm">
                    {r.resentNote}
                  </p>
                )}
                <Field id={prefix + "message"} label={r.message} error={errorText("message")}>
                  <Textarea
                    id={prefix + "message"}
                    rows={4}
                    value={form.message}
                    onChange={(event) => set("message", event.target.value)}
                    {...errorProps("message")}
                  />
                  <p className={cn("text-end text-xs text-muted-foreground", message > MESSAGE_MAX && "text-destructive")}>
                    {r.messageCount.replace("{count}", String(message))}
                  </p>
                </Field>
              </>
            )}

            {form.outcome === "refused" && (
              <p className="rounded-xl bg-primary-tint px-4 py-3 text-sm">{r.refusedHelper}</p>
            )}

            <Field id={prefix + "staffNote"} label={r.staffNote} error={errorText("staffNote")}>
              <Textarea
                id={prefix + "staffNote"}
                rows={3}
                value={form.staffNote}
                onChange={(event) => set("staffNote", event.target.value)}
                {...errorProps("staffNote")}
              />
              <p className={cn("text-end text-xs text-muted-foreground", note > STAFF_NOTE_MAX && "text-destructive")}>
                {r.staffNoteCount.replace("{count}", String(note))}
              </p>
            </Field>
          </fieldset>
        </form>
        <div className="shrink-0 space-y-2 border-t px-5 py-4 sm:px-8">
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" className="h-11 rounded-full px-6" disabled={pending} onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" form={formId} className="h-11 rounded-full px-8" disabled={pending}>
              {pending ? t.saving : t.save}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
