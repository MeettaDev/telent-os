import "server-only";
import { nsToMs, StreamClient, type ReadStateResponse } from "@stream-io/node-sdk";
import { chatActionField } from "@/features/inbox/lib/chat-actions";
import type { AttachmentGateway } from "./chat-attachments";
import type { ActionGateway } from "./chat-actions";
import { chatMessageOf, type ChannelThread, type ChatGateway, type SystemMessage } from "./chat-model";
import { prop } from "./pg-errors";

// The one Stream (node-sdk) adapter of telent-os: the client from env, the error predicates and the
// gateways chat.ts, chat-actions.ts and chat-attachments.ts take. Each feature tests against a fake
// of its gateway type; this module itself is checked against the dev Stream app during UAT.
// Env (server only): STREAM_API_KEY, STREAM_API_SECRET.

export const CHANNEL_TYPE = "student_chat";
export const SYSTEM_USER_ID = "meetta";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** STREAM_API_SECRET; keys the fixed message ids. */
export const secret = () => required("STREAM_API_SECRET");

let shared: { apiKey: string; client: StreamClient } | null = null;
/** One client per process, built on first use so a missing env fails inside the caller's try. */
function streamClient() {
  if (shared) return shared;
  const apiKey = required("STREAM_API_KEY");
  shared = { apiKey, client: new StreamClient(apiKey, secret()) };
  return shared;
}

/** Stream's "doesn't exist": HTTP 404 (node-sdk puts it in metadata.responseCode), or error code 16 (sent with other statuses too). */
export const isNotFound = (error: unknown) =>
  prop(prop(error, "metadata"), "responseCode") === 404 || prop(error, "code") === 16;

/**
 * A send refused because the channel is frozen (same rule as meetta-v3 isStreamFrozen). Stream has no
 * dedicated code for it, so: a Stream API error (numeric `code`) whose message names the frozen channel.
 */
export const isFrozen = (error: unknown) =>
  typeof prop(error, "code") === "number" && /frozen/i.test(String(prop(error, "message")));

/**
 * A log tag for a Stream (or any) error: name and code, plus the HTTP status and the underlying
 * cause's code when present. node-sdk wraps timeouts and network failures in a code-less error with
 * a generic message, so without the cause they all read "error=Error code=none". Never the message:
 * it can carry ids, URLs or names.
 */
export const errorTag = (error: unknown) => {
  const status = prop(prop(error, "metadata"), "responseCode");
  const cause = prop(error, "cause");
  const causeCode = prop(cause, "code") ?? prop(prop(cause, "cause"), "code") ?? prop(cause, "name");
  return [
    `error=${String(prop(error, "name") ?? "unknown")} code=${String(prop(error, "code") ?? "none")}`,
    ...(typeof status === "number" ? [`status=${status}`] : []),
    ...(typeof causeCode === "string" || typeof causeCode === "number" ? [`cause=${causeCode}`] : []),
  ].join(" ");
};

/** Stream: code 4 "message with id ... already exists". */
export const isDuplicateId = (error: unknown) =>
  prop(error, "code") === 4 && /already exists/i.test(String(prop(error, "message")));

const channelOf = (client: StreamClient, channelId: string) => client.chat.channel(CHANNEL_TYPE, channelId);

type SendRequest = {
  message: { id: string; text: string; user_id: string; silent?: boolean; mentioned_users?: string[]; custom: Record<string, unknown> };
  skip_push?: true;
};

/** Sends one message with a fixed id; 'duplicate' when the id exists already. Throws Stream's other errors. */
async function sendMessage(client: StreamClient, channelId: string, request: SendRequest): Promise<"sent" | "duplicate"> {
  try {
    await channelOf(client, channelId).sendMessage(request);
    return "sent";
  } catch (error) {
    if (isDuplicateId(error)) return "duplicate";
    throw error;
  }
}

/** The message (soft-deleted included), or null when Stream has none. */
async function getMessage(client: StreamClient, id: string) {
  try {
    const { message } = await client.chat.getMessage({ id, show_deleted_message: true });
    return { ...message, deleted: message.type === "deleted" || message.deleted_at != null };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** 19.1: a line pushes only when it mentions the student (chat-events.ts decides); otherwise skip_push. */
export function systemMessageRequest({ id, text, silent, mentionedUsers, custom }: SystemMessage): SendRequest {
  const message = { id, text, silent, user_id: SYSTEM_USER_ID };
  return mentionedUsers
    ? { message: { ...message, mentioned_users: [...mentionedUsers], custom } }
    : { message: { ...message, custom }, skip_push: true };
}

type DeviceApi = {
  listDevices(request: { user_id?: string }): Promise<{ devices: { id: string }[] }>;
  deleteDevice(request: { id: string; user_id?: string }): Promise<unknown>;
};

/** 19.1: removes every Stream push device of the user (student deactivation). Throws Stream's errors. */
export async function removeDevices(api: DeviceApi, userId: number): Promise<void> {
  const user_id = String(userId);
  const { devices } = await api.listDevices({ user_id });
  for (const { id } of devices) await api.deleteDevice({ id, user_id });
}

/** removeDevices on the env client. */
export const removeStudentDevices = (studentId: number) => removeDevices(streamClient().client, studentId);

// --- 13.1 chat (chat.ts) ---

// Stream's queryChannels page size limit.
const PAGE = 30;
// Enough to find the newest non-deleted message behind a run of deleted ones; also the 13.6 unread window.
const MESSAGES_PER_CHANNEL = 25;
// Stream returns read states only for the members it returns (live check 2026-12-11).
// shortcut: past 100 members a staff member's read state is dropped and counts from the beginning; page members then.
const MEMBER_LIMIT = 100;

/** 13.6: every member's last_read as user id → epoch ms. */
export const readsOf = (read: Pick<ReadStateResponse, "user" | "last_read">[] = []): Record<string, number> =>
  Object.fromEntries(read.map((r) => [r.user.id, nsToMs(r.last_read)]));

export function streamGateway(): ChatGateway {
  const { apiKey, client } = streamClient();
  const channel = (channelId: string) => channelOf(client, channelId);

  return {
    apiKey,
    async upsertUsers(users) {
      await client.upsertUsers(users.map(({ id, name, role }) => ({ id, name, role })));
    },
    async findUsers(ids) {
      const { users } = await client.queryUsers({
        // Deactivated users count as existing, so they are never full-upserted.
        payload: { filter_conditions: { id: { $in: ids } }, include_deactivated_users: true, limit: ids.length },
      });
      return users.map((u) => ({ id: u.id, deactivated: Boolean(u.deactivated_at) }));
    },
    async updateUsersPartial(users) {
      await client.updateUsersPartial({ users: users.map(({ id, name, role }) => ({ id, set: { name, role } })) });
    },
    // Members are always `channel_member`, same as meetta-v3: staff delete-own comes from the
    // `staff` user role's grants, never from channel_moderator. Reconciling compares membership
    // only and never changes roles.
    async getOrCreateChannel(channelId, memberIds) {
      const response = await channel(channelId).getOrCreate({
        data: {
          created_by_id: SYSTEM_USER_ID,
          members: memberIds.map((user_id) => ({ user_id, channel_role: "channel_member" })),
        },
        state: true,
        members: { limit: 100 },
        messages: { limit: 0 },
      });
      return {
        memberIds: response.members.map((member) => member.user_id),
        frozen: Boolean(response.channel?.frozen),
      };
    },
    async setChannelFrozen(channelId, frozen) {
      await channel(channelId).updateChannelPartial({ set: { frozen } });
    },
    async addMembers(channelId, userIds) {
      await channel(channelId).update({ add_members: userIds.map((user_id) => ({ user_id, channel_role: "channel_member" })) });
    },
    async removeMembers(channelId, userIds) {
      await channel(channelId).update({ remove_members: userIds });
    },
    async listChannelIds(memberId) {
      const ids: string[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { channels } = await client.chat.queryChannels({
          filter_conditions: { type: CHANNEL_TYPE, ...(memberId ? { members: { $in: [memberId] } } : {}) },
          sort: [{ field: "created_at", direction: 1 }],
          limit: PAGE,
          offset,
          message_limit: 0,
          member_limit: 0,
          user_id: SYSTEM_USER_ID,
        });
        for (const entry of channels) if (entry.channel) ids.push(entry.channel.id);
        if (channels.length < PAGE) return ids;
      }
    },
    async channelThreads(channelIds, viewerId) {
      const threads: ChannelThread[] = [];
      for (let start = 0; start < channelIds.length; start += PAGE) {
        const { channels } = await client.chat.queryChannels({
          filter_conditions: { type: CHANNEL_TYPE, id: { $in: channelIds.slice(start, start + PAGE) } },
          limit: PAGE,
          message_limit: MESSAGES_PER_CHANNEL,
          member_limit: MEMBER_LIMIT,
          user_id: viewerId,
        });
        for (const entry of channels) {
          if (!entry.channel) continue;
          threads.push({
            channelId: entry.channel.id,
            // Stream sends them oldest first.
            messages: entry.messages.map(chatMessageOf).reverse(),
            reads: readsOf(entry.read),
          });
        }
      }
      return threads;
    },
    sendSystemMessage: (channelId, message) => sendMessage(client, channelId, systemMessageRequest(message)),
    mintToken(userId, exp, iat) {
      return client.generateUserToken({ user_id: userId, exp, iat });
    },
    async revokeTokens(userId) {
      await client.updateUsersPartial({
        users: [{ id: userId, set: { revoke_tokens_issued_before: new Date().toISOString() } }],
      });
    },
    async deactivateUser(userId) {
      await client.deactivateUser({ user_id: userId, created_by_id: SYSTEM_USER_ID });
    },
    async reactivateUser(userId) {
      await client.reactivateUser({ user_id: userId, created_by_id: SYSTEM_USER_ID, restore_messages: false });
    },
  };
}

// --- 13.4/13.5 action cards (chat-actions.ts) ---

export function streamActionGateway(): ActionGateway {
  const { client } = streamClient();
  return {
    sendCard: (channelId, { id, text, userId, action }) =>
      sendMessage(client, channelId, { message: { id, text, user_id: userId, custom: { [chatActionField]: action } } }),
    async getCard(id) {
      const message = await getMessage(client, id);
      if (!message) return null;
      return {
        cid: message.cid,
        userId: message.user.id,
        createdAt: nsToMs(message.created_at),
        deleted: message.deleted,
        text: message.text,
        action: prop(message.custom, chatActionField),
      };
    },
    async softDelete(id) {
      await client.chat.deleteMessage({ id });
    },
  };
}

// --- 13.2 attachment delete (chat-attachments.ts) ---

export function streamAttachmentGateway(): AttachmentGateway {
  const { client } = streamClient();
  return {
    async getMessage(id) {
      const message = await getMessage(client, id);
      if (!message) return null;
      return { id: message.id, cid: message.cid, userId: message.user.id, deleted: message.deleted, attachments: message.attachments };
    },
    async deleteUpload(channelId, { kind, url }) {
      const channel = channelOf(client, channelId);
      try {
        await (kind === "image" ? channel.deleteChannelImage({ url }) : channel.deleteChannelFile({ url }));
      } catch (error) {
        // Already gone counts as removed.
        if (!isNotFound(error)) throw error;
      }
    },
    async softDeleteMessage(id) {
      await client.chat.deleteMessage({ id });
    },
  };
}
