import "server-only";
import { nsToMs, type MessageResponse } from "@stream-io/node-sdk";
import { attachmentSummary, type AttachmentSummary } from "@/features/inbox/lib/attachment-summary";
import { chatActionOf } from "@/features/inbox/lib/chat-actions";
import { chatEventOf, isMeettaEvent, type chatEventField, type ChatEvent } from "@/features/inbox/lib/chat-events";

// The 13.1 chat model (chat.ts re-exports it): the message shape the Inbox reads and its mapping
// from node-sdk, the gateway stream-gateway.ts implements and the Neon directory chat.ts reads.

export type ChatUser = { id: string; name: string; role: "user" | "staff" };
/** A channel message as the Inbox needs it; `at` is epoch ms. */
export type ChatMessage = {
  id: string;
  userId: string;
  text: string;
  at: number;
  deleted: boolean;
  /** Its uploaded images and files (13.2). */
  attachments: AttachmentSummary;
  /** A 13.3 event or card: from `meetta` with the chatEventField present. Never the preview, never Waiting. */
  event: boolean;
  /** An event a staff member caused (a valid payload with `actorId`): it answers the student, so it ends Waiting. */
  staffEvent?: boolean;
  /** Who reacted and when (Stream's latest 10, every user's, so viewer-independent). A staff reaction ends Waiting. */
  reactions?: { userId: string; at: number }[];
  /** A staff action card's thread preview (chatActionOf): "📎 <paper>" (13.4) or "📘 <guide>" (13.5), English titles. */
  actionPreview?: string;
};
/**
 * A student channel with its newest messages, newest first. `reads`: every member's Stream last_read
 * (user id → epoch ms, 13.6), the same for any viewer, so it stays safe in the shared cache.
 */
export type ChannelThread = { channelId: string; messages: ChatMessage[]; reads: Record<string, number> };
/** A 13.3 event message from `meetta`: fixed id, English fallback text, the payload under custom.meetta_event (same shape as meetta-v3). */
export type SystemMessage = {
  id: string;
  text: string;
  silent: boolean;
  /** 19.1: set only on a line that pushes (the student's id); without it Stream skips push. */
  mentionedUsers?: [string];
  custom: { [chatEventField]: ChatEvent };
};
export type MintedToken = { apiKey: string; userId: string; token: string; expiresAt: string };

/** The Stream calls 13.1 makes; streamGateway in stream-gateway.ts, a fake in tests. */
export type ChatGateway = {
  apiKey: string;
  /** Full create-or-replace (drops deactivation and token revocation): users new to Stream only. */
  upsertUsers(users: ChatUser[]): Promise<void>;
  /** Which of these ids exist on Stream, deactivated ones included. */
  findUsers(ids: string[]): Promise<{ id: string; deactivated: boolean }[]>;
  /** Sets name and role only; keeps deactivation and token revocation. */
  updateUsersPartial(users: ChatUser[]): Promise<void>;
  /** Creates the channel (by `meetta`) with these members when missing; returns its current member ids and frozen flag. */
  getOrCreateChannel(channelId: string, memberIds: string[]): Promise<{ memberIds: string[]; frozen: boolean }>;
  /** 16.1: nobody can send in a frozen channel; history stays. */
  setChannelFrozen(channelId: string, frozen: boolean): Promise<void>;
  addMembers(channelId: string, userIds: string[]): Promise<void>;
  removeMembers(channelId: string, userIds: string[]): Promise<void>;
  /** Every `student_chat` channel id, or only those `memberId` belongs to. */
  listChannelIds(memberId?: string): Promise<string[]>;
  /** These channels (the ones that exist) with their newest messages, read as `viewerId`. */
  channelThreads(channelIds: string[], viewerId: string): Promise<ChannelThread[]>;
  /** Sends as `meetta`; 'duplicate' when the message id already exists. */
  sendSystemMessage(channelId: string, message: SystemMessage): Promise<"sent" | "duplicate">;
  mintToken(userId: string, exp: number, iat: number): string;
  /** Tokens issued before now stop working. */
  revokeTokens(userId: string): Promise<void>;
  /** Closes the user's open connections; they can't connect until reactivated. */
  deactivateUser(userId: string): Promise<void>;
  reactivateUser(userId: string): Promise<void>;
};

/** The Neon reads chat needs. */
export type ChatDirectory = {
  /** A `role = 'student'` user, else null. `deactivated`: "deactivatedAt" is set (16.1). */
  student(id: number): Promise<{ id: number; name: string; deactivated: boolean } | null>;
  /** Users with role admin or super_admin and no deactivatedAt. */
  activeStaff(): Promise<{ id: number; name: string }[]>;
  /** A staff user (any state), else null. */
  staff(id: number): Promise<{ id: number; name: string; active: boolean } | null>;
};

/** The node-sdk message fields the Inbox reads. */
type StreamMessage = Pick<MessageResponse, "id" | "text" | "type" | "attachments" | "custom"> & {
  latest_reactions?: { user_id: string; created_at: number }[];
  user: { id: string; role?: string };
  /** Wire timestamps (epoch ns). */
  created_at: number;
  deleted_at?: number;
};

/** A node-sdk message as the Inbox needs it. */
export function chatMessageOf(m: StreamMessage): ChatMessage {
  const action = chatActionOf(m);
  const caused = isMeettaEvent(m) ? chatEventOf(m) : null;
  const staffEvent = caused !== null && "actorId" in caused && caused.actorId !== undefined;
  return {
    id: m.id,
    userId: m.user.id,
    text: m.text,
    at: nsToMs(m.created_at),
    // Only regular messages count; a deleted one comes back as type `deleted`.
    deleted: m.type !== "regular" || m.deleted_at != null,
    attachments: attachmentSummary(m.attachments),
    // The shared rule (author `meetta` + field present, parsed or not; never `silent`).
    event: isMeettaEvent(m),
    ...(staffEvent ? { staffEvent: true } : {}),
    ...(m.latest_reactions?.length
      ? { reactions: m.latest_reactions.map((r) => ({ userId: r.user_id, at: nsToMs(r.created_at) })) }
      : {}),
    ...(action ? { actionPreview: `${action.kind === "guide" ? "📘" : "📎"} ${action.title.en}` } : {}),
  };
}
