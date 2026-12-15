"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { pickText, yangonDayText } from "../lib/ask-file";
import { attachmentLabel } from "../lib/attachment-label";
import { timeLabel } from "../lib/format";
import { runPlace, type ThreadMessage } from "../lib/messages";
import type { useThread } from "../hooks/useThread";
import { ActionCard } from "./ActionCard";
import { GuideCard } from "./GuideCard";
import { ThreadEvent } from "./ThreadEvent";
import { eventText } from "../lib/event-text";
import { MessageActions } from "./MessageActions";
import { MessageAttachments } from "./MessageAttachments";
import { MessageBubble } from "./MessageBubble";
import { QuoteBlock } from "./QuoteBlock";
import { ReactionPill } from "./ReactionPill";

type Props = {
  message: ThreadMessage;
  thread: ReturnType<typeof useThread>;
  nameOf: (senderId: string) => string;
  studentId: number;
  /** Show "Seen" under this staff message. */
  seen: boolean;
  onOpenImage: (index: number) => void;
  onOpenQuote: (id: string) => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** One message: bubble, attachments, quote, reactions and its hover menu. */
export function ConversationMessage({ message: m, thread, nameOf, studentId, seen, onOpenImage, onOpenQuote, onReply, onEdit, onDelete }: Props) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace;
  const [menuOpen, setMenuOpen] = useState(false);
  if (m.event)
    return (
      <div id={`msg-${m.id}`}>
        <ThreadEvent event={m.event} at={m.at} nameOf={(id) => {
            const name = nameOf(String(id));
            return name === t.staffFallback ? undefined : name;
          }} />
      </div>
    );
  if (m.action?.kind === "guide") {
    const c = t.action.card;
    return (
      <div id={`msg-${m.id}`} className="flex flex-col">
        <GuideCard
          title={pickText(m.action.title, locale)}
          summary={pickText(m.action.summary, locale)}
          // The server's plain-text fallback ("📘 <title>") is not a staff note.
          note={m.text.trim() === `📘 ${m.action.title.en}` ? undefined : m.text.trim() || undefined}
          className="[&_p]:whitespace-pre-line"
          statusLine={m.state === "sent" ? (m.seen ? c.seen : c.delivered) : undefined}
        />
        <p className="mt-1 self-end text-xs text-muted-foreground">{`${nameOf(m.senderId)} · ${timeLabel(m.at)}`}</p>
      </div>
    );
  }
  if (m.action?.kind === "file_request") {
    const c = t.action.card;
    const due = yangonDayText(m.action.dueAt);
    return (
      <div id={`msg-${m.id}`} className="flex flex-col">
        <ActionCard
          label={c.label}
          title={pickText(m.action.title, locale)}
          // The student sees the whole message, checklist lines included.
          detail={`${c.detail.replace("{date}", due)}\n${m.text}`}
          className="[&_p]:whitespace-pre-line"
          statusLine={m.state === "sent" ? (m.seen ? c.seen : c.delivered) : undefined}
          link={<Link href={`/students/${studentId}`}>{c.link}</Link>}
        />
        <p className="mt-1 self-end text-xs text-muted-foreground">{`${nameOf(m.senderId)} · ${timeLabel(m.at)}`}</p>
      </div>
    );
  }
  const canAct = m.state === "sent" && !m.deleted;
  const { joinAbove, joinBelow } = runPlace(thread.messages, m.id);
  return (
    // A run stacks tight: the list's gap shrinks to 2px above a joined bubble.
    <div id={`msg-${m.id}`} className={cn("flex flex-col", joinAbove && "-mt-2 sm:-mt-2.5")}>
      <MessageBubble
        text={m.text}
        from={m.fromStudent ? "student" : "staff"}
        meta={`${nameOf(m.senderId)} · ${timeLabel(m.at)}`}
        joinAbove={joinAbove}
        joinBelow={joinBelow}
        seenLabel={seen ? t.seen : undefined}
        editedLabel={m.edited ? t.edited : undefined}
        deletedLabel={m.deleted ? t.messageDeleted : undefined}
        sending={m.state === "sending"}
        failed={
          m.state === "failed"
            ? {
                label: t.sentFailed,
                retryLabel: t.retry,
                // A refused file can never go: no Retry until the staff member removes it.
                onRetry: m.uploads.some((u) => u.refused) ? undefined : () => thread.retry(m.id),
              }
            : undefined
        }
        attachments={
          m.images.length + m.files.length + m.uploads.length > 0 && !m.deleted ? (
            <MessageAttachments
              message={m}
              onOpenImage={onOpenImage}
              onLinkError={() => void thread.refreshLinks(m.id)}
              getFreshUrl={(index) => thread.freshUrl(m.id, index)}
              onDiscard={() => thread.discard(m.id)}
              onDropFile={(fileId) => thread.dropFile(m.id, fileId)}
              onRetry={() => thread.retry(m.id)}
              onOpenFailed={() => toast.error(t.attachOpenFailed)}
            />
          ) : undefined
        }
        quote={
          m.quote ? (
            <QuoteBlock
              author={nameOf(m.quote.senderId)}
              text={
                m.quote.deleted
                  ? t.messageDeleted
                  : m.quote.event
                    ? eventText(m.quote.event, t, locale)
                    : m.quote.text || attachmentLabel(t, { images: m.quote.images, files: m.quote.files })
              }
              onOpen={() => onOpenQuote(m.quote!.id)}
            />
          ) : undefined
        }
        reactions={
          m.reactions.length ? (
            <ReactionPill
              reactions={m.reactions}
              nameOf={nameOf}
              labels={{ pill: t.reactionPill, you: t.you, remove: t.reactionRemove }}
              onToggle={(emoji) => thread.toggleReaction(m.id, emoji)}
            />
          ) : undefined
        }
        actions={
          canAct ? (
            <MessageActions
              selected={m.reactions.filter((r) => r.mine).map((r) => r.emoji)}
              onReact={(emoji) => thread.toggleReaction(m.id, emoji)}
              onReply={onReply}
              onCopy={
                m.text
                  ? () => {
                      void navigator.clipboard.writeText(m.text).then(() => toast.success(t.copied));
                    }
                  : undefined
              }
              onEdit={m.mine ? onEdit : undefined}
              onDelete={m.mine ? onDelete : undefined}
              open={menuOpen}
              onOpenChange={setMenuOpen}
            />
          ) : undefined
        }
        onTap={canAct ? () => { if (window.matchMedia("(pointer: coarse)").matches) setMenuOpen(true); } : undefined}
      />
    </div>
  );
}
