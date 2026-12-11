"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { NotifyStudentCheckbox } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import type { IssueDateWindow } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { reviewDate } from "./format";

/** The issue date is accepted when it is set and inside the server's window. */
export function issueDateIssue(value: string, allowed: IssueDateWindow) {
  if (!value) return "required" as const;
  if (value < allowed.min || value > allowed.max) return "outOfWindow" as const;
  return null;
}

/**
 * The one issue-date step before approving a bank certificate (bank balance papers, visa papers). The
 * date is written once and can't change after, so the dialog says so. `error` is the server's refusal
 * (too old for the embassy date, invalid) shown under the field.
 */
export function IssueDateDialog({
  open,
  docName,
  allowed,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  /** The paper's name for the title. */
  docName: string;
  /** The accepted dates, from the paper's read model. */
  allowed: IssueDateWindow;
  pending: boolean;
  error?: string;
  onCancel: () => void;
  /** Called with the validated yyyy-MM-dd date and the Notify the student tickbox. */
  onConfirm: (issuedOn: string, notifyStudent: boolean) => void;
}) {
  const { dictionary, locale } = useLocale();
  const c = dictionary.studentWorkspace.review.issueDate;
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [notify, setNotify] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const issue = issueDateIssue(value, allowed);
  const shown =
    touched && issue
      ? c[issue]
          .replace("{min}", reviewDate(allowed.min, locale))
          .replace("{max}", reviewDate(allowed.max, locale))
      : error;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (!issue && !pending) onConfirm(value, notify);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !pending && onCancel()}>
      <DialogContent
        closeLabel={dictionary.studentWorkspace.close}
        aria-describedby={undefined}
        className="max-w-md p-5 sm:p-7"
      >
        <DialogTitle className="pr-8 text-xl font-bold wrap-anywhere">
          {c.title.replace("{doc}", docName)}
        </DialogTitle>
        <form onSubmit={submit} className="mt-5 space-y-3">
          <label
            htmlFor="issue-date"
            className="block text-xs font-bold uppercase text-primary-hover"
          >
            {c.label}
          </label>
          <DatePicker
            id="issue-date"
            value={value}
            onChange={(next) => {
              setValue(next);
              setTouched(true);
            }}
            label={c.label}
            placeholder={c.label}
            clearLabel={c.clear}
            locale={locale === "my" ? "my-MM" : "en-GB"}
            getMinDate={() => allowed.min}
            getMaxDate={() => allowed.max}
            aria-invalid={Boolean(shown)}
            aria-describedby="issue-date-help"
          />
          <p id="issue-date-help" className="text-xs text-muted-foreground">
            {c.help}{" "}
            {c.fixed}
          </p>
          <NotifyStudentCheckbox
            checked={notify}
            disabled={pending}
            helper={notifyCopy.notifyHelper}
            label={notifyCopy.notifyLabel}
            onCheckedChange={setNotify}
          />
          {shown && (
            <p role="alert" className="text-sm text-destructive">
              {shown}
            </p>
          )}
          <DialogFooter className="-mx-5 -mb-5 items-center justify-end gap-2 px-5 sm:-mx-7 sm:-mb-7 sm:px-7">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              className="text-sm"
              onClick={onCancel}
            >
              {dictionary.studentWorkspace.cancel}
            </Button>
            <Button
              type="submit"
              disabled={pending}
              className="bg-emerald-700 text-sm text-white hover:bg-emerald-800"
            >
              {c.approve}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
