"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useStaffSession } from "@/common/auth/staff-session";
import { useLocale } from "@/providers/locale-provider";
import { useStaffChat } from "@/providers/staff-chat-provider";
import { useStaffList } from "@/features/staff/queries";
import { useThread } from "../hooks/useThread";
import { buildThreadItems, lastSeenStaffId, type ThreadMessage } from "../lib/messages";
import { timeLabel, dayLabel } from "../lib/format";
import type { InboxThreadDetail } from "../types";
import { Composer } from "./Composer";
import { ConversationHeader } from "./ConversationHeader";
import { MessageActions } from "./MessageActions";
import { MessageBubble } from "./MessageBubble";
import { QuoteBlock } from "./QuoteBlock";
import { ReactionChips } from "./ReactionChips";

type Props = {
  studentId: number;
  channelId: string;
  name: string;
  detail?: InboxThreadDetail;
  stepLine?: string;
  onBack: () => void;
  onInfo: () => void;
};

function useActive() {
  const [active, setActive] = useState(true);
  useEffect(() => {
    const update = () => setActive(document.visibilityState === "visible" && document.hasFocus());
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return active;
}

/** One open thread: header, messages and composer. Remount it (key) when the thread changes. */
export function Conversation({ studentId, channelId, name, stepLine, onBack, onInfo }: Props) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace;
  const session = useStaffSession();
  const chat = useStaffChat();
  const staff = useStaffList({ page: 1, pageSize: 100 });
  const me = String(session.id);
  const thread = useThread(chat.client, channelId, studentId, me);
  const active = useActive();
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const heightBefore = useRef(0);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [editing, setEditing] = useState<ThreadMessage | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<ThreadMessage | null>(null);
  const staffNames = useMemo(() => new Map(staff.data?.rows.map((row) => [String(row.id), row.name])), [staff.data]);

  const nameOf = (id: string) =>
    id === String(studentId) ? name : id === "meetta" ? t.meetta : id === me ? session.name : (staffNames.get(id) ?? t.staffFallback);
  const items = buildThreadItems(thread.messages);
  const seenId = lastSeenStaffId(thread.messages);
  const sending = thread.messages.some((m) => m.state === "sending");

  const { markRead, unreadFromStudent, ready } = thread;
  useEffect(() => {
    if (ready && active && unreadFromStudent) markRead();
  }, [ready, active, unreadFromStudent, markRead]);

  // Stay at the bottom for new messages; keep the place when older ones load above.
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    if (heightBefore.current) {
      el.scrollTop += el.scrollHeight - heightBefore.current;
      heightBefore.current = 0;
    } else if (stick.current) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  function onScroll() {
    const el = log.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 80 && thread.hasMore && !thread.loadingOlder) {
      heightBefore.current = el.scrollHeight;
      void thread.loadOlder();
    }
  }

  async function openQuote(id: string) {
    if (!(await thread.ensureLoaded(id))) return void toast.error(t.quoteUnavailable);
    setTimeout(() => document.getElementById(`msg-${id}`)?.scrollIntoView({ block: "center" }), 50);
  }

  function stopEditing() {
    setEditing(null);
    setDraft("");
    setError("");
  }

  async function submit() {
    const text = draft.trim();
    if (!text) return setError(t.editEmpty);
    if (!editing) {
      thread.send(text, replyTo?.id);
      setDraft("");
      setReplyTo(null);
      setError("");
      stick.current = true;
      return;
    }
    setSaving(true);
    const result = await thread.edit(editing.id, text);
    setSaving(false);
    if (result === "ok") return stopEditing();
    setError(result === "deleted" ? t.messageDeleted : t.editFailed);
    if (result === "deleted") stopEditing();
  }

  async function confirmDelete() {
    if (!deleting) return;
    const ok = await thread.remove(deleting.id);
    setDeleting(null);
    if (!ok) toast.error(t.deleteFailed);
  }

  function renderMessage(m: ThreadMessage) {
    const staffSide = !m.fromStudent;
    const time = timeLabel(m.at, locale);
    const canAct = m.state === "sent" && !m.deleted;
    return (
      <div id={`msg-${m.id}`} key={m.id} className="flex flex-col">
        <MessageBubble
          text={m.text}
          from={staffSide ? "staff" : "student"}
          meta={`${nameOf(m.senderId)} · ${time}`}
          seenLabel={m.id === seenId ? t.seen : undefined}
          editedLabel={m.edited ? t.edited : undefined}
          deletedLabel={m.deleted ? t.messageDeleted : undefined}
          sending={m.state === "sending"}
          failed={
            m.state === "failed"
              ? { label: t.sentFailed, retryLabel: t.retry, onRetry: () => thread.retry(m.id) }
              : undefined
          }
          quote={
            m.quote ? (
              <QuoteBlock
                author={nameOf(m.quote.senderId)}
                text={m.quote.deleted ? t.messageDeleted : m.quote.text}
                onOpen={() => void openQuote(m.quote!.id)}
              />
            ) : undefined
          }
          reactions={
            m.reactions.length ? (
              <ReactionChips
                reactions={m.reactions}
                onToggle={(emoji) => thread.toggleReaction(m.id, emoji)}
                getLabel={(r) => t.reactionLabel.replace("{emoji}", r.emoji).replace("{count}", String(r.count))}
              />
            ) : undefined
          }
          actions={
            canAct ? (
              <MessageActions
                selected={m.reactions.filter((r) => r.mine).map((r) => r.emoji)}
                onReact={(emoji) => thread.toggleReaction(m.id, emoji)}
                onReply={() => {
                  stopEditing();
                  setReplyTo(m);
                }}
                onCopy={() => {
                  void navigator.clipboard.writeText(m.text).then(() => toast.success(t.copied));
                }}
                onEdit={
                  m.mine
                    ? () => {
                        setReplyTo(null);
                        setEditing(m);
                        setDraft(m.text);
                        setError("");
                      }
                    : undefined
                }
                onDelete={m.mine ? () => setDeleting(m) : undefined}
              />
            ) : undefined
          }
        />
      </div>
    );
  }

  const banner = editing ? (
    <QuoteBlock author={t.editing} text={editing.text} onClear={stopEditing} clearLabel={t.cancelEdit} />
  ) : replyTo ? (
    <QuoteBlock
      author={t.replyingTo.replace("{name}", nameOf(replyTo.senderId))}
      text={replyTo.text}
      onClear={() => setReplyTo(null)}
      clearLabel={t.cancelReply}
    />
  ) : undefined;

  const unavailable = chat.status === "denied" || chat.status === "error" || thread.failed;
  const loading = !unavailable && (chat.status === "connecting" || !thread.ready);

  return (
    <Card className="min-h-0 min-w-0 overflow-hidden md:col-span-3 md:flex xl:col-span-6">
      <ConversationHeader
        name={name}
        initial={name.charAt(0).toUpperCase()}
        stepLine={stepLine}
        activeNowLabel={thread.studentOnline ? t.activeNow : undefined}
        openStudentHref={`/students/${studentId}`}
        openStudentLabel={t.openStudent}
        onBack={onBack}
        backLabel={t.back}
        onInfo={onInfo}
        infoLabel={t.info}
      />
      {thread.offline && (
        <p role="status" className="shrink-0 bg-warning/10 px-4 py-1.5 text-xs font-semibold text-warning">
          {t.offline}
        </p>
      )}
      <div
        ref={log}
        role="log"
        aria-label={t.transcript}
        aria-busy={loading}
        tabIndex={0}
        onScroll={onScroll}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain border-y bg-muted/45 p-4 focus-visible:-outline-offset-2 focus-visible:outline-ring lg:p-5"
      >
        {loading && (
          <div className="flex flex-col gap-3">
            <LoadingStatus />
            <SkeletonBlock className="h-12 w-2/3" />
            <SkeletonBlock className="ml-auto h-12 w-1/2" />
            <SkeletonBlock className="h-12 w-3/5" />
          </div>
        )}
        {unavailable && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-sm text-destructive">
              {chat.status === "denied" ? t.chatDenied : t.chatError}
            </p>
            {thread.failed && chat.status === "ready" && (
              <Button type="button" size="sm" variant="outline" onClick={thread.reload}>
                {t.retryLoad}
              </Button>
            )}
          </div>
        )}
        {thread.loadingOlder && <p className="text-center text-xs text-muted-foreground">{t.loadMore}</p>}
        {thread.ready && items.length === 0 && <p className="text-sm text-muted-foreground">{t.emptyThread}</p>}
        {items.map((item) =>
          item.kind === "date" ? (
            <p key={item.key} className="self-center rounded-full bg-muted px-3 py-0.5 text-xs text-muted-foreground">
              {dayLabel(item.at, locale)}
            </p>
          ) : (
            renderMessage(item.message)
          ),
        )}
      </div>
      <Composer
        value={draft}
        onChange={(value) => {
          setDraft(value);
          setError("");
        }}
        onSubmit={() => void submit()}
        busy={sending || saving}
        banner={banner}
        editing={Boolean(editing)}
        error={error}
        focusKey={editing?.id ?? replyTo?.id}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t.deleteTitle}
        description={t.deleteBody}
        confirmLabel={t.deleteConfirm}
        cancelLabel={t.deleteCancel}
        onConfirm={() => void confirmDelete()}
      />
    </Card>
  );
}
