"use client";

import { useId, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { useLocale } from "@/providers/locale-provider";
import { createTopikSession, updateTopikSession } from "../actions";
import { invalidateTopikSessions } from "../queries";
import {
  topikActionErrorKey,
  topikSessionFormSchema,
  type TopikSessionForm,
  type TopikSessionRow,
} from "../schema";

type Field = keyof TopikSessionForm;

/** Add (no `session`) or edit one TOPIK session. Mounted only while open; the parent keys it by session. */
export function TopikSessionDialog({
  session,
  onClose,
}: {
  session?: TopikSessionRow;
  onClose: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.topikCalendar;
  const errorText = t.errors as Record<string, string>;
  const queryClient = useQueryClient();
  const prefix = useId();
  const pendingRef = useRef(false); // sync guard; state is stale inside handlers
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<TopikSessionForm>({
    resolver: zodResolver(topikSessionFormSchema),
    defaultValues: {
      label: session?.label ?? "",
      registrationClosesOn: session?.registrationClosesOn ?? "",
      testDate: session?.testDate ?? "",
      scoreReleaseOn: session?.scoreReleaseOn ?? "",
    },
  });

  const message = (field: Field) => {
    const key = errors[field]?.message;
    return key ? (errorText[key] ?? t.errors.invalid) : undefined;
  };

  async function onSubmit(form: TopikSessionForm) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = session
        ? await updateTopikSession({
            ...form,
            id: session.id,
            expectedVersion: session.version,
          })
        : await createTopikSession(form);
      if (result.ok) {
        await invalidateTopikSessions(queryClient);
        toast.success(session ? t.toasts.saved : t.toasts.added);
        onClose();
        return;
      }
      // Whatever the answer, the list may differ from what this dialog saw: refresh it.
      await invalidateTopikSessions(queryClient);
      if (result.error === "DUPLICATE_TEST_DATE") {
        setError("testDate", { type: "server", message: "duplicateTestDate" });
        return;
      }
      const message = errorText[topikActionErrorKey[result.error]] ?? t.errors.failed;
      // The version this dialog holds is old (or the row is gone or locked): never resend it. Close with the reason.
      if (["STALE_VERSION", "NOT_FOUND", "DATES_LOCKED"].includes(result.error)) {
        toast.error(message);
        onClose();
        return;
      }
      setFormError(message);
    } catch {
      // A lost response may still have saved: refresh so an Add shows up.
      await invalidateTopikSessions(queryClient).catch(() => undefined);
      setFormError(t.errors.failed);
    } finally {
      pendingRef.current = false;
      setIsPending(false);
    }
  }

  const today = yangonToday();
  const datePicker = (
    field: "registrationClosesOn" | "testDate" | "scoreReleaseOn",
    label: string,
    getMinDate?: () => string,
  ) => (
    <FormField id={prefix + field} label={label} error={message(field)}>
      <Controller
        control={control}
        name={field}
        render={({ field: f }) => (
          <DatePicker
            id={prefix + field}
            ref={f.ref}
            value={f.value ?? ""}
            onChange={f.onChange}
            onBlur={f.onBlur}
            label={label}
            placeholder={t.dialog.pickDate}
            clearLabel={t.dialog.clearDate}
            locale={locale === "my" ? "my-MM" : "en-US"}
            getMinDate={getMinDate}
            aria-invalid={!!errors[field]}
            aria-describedby={errors[field] ? `${prefix + field}-error` : undefined}
          />
        )}
      />
    </FormField>
  );

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pendingRef.current) onClose();
      }}
    >
      <DialogContent
        closeLabel={t.dialog.close}
        className="flex flex-col max-sm:inset-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogTitle>{session ? t.dialog.editTitle : t.dialog.addTitle}</DialogTitle>
        <form
          noValidate
          className="mt-5 flex flex-1 flex-col"
          onSubmit={(event) => handleSubmit(onSubmit)(event)}
        >
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            <FormField id={`${prefix}label`} label={t.dialog.name} error={message("label")}>
              <Input
                id={`${prefix}label`}
                autoComplete="off"
                placeholder={t.dialog.namePlaceholder}
                aria-invalid={!!errors.label}
                aria-describedby={errors.label ? `${prefix}label-error` : undefined}
                {...register("label")}
              />
            </FormField>
            {datePicker("registrationClosesOn", t.dialog.registrationCloses)}
            {datePicker("testDate", t.dialog.testDate, () => today)}
            {datePicker("scoreReleaseOn", t.dialog.scoreRelease)}
          </fieldset>
          {formError && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter className="max-sm:mt-auto">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              {t.dialog.cancel}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {isPending ? t.dialog.saving : t.dialog.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
