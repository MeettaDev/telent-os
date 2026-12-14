"use client";

import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { createStudent } from "@/app/(workspace)/students/actions";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  OwnerField,
  fieldLabel,
  useOwnerField,
} from "@/features/students/components/NextActionFields";
import { PossibleExistingRecordDialog } from "@/features/students/components/PossibleExistingRecordDialog";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { StudentIdentityFields } from "@/features/students/components/StudentIdentityFields";
import { studentKeys } from "@/features/students/queries";
import {
  cameInByChannels,
  createStudentInputSchema,
  heardFromOptions,
  newContactChannels,
  type CreateStudentInput,
  type CreateStudentResult,
} from "@/features/students/types/create";
import { contactPeople } from "@/features/students/types/student";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const outline = "h-11 border-primary/80 px-5 sm:px-10";
const primary = "h-11 px-5 sm:px-10";
const pill =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-full border px-4 text-sm font-semibold transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:cursor-not-allowed peer-disabled:opacity-50";
const pillOn = "border-primary bg-primary/10 text-primary-hover";
const pillOff =
  "border-input bg-card text-muted-foreground hover:text-foreground";

/** A radio group drawn as pills (or, `segmented`, as one two-part switch). Native radios keep the arrow keys. */
function Choice<T extends string>({
  name,
  legend,
  options,
  labels,
  value,
  onChange,
  segmented,
  error,
}: {
  name: string;
  legend: string;
  options: readonly T[];
  labels: Record<string, string>;
  value: T | undefined;
  onChange: (value: T) => void;
  segmented?: boolean;
  error?: string;
}) {
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className={fieldLabel}>{legend}</legend>
      <div
        className={cn(
          segmented
            ? "grid h-11 grid-cols-2 gap-1 rounded-full border bg-muted p-1"
            : "flex flex-wrap gap-2",
        )}
      >
        {options.map((option) => (
          <label key={option} className="relative flex">
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="peer sr-only"
            />
            <span
              className={cn(
                pill,
                segmented && "h-full w-full border-0",
                value === option
                  ? segmented
                    ? "bg-background text-foreground shadow-sm"
                    : pillOn
                  : segmented
                    ? "text-muted-foreground"
                    : pillOff,
              )}
            >
              {labels[option] ?? option}
            </span>
          </label>
        ))}
      </div>
      {error && <span className="block text-sm text-destructive">{error}</span>}
    </fieldset>
  );
}

export function AddStudentDialog({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.addStudent;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [failure, setFailure] = useState<CreateStudentResult | null>(null);
  const {
    control,
    register,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createStudentInputSchema),
    defaultValues: {
      name: "",
      phone: "",
      email: "",
      emailConfirm: "",
      heardFrom: null,
    },
  });

  const ownerField = useOwnerField(prefix + "owner", null, (next) =>
    setValue("ownerId", next?.id ?? null),
  );

  const save = useMutation({
    mutationFn: async (
      values: CreateStudentInput,
    ): Promise<CreateStudentResult> => {
      try {
        return await createStudent(values);
      } catch {
        return { ok: false, code: "INVALID" };
      }
    },
    onSuccess(result) {
      if (!result.ok && result.code === "OWNER_UNAVAILABLE") {
        // The picked owner was deactivated: show it on the field and refresh the options.
        void queryClient.invalidateQueries({
          queryKey: [...studentKeys.all, "staffOptions"],
          refetchType: "all",
        });
        ownerField.setError(
          dictionary.students.ownerUnavailable.replace(
            "{name}",
            () => ownerField.owner?.name ?? "",
          ),
        );
        document.getElementById(ownerField.id)?.focus();
        return;
      }
      if (!result.ok) return setFailure(result);
      toast.success(s.success);
      onClose();
      void queryClient.invalidateQueries({ queryKey: studentKeys.all });
    },
  });

  const e: Record<string, string> = s.errors;
  const message =
    failure && !failure.ok
      ? failure.code === "EMAIL_IN_USE"
        ? e.emailInUse
        : failure.code === "FORBIDDEN"
          ? e.forbidden
          : failure.code === "INVALID"
            ? e.failed
            : null
      : null;
  const formId = prefix + "form";
  const fieldError = (name: "contactChannel" | "contactPerson" | "cameInBy") =>
    errors[name] ? e.required : undefined;

  if (
    failure &&
    !failure.ok &&
    (failure.code === "NAME_MATCH" || failure.code === "STUDENT_EXISTS")
  )
    return (
      <PossibleExistingRecordDialog
        kind={failure.code === "NAME_MATCH" ? "name" : "gmail"}
        match={failure.match}
        cameInBy={getValues("cameInBy")}
        signedUp={failure.code === "STUDENT_EXISTS" ? failure.signedUp : true}
        busy={save.isPending}
        onCancel={() => setFailure(null)}
        onClose={onClose}
        onSaveNew={(reason) => {
          if (save.isPending) return;
          save.mutate({ ...getValues(), overrideReason: reason });
        }}
        returnFocus={returnFocus}
      />
    );

  return (
    <StudentDialogFrame
      title={s.title}
      description={s.intro}
      busy={save.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {message && (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button
              type="submit"
              form={formId}
              className={primary}
              disabled={save.isPending}
            >
              {save.isPending ? s.saving : s.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              className={outline}
              disabled={save.isPending}
              onClick={onClose}
            >
              {dictionary.studentWorkspace.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8"
        onSubmit={(event) => {
          const picked = ownerField.check(s.ownerPick);
          void handleSubmit(
            (values) => {
              if (save.isPending) return;
              if (!picked) return;
              setFailure(null);
              save.mutate(values);
            },
            () => undefined,
          )(event);
        }}
      >
        <fieldset
          disabled={save.isPending}
          aria-busy={save.isPending}
          className="min-w-0 space-y-4"
        >
          <StudentIdentityFields
            prefix={prefix}
            fields={{
              name: register("name"),
              email: register("email"),
              emailConfirm: register("emailConfirm"),
            }}
            errors={errors}
            labels={{
              name: s.name,
              email: s.email,
              emailConfirm: s.emailConfirm,
            }}
            messages={e}
          />
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={prefix + "phone"} className={fieldLabel}>
                {s.phone}
              </label>
              <Input
                id={prefix + "phone"}
                type="tel"
                className="h-11 px-3"
                maxLength={40}
                autoComplete="off"
                aria-invalid={!!errors.phone}
                {...register("phone")}
              />
              {errors.phone && (
                <span className="block text-sm text-destructive">
                  {e.tooLong}
                </span>
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={prefix + "channel"} className={fieldLabel}>
                {s.contactChannel}
              </label>
              <Controller
                control={control}
                name="contactChannel"
                render={({ field }) => (
                  <SelectDropdown
                    id={prefix + "channel"}
                    value={field.value ?? ""}
                    onValueChange={(value) =>
                      field.onChange(value || undefined)
                    }
                    invalid={!!errors.contactChannel}
                    emptyLabel={s.contactChannelNone}
                    options={newContactChannels.map((channel) => ({
                      value: channel,
                      label:
                        dictionary.contactHistory.options.channels[channel],
                    }))}
                  />
                )}
              />
              {errors.contactChannel && (
                <span className="block text-sm text-destructive">
                  {e.required}
                </span>
              )}
            </div>
            <Controller
              control={control}
              name="contactPerson"
              render={({ field }) => (
                <Choice
                  name={prefix + "person"}
                  legend={s.contactPerson}
                  options={contactPeople}
                  labels={dictionary.contactHistory.options.people}
                  value={field.value}
                  onChange={field.onChange}
                  segmented
                  error={fieldError("contactPerson")}
                />
              )}
            />
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={prefix + "heard"} className={fieldLabel}>
                {s.heardFrom}
              </label>
              <Controller
                control={control}
                name="heardFrom"
                render={({ field }) => (
                  <SelectDropdown
                    id={prefix + "heard"}
                    value={field.value ?? ""}
                    onValueChange={(value) => field.onChange(value || null)}
                    emptyLabel={s.heardFromNone}
                    options={heardFromOptions.map((option) => ({
                      value: option,
                      label:
                        dictionary.contactHistory.options.heardFrom[option],
                    }))}
                  />
                )}
              />
            </div>
          </div>
          <Controller
            control={control}
            name="cameInBy"
            render={({ field }) => (
              <Choice
                name={prefix + "cameInBy"}
                legend={s.cameInBy}
                options={cameInByChannels}
                labels={dictionary.contactHistory.options.channels}
                value={field.value}
                onChange={field.onChange}
                error={fieldError("cameInBy")}
              />
            )}
          />
          <OwnerField field={ownerField} label={s.owner} />
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
