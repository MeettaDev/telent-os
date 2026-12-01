"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { createStudent } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { OwnerPicker } from "@/features/students/components/OwnerPicker";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { StudentIdentityFields } from "@/features/students/components/StudentIdentityFields";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { studentKeys } from "@/features/students/queries";
import {
  createStudentInputSchema,
  type CreateStudentInput,
  type CreateStudentResult,
} from "@/features/students/types/create";
import { contactChannels } from "@/features/students/types/student";
import { useLocale } from "@/providers/locale-provider";

const outline = "h-11 border-primary/80 px-5 sm:px-10";
const primary = "h-11 px-5 sm:px-10";
const label = "block text-sm font-semibold text-muted-foreground";

export function AddStudentDialog({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const s = dictionary.students;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [owner, setOwner] = useState<{ id: number; name: string } | null>(null);
  const [ownerText, setOwnerText] = useState("");
  const [ownerError, setOwnerError] = useState(false);
  const [failure, setFailure] = useState<CreateStudentResult | null>(null);
  const {
    control,
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createStudentInputSchema),
    defaultValues: { name: "", email: "", emailConfirm: "", customAction: "" },
  });

  const save = useMutation({
    mutationFn: async (values: CreateStudentInput): Promise<CreateStudentResult> => {
      try {
        return await createStudent(values);
      } catch {
        return { ok: false, code: "INVALID" };
      }
    },
    onSuccess(result) {
      if (!result.ok) return setFailure(result);
      toast.success(s.addSuccess);
      onClose();
      void queryClient.invalidateQueries({ queryKey: studentKeys.all });
    },
  });

  const message =
    failure && !failure.ok
      ? failure.code === "EMAIL_IN_USE"
        ? s.addErrors.emailInUse
        : failure.code === "FORBIDDEN"
          ? s.addErrors.forbidden
          : failure.code === "INVALID"
            ? s.addErrors.failed
            : null
      : null;
  const formId = prefix + "form";
  const dateId = prefix + "nextCheck";
  const dateError = errors.nextCheck?.message;

  return (
    <StudentDialogFrame
      title={s.addTitle}
      description={s.addIntro}
      busy={save.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {failure && !failure.ok && failure.code === "STUDENT_EXISTS" ? (
            <div role="alert" className="space-y-1 rounded-2xl bg-amber-100/80 p-4 dark:bg-amber-950/60">
              <p className="font-semibold text-amber-900 dark:text-amber-200">{"signedUp" in failure && failure.signedUp === false ? s.addExistsNotSignedUp : s.addExists}</p>
              <Link
                href={"/students/" + failure.studentId}
                onClick={onClose}
                className="inline-block rounded-sm text-sm font-semibold text-primary-hover underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {s.addOpen}
              </Link>
            </div>
          ) : (
            message && (
              <p role="alert" className="text-sm text-destructive">
                {message}
              </p>
            )
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button type="submit" form={formId} className={primary} disabled={save.isPending}>
              {save.isPending ? s.addSaving : s.addSave}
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
          const unpicked = !!ownerText.trim() && !owner;
          setOwnerError(unpicked);
          void handleSubmit(
            (values) => {
              if (save.isPending) return;
              if (unpicked) return document.getElementById(prefix + "owner")?.focus();
              setFailure(null);
              save.mutate(values);
            },
            () => undefined,
          )(event);
        }}
      >
        <fieldset disabled={save.isPending} aria-busy={save.isPending} className="min-w-0 space-y-4">
          <StudentIdentityFields
            prefix={prefix}
            fields={{
              name: register("name"),
              email: register("email"),
              emailConfirm: register("emailConfirm"),
            }}
            errors={errors}
            labels={{ name: s.addName, email: s.addEmail, emailConfirm: s.addEmailConfirm }}
            messages={s.addErrors}
          />
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={prefix + "owner"} className={label}>
              {s.addOwner}
            </label>
            <OwnerPicker
              id={prefix + "owner"}
              value={owner}
              onChange={(next) => {
                setOwner(next);
                setOwnerError(false);
                setValue("ownerId", next?.id ?? null);
              }}
              onTextChange={(text) => {
                setOwnerText(text);
                setOwnerError(false);
              }}
              error={ownerError ? s.addOwnerPick : undefined}
              labels={{
                placeholder: s.addOwnerSearch,
                empty: s.addOwnerEmpty,
                error: s.addOwnerError,
                clear: s.addOwnerClear,
              }}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-6">
            <label className="block min-w-0 space-y-1.5 text-sm font-semibold text-muted-foreground">
              <span className="block">{s.addChannel}</span>
              <NativeSelect
                className="h-11"
                {...register("contactChannel", { setValueAs: (value) => value || undefined })}
              >
                <option value="">{s.addChannelNone}</option>
                {contactChannels.map((channel) => (
                  <option key={channel} value={channel}>
                    {s.addChannels[channel]}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={dateId} className={label}>
                {s.addDueDate}
              </label>
              <Controller
                control={control}
                name="nextCheck"
                render={({ field }) => (
                  <DatePicker
                    id={dateId}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    onChange={(value) => field.onChange(value || undefined)}
                    aria-invalid={!!dateError}
                    aria-describedby={dateError ? dateId + "-error" : undefined}
                    label={s.addDueDate}
                    locale={locale === "my" ? "my-MM" : "en-GB"}
                    placeholder={s.addPickDate}
                    clearLabel={s.addClearDate}
                    getMinDate={yangonToday}
                  />
                )}
              />
              {dateError && (
                <span id={dateId + "-error"} className="block text-sm text-destructive">
                  {s.addErrors[dateError as keyof typeof s.addErrors] ?? s.addErrors.failed}
                </span>
              )}
            </div>
          </div>
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={prefix + "customAction"} className={label}>
              {s.addNextAction}
            </label>
            <Input
              id={prefix + "customAction"}
              className="h-11 px-3"
              maxLength={200}
              autoComplete="off"
              {...register("customAction")}
            />
          </div>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
