"use client";

import { useRef, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { createGuide, createTemplate, updateGuide, updateTemplate } from "../actions";
import { chatContentKeys } from "../queries";
import type { ContentTab, GuideItem, TemplateItem } from "../types";
import { BilingualField } from "./BilingualField";

export type Editing = { tab: "guides"; row: GuideItem | null } | { tab: "templates"; row: TemplateItem | null };

const pair = (v: { en: string; mm: string } | undefined) => ({ en: v?.en ?? "", mm: v?.mm ?? "" });
// A blank Myanmar side is stored as absent, so it falls back to English.
const out = (v: { en: string; mm: string }) => ({ en: v.en.trim(), ...(v.mm.trim() ? { mm: v.mm.trim() } : {}) });

/** New / Edit for a guide (title, summary, text) or a template (label, text). Mounted only while open. */
export function ContentDialog({ editing, onClose }: { editing: Editing | null; onClose: () => void }) {
  return (
    <Dialog open={editing !== null} onOpenChange={(open) => !open && onClose()}>
      {editing && <Form key={editing.row?.id ?? "new"} editing={editing} onClose={onClose} />}
    </Dialog>
  );
}

function Form({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { dictionary } = useLocale();
  const t = dictionary.chatContent;
  const d = t.dialog;
  const queryClient = useQueryClient();
  const guide = editing.tab === "guides";
  const row = editing.row;
  const [title, setTitle] = useState(() => pair(editing.tab === "guides" ? editing.row?.title : editing.row?.label));
  const [summary, setSummary] = useState(() => pair(editing.tab === "guides" ? editing.row?.summary : undefined));
  const [body, setBody] = useState(() => pair(row?.body));
  const [showErrors, setShowErrors] = useState(false);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false); // sync guard: a double click must not create two rows
  const [error, setError] = useState<"stale" | "invalid" | "notFound" | "failed" | null>(null);

  const missing = (v: { en: string }) => (showErrors && !v.en.trim() ? d.required : undefined);
  const valid = Boolean(title.en.trim() && body.en.trim() && (!guide || summary.en.trim()));

  function invalidate() {
    const key: ContentTab = editing.tab;
    void queryClient.invalidateQueries({ queryKey: chatContentKeys[key](), refetchType: "all" });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!valid) return setShowErrors(true);
    inFlight.current = true;
    setPending(true);
    setError(null);
    let result: { ok: boolean; code?: string };
    try {
      const fields = { body: out(body) };
      result = guide
        ? row
          ? await updateGuide({ id: row.id, version: row.version, title: out(title), summary: out(summary), ...fields })
          : await createGuide({ title: out(title), summary: out(summary), ...fields })
        : row
          ? await updateTemplate({ id: row.id, version: row.version, label: out(title), ...fields })
          : await createTemplate({ label: out(title), ...fields });
    } catch {
      result = { ok: false, code: "FAILED" };
    }
    inFlight.current = false;
    setPending(false);
    if (result.ok) {
      invalidate();
      toast.success(t.success.saved);
      return onClose();
    }
    setError(result.code === "STALE" ? "stale" : result.code === "INVALID" ? "invalid" : result.code === "NOT_FOUND" ? "notFound" : "failed");
  }

  return (
    <DialogContent closeLabel={t.close} className="max-w-4xl" onInteractOutside={(e) => pending && e.preventDefault()}>
      <DialogTitle>{guide ? (row ? d.guideEdit : d.guideNew) : row ? d.templateEdit : d.templateNew}</DialogTitle>
      <DialogDescription className="mt-1 text-sm text-muted-foreground">{d.description}</DialogDescription>
      <form noValidate onSubmit={submit} className="mt-5 space-y-4">
        <fieldset disabled={pending} className="min-w-0 space-y-4">
          <BilingualField
            idPrefix="content-title"
            label={guide ? d.title : d.label}
            optionalLabel={d.optional}
            enLabel={d.enLabel}
            mmLabel={d.mmLabel}
            maxLength={guide ? 120 : 80}
            en={title.en}
            mm={title.mm}
            onEnChange={(en) => setTitle({ ...title, en })}
            onMmChange={(mm) => setTitle({ ...title, mm })}
            enError={missing(title)}
          />
          {guide && (
            <BilingualField
              idPrefix="content-summary"
              label={d.summary}
              optionalLabel={d.optional}
              enLabel={d.enLabel}
              mmLabel={d.mmLabel}
              multiline
              rows={3}
              maxLength={240}
              en={summary.en}
              mm={summary.mm}
              onEnChange={(en) => setSummary({ ...summary, en })}
              onMmChange={(mm) => setSummary({ ...summary, mm })}
              enError={missing(summary)}
            />
          )}
          <BilingualField
            idPrefix="content-body"
            label={guide ? d.body : d.templateBody}
            optionalLabel={d.optional}
            enLabel={d.enLabel}
            mmLabel={d.mmLabel}
            multiline
            rows={guide ? 10 : 5}
            maxLength={guide ? 20000 : 1000}
            en={body.en}
            mm={body.mm}
            onEnChange={(en) => setBody({ ...body, en })}
            onMmChange={(mm) => setBody({ ...body, mm })}
            enError={missing(body)}
          />
          {guide && <p className="text-xs text-muted-foreground">{d.bodyHint}</p>}
        </fieldset>
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
            <span>{t.errors[error]}</span>
            {(error === "stale" || error === "notFound") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  invalidate();
                  onClose();
                }}
              >
                {t.reload}
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            {t.cancel}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
            {pending ? t.saving : t.save}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
