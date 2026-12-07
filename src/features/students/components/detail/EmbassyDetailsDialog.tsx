"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { DueDateField } from "@/features/students/components/NextActionFields";
import {
  embassyDetailsSchema,
  embassyFormOf,
  type EmbassyForm,
  type VisaAppointmentDetails,
} from "@/features/students/lib/visa-records";
import type { VisaCase } from "@/lib/server/visa-case";
import { yangonToday } from "@/shared/checklist/status";
import { useLocale } from "@/providers/locale-provider";
import { Field } from "./OutcomeField";
import { useVisaRecord } from "./useVisaRecord";
import { bankWarningFor } from "./visa-card-rows";

/** Codes after which the dialog reloads with the latest; any other refusal closes it. */
const RELOAD = "STALE";
const FIELD_ORDER = ["applicationNumber", "date", "time", "locationEn", "locationMm"] as const;

/**
 * Embassy details (feature doc 11.2): add the visa application number, Embassy date and time,
 * and location, or correct them (prefilled with the latest; `expectedLatestId` guards against a
 * second staff member's save). The look is RescheduleDialog's.
 */
export function EmbassyDetailsDialog({
  stepId,
  latest,
  visa,
  onClose,
  onStale,
  returnFocus,
}: {
  stepId: string;
  /** The case the card shows; its visa papers decide the bank warning. */
  visa: VisaCase;
  /** The latest saved record, or null for a first save. Fixed when the dialog opens. */
  latest: { id: string; details: VisaAppointmentDetails } | null;
  onClose: () => void;
  /** Another save landed: the owner refetches and remounts the dialog with the latest. */
  onStale: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const prefix = useId();
  const [initial] = useState(latest);
  const [form, setForm] = useState<EmbassyForm>(() => embassyFormOf(initial?.details ?? null));
  const [errors, setErrors] = useState<Partial<Record<keyof EmbassyForm, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const { save, pending } = useVisaRecord();
  const bankWarning = bankWarningFor(visa, form.date);

  const set = (key: keyof EmbassyForm) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setFormError(null);
  };
  const fieldMessage = (key: string) => {
    const messages: Record<string, string> = t.fieldErrors;
    return messages[key] ?? t.fieldErrors.invalid;
  };
  const errorText = (key: keyof EmbassyForm) => (errors[key] ? fieldMessage(errors[key]) : undefined);
  const errorProps = (key: keyof EmbassyForm) => ({
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `${prefix}${key}-error` : undefined,
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const parsed = embassyDetailsSchema(yangonToday(), initial ? embassyFormOf(initial.details).date : null).safeParse(form);
    if (!parsed.success) {
      const found: Partial<Record<keyof EmbassyForm, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = FIELD_ORDER.find((name) => name === issue.path[0]);
        if (key && !found[key]) found[key] = issue.message;
      }
      setErrors(found);
      const first = FIELD_ORDER.find((name) => found[name]);
      if (first) document.getElementById(prefix + first)?.focus();
      else setFormError(t.errors.INVALID);
      return;
    }
    setErrors({});
    const result = await save({
      stepId,
      kind: "visa_appointment",
      details: parsed.data,
      expectedLatestId: initial?.id ?? null,
    });
    if (!result) return;
    if (result.ok) {
      toast.success(t.saved);
      onClose();
      return;
    }
    const messages: Record<string, string> = t.errors;
    const message = messages[result.code] ?? t.errors.failed;
    if (result.code === RELOAD) {
      toast.error(message);
      onStale();
      return;
    }
    if (["STEP_NOT_OPEN", "LOCKED_AFTER_HAND_IN", "NOT_FOUND", "UNAUTHORIZED"].includes(result.code)) {
      toast.error(message);
      onClose();
      return;
    }
    setFormError(message);
  }

  const formId = prefix + "form";
  return (
    <StudentDialogFrame
      title={t.embassy.title}
      description={t.embassy.description}
      busy={pending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button type="submit" form={formId} className="h-11 px-5 sm:px-10" disabled={pending}>
              {pending ? t.saving : t.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={pending}
              onClick={onClose}
            >
              {t.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={submit}
      >
        <fieldset disabled={pending} aria-busy={pending} className="min-w-0 space-y-5">
          {bankWarning && (
            <p role="note" className="rounded-xl bg-primary-tint px-4 py-3 text-sm">
              {t.embassy.bankWarning}
            </p>
          )}
          <Field id={prefix + "applicationNumber"} label={t.embassy.applicationNumber} error={errorText("applicationNumber")}>
            <Input
              id={prefix + "applicationNumber"}
              className="h-11"
              autoComplete="off"
              value={form.applicationNumber}
              onChange={(event) => set("applicationNumber")(event.target.value)}
              {...errorProps("applicationNumber")}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            <DueDateField
              id={prefix + "date"}
              label={t.embassy.date}
              value={form.date}
              onChange={set("date")}
              getMinDate={yangonToday}
              error={errorText("date")}
            />
            <Field id={prefix + "time"} label={t.embassy.time} hint={t.embassy.timeHint} error={errorText("time")}>
              <Input
                id={prefix + "time"}
                type="time"
                className="h-11"
                value={form.time}
                onChange={(event) => set("time")(event.target.value)}
                {...errorProps("time")}
              />
            </Field>
          </div>
          <Field id={prefix + "locationEn"} label={t.embassy.locationEn} error={errorText("locationEn")}>
            <Input
              id={prefix + "locationEn"}
              className="h-11"
              value={form.locationEn}
              onChange={(event) => set("locationEn")(event.target.value)}
              {...errorProps("locationEn")}
            />
          </Field>
          <Field id={prefix + "locationMm"} label={t.embassy.locationMm} error={errorText("locationMm")}>
            <Input
              id={prefix + "locationMm"}
              className="h-11"
              value={form.locationMm}
              onChange={(event) => set("locationMm")(event.target.value)}
              {...errorProps("locationMm")}
            />
          </Field>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
