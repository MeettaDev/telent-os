"use client";
import { useId, useState } from "react";
import { logPlanChangeForStudent } from "@/app/(workspace)/students/booking-actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { changeRequestCategories } from "@/features/students/types/plan";
import { useLocale } from "@/providers/locale-provider";
import { useBookingForStudentWrite } from "./useBookingForStudentWrite";

const MAX = 2000;

/** What the dialog sends, frozen at the click: the plan version and backups the page showed. */
export type LogChangeTarget = {
  planVersion: number;
  backups: { optionKey: string; label: string }[];
};

const radio =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-card px-3 py-2 text-sm hover:bg-muted/50 has-checked:border-primary has-checked:bg-primary-tint has-checked:font-semibold has-focus-visible:ring-2 has-focus-visible:ring-primary/40 has-disabled:cursor-not-allowed has-disabled:opacity-60";

/** 36.5: log a change request for the student (she is not notified). Mount per open. */
export function LogChangeRequestDialog({
  studentId,
  studentName,
  target,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  target: LogChangeTarget;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.bookingForStudent.log;
  const categories = dictionary.planChange.categories;
  const id = useId();
  const [{ planVersion, backups }] = useState(target);
  const [category, setCategory] = useState<(typeof changeRequestCategories)[number] | "">("");
  const [message, setMessage] = useState("");
  const [backup, setBackup] = useState("");
  const [touched, setTouched] = useState(false);
  const { submit, isPending, error } = useBookingForStudentWrite(
    () =>
      logPlanChangeForStudent({
        studentId,
        category: category as (typeof changeRequestCategories)[number],
        message: message.trim(),
        ...(backup ? { backupOptionKey: backup } : {}),
        expectedPlanVersion: planVersion,
      }),
    t.toast,
    onClose,
  );
  const noCategory = category === "";
  const noMessage = message.trim() === "";

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (noCategory || noMessage || isPending) return;
    void submit();
  }

  const formId = id + "form";
  return (
    <StudentDialogFrame
      title={t.title.replace("{name}", () => studentName)}
      description={t.description.replace("{version}", String(planVersion))}
      busy={isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button type="submit" form={formId} className="h-11 px-5 sm:px-10" disabled={isPending}>
              {isPending ? t.saving : t.save}
            </Button>
            <Button type="button" variant="outline" className="h-11 border-primary/80 px-5 sm:px-10" disabled={isPending} onClick={onClose}>
              {t.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form id={formId} noValidate className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8" onSubmit={onSubmit}>
        <fieldset disabled={isPending} className="min-w-0 space-y-5">
          <div role="radiogroup" aria-label={t.category} aria-describedby={touched && noCategory ? id + "cat-err" : undefined} className="space-y-2">
            <p className="text-sm font-semibold">{t.category}</p>
            {changeRequestCategories.map((key) => (
              <label key={key} className={radio}>
                <input type="radio" name={id + "cat"} value={key} checked={category === key} className="size-4 shrink-0 accent-primary" onChange={() => setCategory(key)} />
                <span className="min-w-0 wrap-anywhere">{categories[key]}</span>
              </label>
            ))}
            {touched && noCategory && (
              <p id={id + "cat-err"} role="alert" className="text-sm text-destructive">
                {t.categoryRequired}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <label htmlFor={id + "msg"} className="text-sm font-semibold">
              {t.message}
            </label>
            <Textarea
              id={id + "msg"}
              value={message}
              maxLength={MAX}
              aria-invalid={touched && noMessage}
              aria-describedby={id + "help" + (touched && noMessage ? " " + id + "err" : "")}
              onChange={(event) => setMessage(event.target.value)}
              onBlur={() => setTouched(true)}
            />
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <p id={id + "help"} className="text-muted-foreground">
                {t.messageHelp}
              </p>
              <p aria-hidden="true" className="ml-auto tabular-nums text-muted-foreground">
                {t.counter.replace("{count}", String(message.length))}
              </p>
            </div>
            {touched && noMessage && (
              <p id={id + "err"} role="alert" className="text-sm text-destructive">
                {t.messageRequired}
              </p>
            )}
          </div>
          {backups.length > 0 && (
            <div role="radiogroup" aria-label={t.backup} className="space-y-2">
              <p className="text-sm font-semibold">{t.backup}</p>
              <label className={radio}>
                <input type="radio" name={id + "backup"} value="" checked={backup === ""} className="size-4 shrink-0 accent-primary" onChange={() => setBackup("")} />
                <span>{t.noBackup}</span>
              </label>
              {backups.map((b) => (
                <label key={b.optionKey} className={radio}>
                  <input type="radio" name={id + "backup"} value={b.optionKey} checked={backup === b.optionKey} className="size-4 shrink-0 accent-primary" onChange={() => setBackup(b.optionKey)} />
                  <span className="min-w-0 wrap-anywhere">{b.label}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
