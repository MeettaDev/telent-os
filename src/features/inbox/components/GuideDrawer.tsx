"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useActiveGuides } from "@/features/chat-content/queries";
import { shareGuide } from "../actions";
import { useLocale } from "@/providers/locale-provider";
import { inboxKeys } from "../queries";
import { pickText } from "../lib/ask-file";
import { ActionDrawer, DrawerBody, DrawerFooter, DrawerLabel } from "./ActionDrawer";
import { GuideCard } from "./GuideCard";
import { RequestableFileRow } from "./RequestableFileRow";

const MAX_NOTE = 1000;
type Props = { open: boolean; onOpenChange: (open: boolean) => void; studentId: number; studentName: string };

/** Share a guide (13.5): pick an active guide, add a note, post the card. */
export function GuideDrawer({ open, onOpenChange, studentId, studentName }: Props) {
  const t = useLocale().dictionary.inboxWorkspace.action.guide;
  return (
    <ActionDrawer open={open} onOpenChange={onOpenChange} title={t.title} description={studentName}>
      <GuideForm studentId={studentId} studentName={studentName} onClose={() => onOpenChange(false)} />
    </ActionDrawer>
  );
}

function GuideForm({ studentId, studentName, onClose }: { studentId: number; studentName: string; onClose: () => void }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace.action.guide;
  const guides = useActiveGuides(true);
  const queryClient = useQueryClient();
  // One id per picked guide, reused on retry, so a retry posts nothing twice; a new pick gets a new id.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [deactivated, setDeactivated] = useState(false);

  const all = guides.data?.rows ?? [];
  const needle = q.trim().toLowerCase();
  const shown = needle ? all.filter((g) => `${g.title.en} ${g.title.mm}`.toLowerCase().includes(needle)) : all;
  const guide = all.find((g) => g.id === picked);
  const first = studentName.split(" ")[0] || studentName;
  const text = (v: { en: string; mm: string }) => pickText({ en: v.en, mm: v.mm || undefined }, locale);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!guide || pending) return;
    setPending(true);
    setError("");
    try {
      const result = await shareGuide({ studentId, guideId: guide.id, note: note.trim(), requestId });
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: inboxKeys.all });
        toast.success(t.shared.replace("{name}", first));
        return onClose();
      }
      if (result.code === "STUDENT_DEACTIVATED") setDeactivated(true);
      setError(
        result.code === "STUDENT_DEACTIVATED"
          ? t.errors.deactivated
          : result.code === "NOT_FOUND" || result.code === "ARCHIVED"
          ? t.errors.gone
          : result.code === "CHAT_FAILED"
              ? t.errors.chatFailed
              : result.code === "INVALID"
                ? t.errors.invalid
                : t.errors.failed,
      );
      if (result.code === "NOT_FOUND" || result.code === "ARCHIVED") {
        setPicked(null);
        void guides.refetch();
      }
    } catch {
      setError(t.errors.failed);
    }
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <DrawerBody>
        <section aria-labelledby="guide-pick">
          <DrawerLabel id="guide-pick">{t.guidesSection}</DrawerLabel>
          {guides.isPending ? (
            <div aria-busy="true" className="space-y-2">
              <LoadingStatus />
              {[0, 1, 2].map((i) => <SkeletonBlock key={i} className="h-16 rounded-2xl" />)}
            </div>
          ) : guides.isError ? (
            <div role="alert" className="space-y-2 rounded-2xl bg-destructive-tint p-4 text-destructive-foreground">
              <p className="text-sm font-medium">{t.loadError}</p>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => void guides.refetch()}>{t.retry}</Button>
            </div>
          ) : all.length === 0 ? (
            <p role="status" className="space-y-1 rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
              <span className="block">{t.empty}</span>
              <Link href="/settings/guides" className="font-semibold text-primary-hover underline">{t.emptyLink}</Link>
            </p>
          ) : (
            <div className="space-y-2">
              <Textarea aria-label={t.search} placeholder={t.search} rows={1} maxLength={120} value={q} onChange={(e) => setQ(e.target.value.replace(/\n/g, " "))} className="min-h-11 resize-none" />
              {shown.length === 0 && <p role="status" className="text-sm text-muted-foreground">{t.noResults}</p>}
              {shown.map((g) => (
                <RequestableFileRow key={g.id} title={text(g.title)} subLine={text(g.summary)} status="to_send" selected={picked === g.id} onSelect={() => { if (g.id !== picked) setRequestId(crypto.randomUUID()); setPicked(g.id); setError(""); }} />
              ))}
            </div>
          )}
        </section>
        {all.length > 0 && (
          <>
            <section aria-labelledby="guide-note">
              <DrawerLabel id="guide-note">{t.noteSection}</DrawerLabel>
              <Textarea aria-label={t.noteLabel} value={note} maxLength={MAX_NOTE} rows={3} onChange={(e) => setNote(e.target.value)} />
              <p className="mt-1 text-right text-xs text-muted-foreground" aria-live="polite">
                {t.count.replace("{count}", String(note.length)).replace("{max}", String(MAX_NOTE))}
              </p>
            </section>
            <section aria-labelledby="guide-preview">
              <DrawerLabel id="guide-preview">{t.previewSection}</DrawerLabel>
              {guide ? (
                <GuideCard align="start" title={text(guide.title)} summary={text(guide.summary)} note={note.trim() || undefined} />
              ) : (
                <p className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">{t.previewPlaceholder}</p>
              )}
            </section>
          </>
        )}
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </DrawerBody>
      <DrawerFooter>
        <Button type="submit" className="min-h-11 rounded-full px-6" disabled={!guide || pending || deactivated}>
          {pending ? t.sending : t.share.replace("{name}", first)}
        </Button>
      </DrawerFooter>
    </form>
  );
}
