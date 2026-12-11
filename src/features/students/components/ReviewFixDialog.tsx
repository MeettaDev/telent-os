"use client";

import { useState, type FormEvent } from "react";
import { dictionaries, type Locale } from "@/common/i18n/dictionaries";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { NotifyStudentCheckbox } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import { ReviewFixReasons, chipClass, selectedClass } from "./ReviewFixReasons";
import { Textarea } from "@/components/ui/textarea";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

type Check = { id: string; label: { en: string; mm: string } };

/**
 * Fix and new-copy dialog for one document or one paper: reasons, a message in either language, what happens.
 * With `onSelectedChange` the reasons are chips staff pick here (a paper); without it they are the checks marked Fix.
 */
export function ReviewFixDialog({
  mode,
  scope,
  docName,
  checks,
  selected,
  onSelectedChange,
  other,
  onOtherChange,
  hasStaffNote,
  pending,
  onCancel,
  onSend,
}: {
  mode: "fix" | "newCopy";
  scope: "attempt" | "paper";
  /** The document or paper name in a language, for the title and the message. */
  docName: (language: Locale) => string;
  checks: Check[];
  /** Check ids chosen as reasons. */
  selected: string[];
  onSelectedChange?: (ids: string[]) => void;
  /** The Other reason, kept by the page so its chips and this dialog agree. */
  other: boolean;
  onOtherChange: (other: boolean) => void;
  hasStaffNote: boolean;
  pending: boolean;
  onCancel: () => void;
  /** Resolves to an error to show, or null when the decision is done. */
  onSend: (feedback: string, notifyStudent: boolean) => Promise<string | null>;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const copy = t.review.passport.fixDialog;
  const [language, setLanguage] = useState<Locale>(locale);
  const [edits, setEdits] = useState<Partial<Record<Locale, string>>>({});
  const [error, setError] = useState("");
  const [notify, setNotify] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const paper = scope === "paper";
  const fixes = checks.filter((check) => selected.includes(check.id));
  const template = dictionaries[language].studentWorkspace.review.passport.fixDialog;
  const lines = fixes
    .map((check) => localized(check.label, language).replace(/[.။]\s*$/, ""))
    .join("; ");
  const named = (text: string, lang: Locale) =>
    text.replace("{doc}", () => docName(lang));
  const message =
    edits[language] ??
    (fixes.length > 0
      ? named(paper ? template.templatePaper : template.template, language).replace(
          "{reasons}",
          () => lines,
        )
      : named(paper ? template.templatePaperOther : template.templateOther, language));
  const canSend =
    (fixes.length > 0 || other) &&
    message.trim().length >= 1 &&
    message.length <= 2000;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend || pending) return;
    setError((await onSend(message.trim(), mode === "fix" && notify)) ?? "");
  }

  const effects = [
    [
      copy.app,
      named(
        mode === "fix"
          ? paper
            ? copy.appFixPaper
            : copy.appFix
          : paper
            ? copy.appNewCopyPaper
            : copy.appNewCopy,
        locale,
      ),
    ],
    [copy.history, copy.historyDetail],
    ...(mode === "newCopy" && !paper
      ? [[copy.unlockedLabel, named(copy.unlocked, locale)]]
      : []),
    ...(hasStaffNote ? [[copy.staffNoteLabel, copy.staffNote]] : []),
  ];

  return (
    <DialogContent
      closeLabel={t.close}
      aria-describedby={undefined}
      className="max-h-9/10 max-w-xl p-5 max-sm:inset-0 max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none sm:p-7"
    >
      <DialogTitle className="pr-8 text-xl font-bold wrap-anywhere">
        {named(
          mode === "fix"
            ? paper ? copy.titlePaper : copy.title
            : paper ? copy.newCopyTitlePaper : copy.newCopyTitle,
          locale,
        )}
      </DialogTitle>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <ReviewFixReasons
          checks={checks}
          fixes={fixes}
          selected={selected}
          onSelectedChange={onSelectedChange}
          other={other}
          onOtherChange={onOtherChange}
          onChange={() => setError("")}
        />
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
        {mode === "fix" && (
          <NotifyStudentCheckbox
            checked={notify}
            disabled={pending}
            helper={notifyCopy.notifyHelper}
            label={notifyCopy.notifyLabel}
            onCheckedChange={setNotify}
          />
        )}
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
              disabled={!canSend || pending}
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
