"use client";

import { useState, type FormEvent } from "react";
import { dictionaries, type Locale } from "@/common/i18n/dictionaries";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { localized } from "@/features/task-templates/labels";
import {
  decisionIssue,
  type CheckValue,
  type ReviewInput,
  type ReviewStep,
} from "@/features/students/types/review";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const chipClass =
  "h-auto min-h-9 whitespace-normal rounded-full px-3 py-1.5 text-sm";
const selectedClass =
  "border-primary bg-primary-tint font-bold text-primary-hover";

/** Request fix (a submitted attempt) and Request a new copy (an approved one): reasons, message, what happens. */
export function ReviewFixDialog({
  mode,
  checks,
  values,
  other,
  onOtherChange,
  base,
  pending,
  onCancel,
  onSend,
}: {
  mode: "fix" | "newCopy";
  checks: ReviewStep["checks"];
  /** The page's current OK / Fix marks. */
  values: Record<string, CheckValue>;
  /** The Other reason, kept by the page so its chips and this dialog agree. */
  other: boolean;
  onOtherChange: (other: boolean) => void;
  /** Everything of the decision but the reasons and message. */
  base: Pick<
    ReviewInput,
    "studentId" | "submissionId" | "expectedSequence" | "staffNote"
  >;
  pending: boolean;
  onCancel: () => void;
  /** Resolves to an error to show, or null when the decision is done. */
  onSend: (input: ReviewInput) => Promise<string | null>;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const copy = t.review.passport.fixDialog;
  const [language, setLanguage] = useState<Locale>(locale);
  const [edits, setEdits] = useState<Partial<Record<Locale, string>>>({});
  const [error, setError] = useState("");
  const fixes = checks.filter((check) => values[check.id] === "fix");
  const template = dictionaries[language].studentWorkspace.review.passport.fixDialog;
  const lines = fixes
    .map((check) => localized(check.label, language).replace(/[.။]\s*$/, ""))
    .join("; ");
  const message =
    edits[language] ??
    (fixes.length > 0
      ? template.template.replace("{reasons}", () => lines)
      : template.templateOther);

  const issue = decisionIssue(
    {
      decision: "changes_requested",
      checks: values,
      reasons: other ? ["other"] : [],
      feedback: message,
    },
    checks.map((check) => check.id),
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (issue || pending) return;
    setError(
      (await onSend({
        ...base,
        decision: "changes_requested",
        checks: values,
        reasons: other ? ["other"] : [],
        feedback: message.trim(),
      })) ?? "",
    );
  }

  const effects = [
    [copy.app, mode === "fix" ? copy.appFix : copy.appNewCopy],
    [copy.history, copy.historyDetail],
    ...(mode === "newCopy" ? [[copy.unlockedLabel, copy.unlocked]] : []),
    ...(base.staffNote ? [[copy.staffNoteLabel, copy.staffNote]] : []),
  ];

  return (
    <DialogContent
      closeLabel={t.close}
      aria-describedby={undefined}
      className="max-h-9/10 max-w-xl p-5 max-sm:inset-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none sm:p-7"
    >
      <DialogTitle className="pr-8 text-xl font-bold wrap-anywhere">
        {mode === "fix" ? copy.title : copy.newCopyTitle}
      </DialogTitle>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <fieldset className="min-w-0">
          <legend className="mb-3 text-xs font-bold uppercase text-primary-hover">
            {copy.reasons}
          </legend>
          <div className="flex flex-wrap gap-2">
            {fixes.map((check) => (
              <span
                key={check.id}
                className={buttonVariants({
                  variant: "outline",
                  className: cn(
                    chipClass,
                    selectedClass,
                    "h-auto max-w-full cursor-default text-left",
                  ),
                })}
              >
                {localized(check.label, locale)}
              </span>
            ))}
            <label>
              <input
                type="checkbox"
                checked={other}
                className="peer sr-only"
                onChange={(event) => {
                  onOtherChange(event.target.checked);
                  setError("");
                }}
              />
              <span
                className={buttonVariants({
                  variant: "outline",
                  className: cn(
                    chipClass,
                    "cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                    other && selectedClass,
                  ),
                })}
              >
                {copy.other}
              </span>
            </label>
          </div>
          {fixes.length === 0 && !other && (
            <p className="mt-2 text-xs text-muted-foreground">
              {copy.reasonsEmpty}
            </p>
          )}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="fix-message"
            className="text-xs font-bold uppercase text-primary-hover"
          >
            {copy.message}
          </label>
          <div role="group" aria-label={copy.language} className="flex gap-2">
            {(["en", "my"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                variant="outline"
                aria-pressed={language === value}
                className={cn(chipClass, language === value && selectedClass)}
                onClick={() => setLanguage(value)}
              >
                {value === "en" ? "EN" : "မြန်မာ"}
              </Button>
            ))}
          </div>
        </div>
        <Textarea
          id="fix-message"
          lang={language}
          required
          maxLength={2000}
          value={message}
          className="min-h-28 resize-y text-sm leading-5"
          onChange={(event) => {
            setError("");
            setEdits({ ...edits, [language]: event.target.value });
          }}
        />
        <section aria-labelledby="fix-effects">
          <h3
            id="fix-effects"
            className="text-xs font-bold uppercase text-primary-hover"
          >
            {copy.effects}
          </h3>
          <dl className="mt-3 grid gap-2 rounded-xl bg-muted/60 p-4 text-sm leading-5">
            {effects.map(([label, detail]) => (
              <div key={label} className="grid gap-1 sm:grid-cols-5 sm:gap-3">
                <dt className="font-semibold text-muted-foreground">{label}</dt>
                <dd className="wrap-anywhere sm:col-span-4">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="-mx-5 -mb-5 items-center justify-between gap-3 px-5 max-sm:mt-auto sm:-mx-7 sm:-mb-7 sm:px-7">
          <p className="flex-1 text-xs text-muted-foreground">{copy.audit}</p>
          <div className="ml-auto flex flex-wrap gap-2 max-sm:w-full max-sm:flex-col-reverse">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              className="text-sm"
              onClick={onCancel}
            >
              {t.cancel}
            </Button>
            <Button
              type="submit"
              disabled={issue !== null || pending}
              className="bg-orange-700 text-sm text-white hover:bg-orange-800"
            >
              {pending ? copy.sending : copy.send}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
