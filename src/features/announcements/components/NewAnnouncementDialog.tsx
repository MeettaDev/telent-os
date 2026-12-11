"use client";

import { useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { sendAnnouncement } from "../actions";
import { endSession, invalidateAnnouncements, useRecipientsCount } from "../queries";
import { sentMessage } from "../sent-message";
import {
  announcementFormSchema,
  BODY_MAX,
  charCount,
  TITLE_MAX,
  type SendAnnouncementResult,
} from "../schemas";

/** What stops the dialog closing: a send in flight, or a send whose answer never came. */
type Guard = { sending: boolean; unconfirmed: boolean };
type Notice = "failed" | "unknown" | "alreadySent" | null;

/**
 * Write, then confirm, then send. The request key is made when the dialog opens (the body mounts with it)
 * and kept through every retry; reopening makes a new one. Nothing closes while sending.
 */
export function NewAnnouncementDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useLocale().dictionary.announcements;
  const guard = useRef<Guard>({ sending: false, unconfirmed: false });
  const [askClose, setAskClose] = useState(false);
  const setGuard = (patch: Partial<Guard>) => {
    Object.assign(guard.current, patch);
  };
  const requestClose = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (guard.current.sending) return;
    if (guard.current.unconfirmed) return setAskClose(true);
    onOpenChange(false);
  };
  return (
    <>
      <Dialog open={open} onOpenChange={requestClose}>
        <DialogContent closeLabel={t.close} className="max-w-xl">
          <DialogTitle className="sr-only">{t.new}</DialogTitle>
          <DialogDescription className="sr-only">{t.form.description}</DialogDescription>
          <Body setGuard={setGuard} onClose={() => requestClose(false)} onDone={() => onOpenChange(false)} />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={askClose}
        onOpenChange={setAskClose}
        title={t.close}
        description={t.closeUnconfirmed}
        cancelLabel={t.form.back}
        confirmLabel={t.close}
        tone="default"
        onConfirm={() => {
          setAskClose(false);
          setGuard({ unconfirmed: false });
          onOpenChange(false);
        }}
      />
    </>
  );
}

function Body({
  setGuard,
  onClose,
  onDone,
}: {
  setGuard: (patch: Partial<Guard>) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useLocale().dictionary.announcements;
  const queryClient = useQueryClient();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [view, setView] = useState<"write" | "confirm">("write");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [touched, setTouched] = useState({ title: false, body: false });
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const busy = useRef(false);
  const titleId = useId();
  const bodyId = useId();

  const parsed = announcementFormSchema.safeParse({ title, body });
  const errorFor = (field: "title" | "body") => {
    if (!touched[field] || parsed.success) return undefined;
    const issue = parsed.error.issues.find((item) => item.path[0] === field);
    if (!issue) return undefined;
    const key = issue.message as "required" | "tooLong" | "lineBreak";
    return (t.errors[key] ?? t.errors.required).replace(
      "{max}",
      String(field === "title" ? TITLE_MAX : BODY_MAX),
    );
  };

  async function send() {
    if (busy.current || !parsed.success) return;
    busy.current = true;
    setGuard({ sending: true });
    setSending(true);
    setNotice(null);
    let result: SendAnnouncementResult | null = null;
    try {
      result = await sendAnnouncement({ requestKey, ...parsed.data });
    } catch {
      // No answer (network, timeout, server stopped): it may or may not have been sent.
      setGuard({ unconfirmed: true });
      setNotice("unknown");
      void invalidateAnnouncements(queryClient);
    }
    busy.current = false;
    setGuard({ sending: false });
    setSending(false);
    if (!result) return;
    if ("error" in result) {
      if (result.error === "UNAUTHORIZED") return void endSession(queryClient);
      if (result.error === "ALREADY_SENT") {
        setGuard({ unconfirmed: false });
        setNotice("alreadySent");
        void invalidateAnnouncements(queryClient);
        return;
      }
      setNotice("failed");
      return;
    }
    setGuard({ unconfirmed: false });
    void invalidateAnnouncements(queryClient);
    toast.success(sentMessage(result, t));
    onDone();
  }

  const banner =
    notice === "failed"
      ? t.sendError
      : notice === "unknown"
        ? t.sendUnknown
        : notice === "alreadySent"
          ? t.alreadySent
          : null;

  return (
    <div aria-busy={sending}>
      {banner && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-destructive/30 bg-destructive-tint px-3 py-2 text-sm text-destructive-foreground"
        >
          {banner}
        </div>
      )}
      {view === "write" ? (
        <div className="space-y-4">
          <FormField id={titleId} label={t.form.title} error={errorFor("title")}>
            <Input
              id={titleId}
              value={title}
              autoComplete="off"
              aria-invalid={Boolean(errorFor("title"))}
              aria-describedby={`${titleId}-error ${titleId}-count`}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => setTouched((state) => ({ ...state, title: true }))}
            />
            <Counter id={`${titleId}-count`} value={title} max={TITLE_MAX} />
          </FormField>
          <FormField id={bodyId} label={t.form.message} error={errorFor("body")}>
            <Textarea
              id={bodyId}
              value={body}
              rows={6}
              aria-invalid={Boolean(errorFor("body"))}
              aria-describedby={`${bodyId}-error ${bodyId}-count`}
              onChange={(event) => setBody(event.target.value)}
              onBlur={() => setTouched((state) => ({ ...state, body: true }))}
            />
            <Counter id={`${bodyId}-count`} value={body} max={BODY_MAX} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button
              type="button"
              disabled={!parsed.success}
              onClick={() => setView("confirm")}
            >
              {t.form.continue}
            </Button>
          </DialogFooter>
        </div>
      ) : (
        <Confirm
          title={parsed.success ? parsed.data.title : title}
          message={parsed.success ? parsed.data.body : body}
          sending={sending}
          alreadySent={notice === "alreadySent"}
          onBack={() => setView("write")}
          onClose={onClose}
          onSend={() => void send()}
        />
      )}
    </div>
  );
}

function Counter({ id, value, max }: { id: string; value: string; max: number }) {
  const t = useLocale().dictionary.announcements;
  const count = charCount(value.trim());
  return (
    <p
      id={id}
      className={`text-right text-xs tabular-nums ${count > max ? "text-destructive" : "text-muted-foreground"}`}
    >
      {t.form.counter.replace("{n}", String(count)).replace("{max}", String(max))}
    </p>
  );
}

function Confirm({
  title,
  message,
  sending,
  alreadySent,
  onBack,
  onClose,
  onSend,
}: {
  title: string;
  message: string;
  sending: boolean;
  alreadySent: boolean;
  onBack: () => void;
  onClose: () => void;
  onSend: () => void;
}) {
  const t = useLocale().dictionary.announcements;
  // Read each time this view opens (the hook mounts with it).
  const count = useRecipientsCount();
  const n = count.data?.count;
  const noStudents = n === 0;
  return (
    <div>
      <h2 className="flex items-center gap-2 pr-8 text-lg font-bold">
        {n === undefined ? (
          <>
            <LoaderCircle
              aria-hidden="true"
              className="size-5 animate-spin motion-reduce:animate-none"
            />
            <span className="sr-only">{t.confirm.counting}</span>
            <span aria-hidden="true">{t.confirm.title.replace("{n}", "…")}</span>
          </>
        ) : (
          t.confirm.title.replace("{n}", String(n))
        )}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">{t.confirm.body}</p>
      {count.isError && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center gap-3 text-sm text-destructive-foreground"
        >
          {t.countError}
          <Button type="button" size="sm" variant="outline" onClick={() => void count.refetch()}>
            {t.retry}
          </Button>
        </div>
      )}
      {noStudents && (
        <p role="alert" className="mt-3 text-sm text-destructive-foreground">
          {t.noStudents}
        </p>
      )}
      <section
        aria-label={t.confirm.preview}
        className="mt-4 rounded-xl border bg-muted/40 p-4"
      >
        <p className="truncate font-semibold">{title}</p>
        <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm text-muted-foreground">
          {message}
        </p>
      </section>
      <DialogFooter>
        {alreadySent ? (
          <Button type="button" onClick={onClose}>
            {t.close}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" disabled={sending} onClick={onBack}>
              {t.form.back}
            </Button>
            <Button
              type="button"
              disabled={sending || n === undefined || noStudents}
              onClick={onSend}
            >
              {sending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {t.form.send}
            </Button>
          </>
        )}
      </DialogFooter>
    </div>
  );
}
