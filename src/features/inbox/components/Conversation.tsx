"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { useStaffSession } from "@/common/auth/staff-session";
import { useLocale } from "@/providers/locale-provider";
import { useStaffChat } from "@/providers/staff-chat-provider";
import { useStaffList } from "@/features/staff/queries";
import { useAttachmentPicker } from "../hooks/useAttachmentPicker";
import { useActive } from "../hooks/useActive";
import { useKeepBottom } from "../hooks/useKeepBottom";
import { MAX_LENGTH } from "../hooks/useThreadActions";
import { useThread } from "../hooks/useThread";
import { acceptedExtensions } from "../lib/attachment-accept";
import { attachmentLabel } from "../lib/attachment-label";
import { buildThreadItems, lastSeenStaffId, type ThreadMessage } from "../lib/messages";
import { dayLabel } from "../lib/format";
import type { InboxThreadDetail } from "../types";
import { AttachmentStrip, DropOverlay } from "./AttachmentStrip";
import { Composer } from "./Composer";
import { ComposerActions } from "./ComposerActions";
import { ConversationHeader } from "./ConversationHeader";
import { ConversationDelete } from "./ConversationDelete";
import { ConversationMessage } from "./ConversationMessage";
import { ConversationStatus } from "./ConversationStatus";
import { ConversationPreview, type PreviewState } from "./ConversationPreview";
import { QuoteBlock } from "./QuoteBlock";

type Props = {
  studentId: number;
  channelId: string;
  name: string;
  image?: string | null;
  stepLoading?: boolean;
  detail?: InboxThreadDetail;
  stepLine?: string;
  /** The student has an active journey (Book a call is allowed); unknown while loading counts as yes. */
  canBook?: boolean;
  /** Phone: opens the conversation list drawer. */
  onList: () => void;
  onInfo: () => void;
};

/** One open thread: header, messages and composer. Remount it (key) when the thread changes. */
export function Conversation({ studentId, channelId, name, image, stepLoading, stepLine, canBook = true, onList, onInfo }: Props) {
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
  useKeepBottom(log, stick);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [editing, setEditing] = useState<ThreadMessage | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<ThreadMessage | null>(null);
  const [preview, setPreview] = useState<PreviewState>(null);
  const picker = useAttachmentPicker();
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
    const files = picker.files;
    const hasAttachments = Boolean(editing && editing.images.length + editing.files.length > 0);
    if (!text && !hasAttachments && files.length === 0) return setError(t.editEmpty);
    if (!editing) {
      thread.send(text, replyTo?.id, picker.take());
      setDraft("");
      setReplyTo(null);
      setError("");
      stick.current = true;
      return;
    }
    setSaving(true);
    const result = await thread.edit(editing.id, text, hasAttachments);
    setSaving(false);
    if (result === "ok") return stopEditing();
    setError(result === "deleted" ? t.messageDeleted : t.editFailed);
    if (result === "deleted") stopEditing();
  }

  const banner = editing ? (
    <QuoteBlock
      author={t.editing}
      text={editing.text || attachmentLabel(t, { images: editing.images.length, files: editing.files.length })}
      onClear={stopEditing} clearLabel={t.cancelEdit}
    />
  ) : replyTo ? (
    <QuoteBlock
      author={t.replyingTo.replace("{name}", nameOf(replyTo.senderId))}
      text={replyTo.text || attachmentLabel(t, { images: replyTo.images.length, files: replyTo.files.length })}
      onClear={() => setReplyTo(null)}
      clearLabel={t.cancelReply}
    />
  ) : undefined;

  const unavailable = chat.status === "denied" || chat.status === "error" || thread.failed;
  const loading = !unavailable && (chat.status === "connecting" || !thread.ready);

  return (
    <Card className="relative min-h-0 min-w-0 overflow-hidden rounded-3xl border-0 shadow-none md:col-span-3 md:flex xl:col-span-6" {...picker.dropZone}>
      <ConversationHeader
        name={name}
        studentId={studentId}
        image={image}
        stepLoading={stepLoading}
        stepLine={stepLine}
        activeNowLabel={thread.studentOnline ? t.activeNow : undefined}
        openStudentHref={`/students/${studentId}`}
        openStudentLabel={t.openStudent}
        onList={onList}
        listLabel={t.openList}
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
        className="inbox-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-3 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-3 sm:p-4 lg:p-5"
      >
        <ConversationStatus
          loading={loading}
          unavailable={unavailable}
          denied={chat.status === "denied"}
          canRetry={thread.failed && chat.status === "ready"}
          onRetry={thread.reload}
        />
        {thread.loadingOlder && <p className="text-center text-xs text-muted-foreground">{t.loadMore}</p>}
        {thread.ready && items.length === 0 && <p className="text-sm text-muted-foreground">{t.emptyThread}</p>}
        {items.map((item) =>
          item.kind === "date" ? (
            <p key={item.key} className="self-center rounded-full bg-muted/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground/80">
              {dayLabel(item.at, locale)}
            </p>
          ) : (
            <ConversationMessage
              key={item.key}
              message={item.message}
              thread={thread}
              nameOf={nameOf}
              studentId={studentId}
              seen={item.message.id === seenId}
              onOpenImage={(index) => setPreview({ id: item.message.id, index })}
              onOpenQuote={(id) => void openQuote(id)}
              onReply={() => {
                stopEditing();
                setReplyTo(item.message);
              }}
              onEdit={() => {
                setReplyTo(null);
                setEditing(item.message);
                setDraft(item.message.text);
                setError("");
              }}
              onDelete={() => setDeleting(item.message)}
            />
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
        actions={!editing && <ComposerActions
            studentId={studentId}
            studentName={name}
            canBook={canBook}
            onInsert={(text) => setDraft((d) => (d.trim() ? `${d}\n${text}` : text).slice(0, MAX_LENGTH))}
          />}
        banner={banner}
        editing={Boolean(editing)}
        error={error || picker.error}
        focusKey={editing?.id ?? replyTo?.id}
        canSend={Boolean(draft.trim()) || picker.files.length > 0 || Boolean(editing && editing.images.length + editing.files.length > 0)}
        onAttach={editing ? undefined : picker.add}
        accept={acceptedExtensions}
        attachLabel={t.attach}
        attachments={
          !editing && picker.files.length > 0 ? (
            <AttachmentStrip
              items={picker.files.map((f) => ({
                id: f.id,
                name: f.name,
                kind: f.kind,
                uri: f.previewUrl ?? "",
                size: f.size,
              }))}
              onRemove={picker.remove}
              removeLabel={(name) => t.attachRemove.replace("{name}", name)}
              failedLabel={t.attachFailed}
              retryLabel={t.retry}
            />
          ) : undefined
        }
      />
      <DropOverlay active={picker.dragging} label={t.attachDrop} />
      <ConversationPreview preview={preview} onChange={setPreview} messages={thread.messages} freshUrl={thread.freshUrl} />
      <ConversationDelete message={deleting} onClose={() => setDeleting(null)} remove={thread.remove} />
    </Card>
  );
}
