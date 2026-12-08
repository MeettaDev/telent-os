"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { addDays } from "@/features/students/lib/student-workflow";
import { useLocale } from "@/providers/locale-provider";
import { byState, dayText, dueChoices, dueRange, fileKey, isRequestable, pickText, yangonDayText } from "../lib/ask-file";
import { useAskForFile, useRequestableFiles, useUndoFileRequest } from "../queries";
import { ActionDrawer, DrawerBody, DrawerFooter, DrawerLabel } from "./ActionDrawer";
import { DueDateChips } from "./DueDateChips";
import { FilePicker } from "./FilePicker";

export const MAX_MESSAGE = 500;
const checkIds = ["names", "onePage", "clear"] as const;

type Props = { open: boolean; onOpenChange: (open: boolean) => void; studentId: number; studentName: string };

/** Ask for a file (SCREEN-009/010): asks for one paper of the student's journey, with a due date, checklist and message. */
export function AskForFileDrawer({ open, onOpenChange, studentId, studentName }: Props) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace.action.file;
  const first = studentName.split(" ")[0] || studentName;
  const undo = useUndoFileRequest(studentId);

  async function undoRequest(requestId: string) {
    try {
      const result = await undo.mutateAsync({ requestId });
      if (result.ok) toast.success(t.undone);
      else if (result.code === "STUDENT_DEACTIVATED") toast.error(dictionary.errors.studentDeactivated);
      else toast.error(result.code === "TOO_LATE" ? t.tooLate : t.undoFailed);
    } catch {
      toast.error(t.undoFailed);
    }
  }

  return (
    <ActionDrawer open={open} onOpenChange={onOpenChange} title={t.title} description={studentName}>
      <AskForm
        studentId={studentId}
        firstName={first}
        onClose={() => onOpenChange(false)}
        onSent={(requestId, dueAt) => {
          onOpenChange(false);
          toast(t.sent.replace("{name}", first).replace("{date}", yangonDayText(dueAt, locale)), {
            duration: 10_000,
            action: { label: t.undo, onClick: () => void undoRequest(requestId) },
          });
        }}
      />
    </ActionDrawer>
  );
}

function AskForm({ studentId, firstName, onSent, onClose }: { studentId: number; firstName: string; onSent: (requestId: string, dueAt: string) => void; onClose: () => void }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace.action.file;
  const files = useRequestableFiles(studentId, true);
  const ask = useAskForFile(studentId);
  // One id per drawer open, reused on retry, so a retry posts nothing twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [chosen, setChosen] = useState<string | null>(null);
  const [checks, setChecks] = useState<string[]>([]);
  const [due, setDue] = useState<number | "pick">(3);
  const [picked, setPicked] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retryable, setRetryable] = useState(false);
  const [deactivated, setDeactivated] = useState(false);
  // After CHAT_FAILED with the date set: the choices are frozen; only Retry or Cancel remain.
  const [locked, setLocked] = useState(false);

  const all = files.data?.files ?? [];
  const blocked = deactivated || Boolean(files.data?.studentDeactivated);
  // The server's Yangon date, never the browser's.
  const today = files.data?.today ?? "";
  // Preselect the first paper that can be asked for, as in the design.
  const firstOpen = byState(all.filter((f) => f.current)).find(isRequestable);
  const selectedKey = chosen ?? (firstOpen ? fileKey(firstOpen) : null);
  const selected = all.find((f) => isRequestable(f) && fileKey(f) === selectedKey);
  const dueDate = !today ? "" : due === "pick" ? picked : addDays(today, due);
  const range = today ? dueRange(today) : { min: "", max: "" };
  const ready = !blocked && Boolean(selected) && Boolean(dueDate) && dueDate >= range.min && dueDate <= range.max;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || !ready || ask.isPending) return;
    setError("");
    try {
      const result = await ask.mutateAsync({
        studentId,
        taskStepId: selected.taskStepId,
        paperId: selected.paperId ?? undefined,
        paperCode: selected.paperCode,
        dueDate,
        message: message.trim(),
        // The ticked lines go into the message as typed here.
        checks: checkIds.filter((id) => checks.includes(id)).map((id) => t.checks[id]),
        requestId,
      });
      if (result.ok) return onSent(result.requestId, result.dueAt);
      // Undone before this retry: nothing to send, close quietly.
      if (result.code === "UNDONE") return onClose();
      if (result.code === "NOT_REQUESTABLE" && locked) {
        setRetryable(false);
        return setError(t.dueAlreadySet.replace("{step}", selected ? pickText(selected.stepTitle, locale) : ""));
      }
      setRetryable(result.code === "CHAT_FAILED");
      // The id was used for another request: the next send needs a new one.
      if (result.code === "REQUEST_REUSED") setRequestId(crypto.randomUUID());
      if (result.code === "NOT_REQUESTABLE") {
        setChosen(null);
        void files.refetch();
        setError(t.notRequestable);
      } else if (result.code === "STUDENT_DEACTIVATED") {
        setDeactivated(true);
        setError("");
      } else if (result.code === "CHAT_FAILED") {
        setLocked(Boolean(result.dueAt));
        setError(result.dueAt ? t.chatFailed : t.chatUnreachable);
      }
      else setError(result.code === "INVALID" ? t.invalid : t.failed);
    } catch {
      setRetryable(true);
      setError(t.failed);
    }
  }

  const chips = !today ? [] : [
    ...dueChoices.map((days) => ({
      value: String(days),
      label: t.inDays.replace("{days}", String(days)).replace("{date}", dayText(addDays(today, days), locale)),
    })),
    { value: "pick", label: due === "pick" && picked ? dayText(picked, locale) : t.pickDate },
  ];
  // What the student reads under the title: the message (or the default line) and the ticked lines.
  const seesText = [
    message.trim() || (selected ? t.defaultMessage.replace("{title}", selected.title.en).replace("{date}", dueDate ? dayText(dueDate, "en") : "") : ""),
    ...checkIds.filter((id) => checks.includes(id)).map((id) => `• ${t.checks[id]}`),
  ].join("\n");
  const sees = selected && (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted px-4 py-3">
      <div className="min-w-0">
        <p className="text-base font-semibold wrap-anywhere">{t.seesTitle.replace("{title}", pickText(selected.title, locale))}</p>
        <p className="text-sm text-muted-foreground">{t.seesDue.replace("{date}", dueDate ? dayText(dueDate, locale) : "…")}</p>
        <p className="mt-1 whitespace-pre-line text-sm wrap-anywhere">{seesText}</p>
      </div>
      <span aria-hidden="true" className="shrink-0 text-sm font-semibold text-primary-hover">{t.seesOpen}</span>
    </div>
  );

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <DrawerBody>
        <fieldset disabled={locked} className="contents">
        <section aria-labelledby="ask-file">
          <DrawerLabel id="ask-file">{t.fileSection}</DrawerLabel>
          {blocked && (
            <p role="alert" className="mb-2 rounded-2xl bg-destructive-tint p-4 text-sm font-medium text-destructive-foreground">{t.deactivated}</p>
          )}
          {files.isPending ? (
            <div aria-busy="true" className="space-y-2">
              <LoadingStatus />
              {[0, 1, 2].map((i) => <SkeletonBlock key={i} className="h-16 rounded-2xl" />)}
            </div>
          ) : files.isError ? (
            <div role="alert" className="space-y-2 rounded-2xl bg-destructive-tint p-4 text-destructive-foreground">
              <p className="text-sm font-medium">{t.loadError}</p>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => void files.refetch()}>{dictionary.inboxWorkspace.action.retry}</Button>
            </div>
          ) : all.length === 0 ? (
            <p role="status" className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
              {files.data?.noChecklist ? t.noChecklist : t.empty}
            </p>
          ) : (
            <FilePicker disabled={blocked} files={all} selectedKey={selectedKey} onSelect={(f) => { setChosen(fileKey(f)); setError(""); }} />
          )}
        </section>
        {all.length > 0 && (
          <>
            <section aria-labelledby="ask-checks">
              <DrawerLabel id="ask-checks">{t.checklistSection}</DrawerLabel>
              {checkIds.map((id) => (
                <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={checks.includes(id)}
                    onChange={(event) => setChecks(event.target.checked ? [...checks, id] : checks.filter((c) => c !== id))}
                  />
                  {t.checks[id]}
                </label>
              ))}
            </section>
            <section aria-labelledby="ask-due">
              <DrawerLabel id="ask-due">{t.dueSection}</DrawerLabel>
              <DueDateChips
                groupLabel={t.dueSection}
                options={chips}
                value={String(due)}
                onChange={(v) => setDue(v === "pick" ? "pick" : Number(v))}
              />
              {due === "pick" && (
                <div className="mt-3">
                  <DatePicker
                    aria-label={t.pickDateLabel}
                    value={picked}
                    onChange={setPicked}
                    label={t.pickDateLabel}
                    placeholder={t.pickDatePlaceholder}
                    clearLabel={t.clearDate}
                    locale={locale === "my" ? "my-MM" : "en-US"}
                    getMinDate={() => range.min}
                    getMaxDate={() => range.max}
                  />
                </div>
              )}
              {selected && (
                <p className="mt-2 text-sm text-muted-foreground">{t.dueApplies.replace("{step}", pickText(selected.stepTitle, locale))}
                  {selected.stepDueAt ? ` · ${t.dueNow.replace("{date}", yangonDayText(selected.stepDueAt, locale))}` : ""}
                </p>
              )}
            </section>
            <section aria-labelledby="ask-message">
              <DrawerLabel id="ask-message">{t.messageSection}</DrawerLabel>
              <Textarea
                aria-label={t.messageLabel}
                placeholder={t.messagePlaceholder}
                value={message}
                maxLength={MAX_MESSAGE}
                rows={3}
                onChange={(event) => setMessage(event.target.value)}
              />
              <p className="mt-1 text-right text-xs text-muted-foreground" aria-live="polite">
                {t.count.replace("{count}", String(message.length)).replace("{max}", String(MAX_MESSAGE))}
              </p>
            </section>
            <section aria-labelledby="ask-sees">
              <DrawerLabel id="ask-sees">{t.seesSection}</DrawerLabel>
              {sees}
            </section>
          </>
        )}
        </fieldset>
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </DrawerBody>
      <DrawerFooter>
        <Button type="submit" className="min-h-11 rounded-full px-6" disabled={!ready || ask.isPending}>
          {ask.isPending ? t.sending : retryable ? dictionary.inboxWorkspace.action.retry : t.send.replace("{name}", firstName)}
        </Button>
      </DrawerFooter>
    </form>
  );
}
