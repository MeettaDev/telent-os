"use client";

import { useEffect, useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DueDateField } from "@/features/students/components/NextActionFields";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import type { FlightField, FlightForm } from "@/features/students/lib/arrival-flight";
import { Field } from "./OutcomeField";

/** The Embassy dialog's frame and fields for flight details (12.1); state and save live in FlightDetailsEditor. */

export type FlightDialogCopy = {
  title: string;
  description: string;
  departOn: string;
  departTime: string;
  landOn: string;
  landTime: string;
  orientationOn: string;
  staffNote: string;
  save: string;
  saving: string;
  cancel: string;
};

export function FlightDetailsDialog({
  copy,
  form,
  errors,
  formError,
  pending,
  onChange,
  onSubmit,
  onClose,
  returnFocus,
}: {
  copy: FlightDialogCopy;
  form: FlightForm;
  /** Already-localized message per field. */
  errors: Partial<Record<FlightField, string>>;
  formError: string | null;
  pending: boolean;
  onChange: (key: FlightField, value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const prefix = useId();
  const formId = prefix + "form";
  // A refused save puts focus on the first field with an error.
  useEffect(() => {
    document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors, formId]);
  const time = (key: "departTime" | "landTime") => (
    <Field id={prefix + key} label={copy[key]} error={errors[key]}>
      <Input
        id={prefix + key}
        type="time"
        className="h-11"
        value={form[key]}
        onChange={(event) => onChange(key, event.target.value)}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `${prefix}${key}-error` : undefined}
      />
    </Field>
  );
  const date = (key: "departOn" | "landOn" | "orientationOn") => (
    <DueDateField
      id={prefix + key}
      label={copy[key]}
      value={form[key]}
      onChange={(value) => onChange(key, value)}
      error={errors[key]}
    />
  );

  return (
    <StudentDialogFrame
      title={copy.title}
      description={copy.description}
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
              {pending ? copy.saving : copy.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 border-primary/80 px-5 sm:px-10"
              disabled={pending}
              onClick={onClose}
            >
              {copy.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={onSubmit}
      >
        <fieldset disabled={pending} aria-busy={pending} className="min-w-0 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            {date("departOn")}
            {time("departTime")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            {date("landOn")}
            {time("landTime")}
          </div>
          {date("orientationOn")}
          <Field id={prefix + "staffNote"} label={copy.staffNote} error={errors.staffNote}>
            <Textarea
              id={prefix + "staffNote"}
              rows={3}
              value={form.staffNote}
              onChange={(event) => onChange("staffNote", event.target.value)}
              aria-invalid={!!errors.staffNote}
              aria-describedby={errors.staffNote ? `${prefix}staffNote-error` : undefined}
            />
          </Field>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
