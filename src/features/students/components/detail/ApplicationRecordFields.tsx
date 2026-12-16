"use client";

import { Controller, type UseFormReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DueDateField,
  fieldLabel,
} from "@/features/students/components/NextActionFields";
import { yangonDateDay } from "@/features/students/lib/detail-labels";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { cn } from "@/lib/utils";
import { STAFF_NOTE_MAX } from "@/features/students/lib/application-records";
import { useLocale } from "@/providers/locale-provider";
import { Choices } from "./OutcomeChoices";
import { Field } from "./OutcomeField";
import { StaffFileField } from "./StaffFileField";
import {
  type FileFieldValue,
  type FormValues,
  type SheetKind,
} from "./application-form";
import type { ApplicationRecord } from "./application-types";

/** The fields of one record sheet (feature doc 10.2, "Record sheets"); the sheet owns submit and errors. */
export function ApplicationRecordFields({
  kind,
  form,
  prefix,
  studentId,
  uploadStepId,
  existingFile,
  openPractice,
  relocks,
  onFile,
}: {
  kind: SheetKind;
  form: UseFormReturn<FormValues>;
  prefix: string;
  studentId: number;
  uploadStepId: string;
  existingFile: ApplicationRecord["files"][number] | null;
  openPractice: { startsAt: string } | null;
  /** Change result from Accepted: Not accepted would lock tuition again. */
  relocks: boolean;
  onFile: (value: FileFieldValue) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.application.sheet;
  const fieldErrors: Record<string, string> =
    dictionary.studentWorkspace.application.errors.fields;
  const {
    register,
    control,
    watch,
    formState: { errors },
  } = form;
  const err = (name: keyof FormValues) => {
    const message = errors[name]?.message;
    return message ? (fieldErrors[message] ?? fieldErrors.required) : undefined;
  };
  const describe = (name: keyof FormValues) =>
    errors[name] ? `${prefix}${name}-error` : undefined;
  const outcome = watch("outcome");
  const dateName = (
    { sent: "sentOn", interview: "interviewOn", result: "decidedOn", certificate: "receivedOn", invoice: null } as const
  )[kind];
  const date = dateName ? watch(dateName) : "";
  const invoiced = kind === "invoice" || (kind === "result" && outcome === "accepted");
  const dateLabel = {
    sent: t.sentOn,
    interview: t.interviewDate,
    result: t.decidedOn,
    certificate: t.receivedOn,
    invoice: "",
  }[kind];

  return (
    <>
      {kind === "interview" && openPractice && (
        <p className="rounded-xl bg-primary-tint px-4 py-3 text-sm">
          {t.practiceOpen.replace(
            "{day}",
            yangonDateDay(openPractice.startsAt.slice(0, 10)),
          )}
        </p>
      )}
      {kind === "result" && (
        <div className="space-y-1.5">
          <p id={prefix + "outcome-label"} className={fieldLabel}>
            {t.result}
          </p>
          <Controller
            control={control}
            name="outcome"
            render={({ field }) => (
              <Choices
                name={prefix + "outcome"}
                labelledBy={prefix + "outcome-label"}
                variant="segment"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: "accepted", label: t.accepted },
                  { value: "rejected", label: t.notAccepted },
                ]}
              />
            )}
          />
          {err("outcome") && (
            <p role="alert" className="text-sm text-destructive">
              {err("outcome")}
            </p>
          )}
        </div>
      )}
      {kind !== "invoice" && (
        <Controller
          control={control}
          name={dateName ?? "sentOn"}
          render={({ field }) => (
            <DueDateField
              id={prefix + "date"}
              label={dateLabel}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              ref={field.ref}
              getMaxDate={kind === "interview" ? undefined : yangonToday}
              error={err(dateName ?? "sentOn")}
            />
          )}
        />
      )}
      {kind === "sent" && (
        <Field
          id={prefix + "applicationNumber"}
          label={t.applicationNumber}
          hint={t.optional}
          error={err("applicationNumber")}
        >
          <Input
            id={prefix + "applicationNumber"}
            className="h-11 px-3"
            autoComplete="off"
            aria-invalid={!!errors.applicationNumber}
            aria-describedby={describe("applicationNumber")}
            {...register("applicationNumber")}
          />
        </Field>
      )}
      {kind === "result" && outcome === "rejected" && (
        <p className="rounded-xl bg-primary-tint px-4 py-3 text-sm">
          {t.rejectedNote}
        </p>
      )}
      {relocks && outcome === "rejected" && (
        <p role="status" className="text-sm text-muted-foreground">
          {t.relockNote}
        </p>
      )}
      {invoiced && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-4">
            <Field
              id={prefix + "amount"}
              label={t.amount}
              error={err("amount")}
            >
              <Input
                id={prefix + "amount"}
                inputMode="decimal"
                className="h-11 px-3"
                autoComplete="off"
                aria-invalid={!!errors.amount}
                aria-describedby={describe("amount")}
                {...register("amount")}
              />
            </Field>
            <div className="min-w-0 space-y-1.5">
              <p id={prefix + "currency-label"} className={fieldLabel}>
                {t.currency}
              </p>
              <Controller
                control={control}
                name="currency"
                render={({ field }) => (
                  <Choices
                    name={prefix + "currency"}
                    labelledBy={prefix + "currency-label"}
                    variant="segment"
                    value={field.value}
                    onChange={field.onChange}
                    options={[
                      { value: "KRW", label: "KRW" },
                      { value: "USD", label: "USD" },
                    ]}
                  />
                )}
              />
            </div>
          </div>
          <Controller
            control={control}
            name="payBy"
            render={({ field }) => (
              <DueDateField
                id={prefix + "payBy"}
                label={t.payBy}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
                getMinDate={kind === "result" && date ? () => date : undefined}
                error={err("payBy")}
              />
            )}
          />
        </>
      )}
      {(invoiced || kind === "certificate") && (
        <StaffFileField
          id={prefix + "file"}
          label={kind === "certificate" ? t.certificateFile : t.invoiceFile}
          hint={kind === "certificate" ? undefined : t.optional}
          studentId={studentId}
          stepId={uploadStepId}
          existing={existingFile}
          error={errors.fileId ? dictionary.studentWorkspace.application.errors.FILE_REQUIRED : undefined}
          onChange={onFile}
        />
      )}
      <Field
        id={prefix + "staffNote"}
        label={t.staffNote}
        hint={t.optional}
        error={err("staffNote")}
      >
        <Textarea
          id={prefix + "staffNote"}
          rows={3}
          aria-invalid={!!errors.staffNote}
          aria-describedby={describe("staffNote")}
          {...register("staffNote")}
        />
        <p
          className={cn(
            "text-end text-xs text-muted-foreground",
            watch("staffNote").trim().length > STAFF_NOTE_MAX && "text-destructive",
          )}
        >
          {watch("staffNote").trim().length}/{STAFF_NOTE_MAX}
        </p>
      </Field>
    </>
  );
}
