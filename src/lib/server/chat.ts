import "server-only";
import { nsToMs, StreamClient, type MessageResponse } from "@stream-io/node-sdk";
import { attachmentSummary, type AttachmentSummary } from "@/features/inbox/lib/attachment-summary";
import { chatActionOf } from "@/features/inbox/lib/chat-actions";
import { chatEventField, chatEventOf, isMeettaEvent, type ChatEvent } from "@/features/inbox/lib/chat-events";
import { db } from "./db";
import { prop } from "./pg-errors";

// Stream Chat server side (13.1). The model is shared with meetta-v3's server/chat and must match
// it exactly: user id = String(users.id); channel type `student_chat` (created by meetta-v3's
// `npm run chat:setup`); channel id `student-<studentId>`; members = the student + every active
// staff user; Stream user data holds `name` only; staff have the Stream role `staff`; the system
// user `meetta` is never a member. Env (server only): STREAM_API_KEY, STREAM_API_SECRET.

export const CHANNEL_TYPE = "student_chat";
export const SYSTEM_USER_ID = "meetta";
export const TOKEN_SECONDS = 3600;
export const channelIdOf = (studentId: number) => `student-${studentId}`;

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
  /** A staff action card's thread preview (chatActionOf): "📎 <paper>" (13.4) or "📘 <guide>" (13.5), English titles. */
  actionPreview?: string;
};
/** A student channel with its newest messages, newest first. */
export type ChannelThread = { channelId: string; messages: ChatMessage[] };
/** A 13.3 event message from `meetta`: fixed id, English fallback text, the payload under custom.meetta_event (same shape as meetta-v3). */
export type SystemMessage = { id: string; text: string; silent: boolean; custom: { [chatEventField]: ChatEvent } };
export type MintedToken = { apiKey: string; userId: string; token: string; expiresAt: string };

/** The Stream calls 13.1 makes; the node-sdk adapter below, a fake in tests. */
export type ChatGateway = {
  apiKey: string;
  /** Full create-or-replace (drops deactivation and token revocation): the student and brand-new staff only. */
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

// Error name and code only: a Stream error message can carry request details.
const errorTag = (error: unknown) => `error=${String(prop(error, "name") ?? "unknown")} code=${String(prop(error, "code") ?? "none")}`;

export function createChat({
  gateway: getGateway,
  directory,
  log = (line) => console.error(line),
  now = Date.now,
}: {
  /** Called on first use, so a missing env fails inside the caller's try, not at import. */
  gateway: () => ChatGateway;
  directory: ChatDirectory;
  log?: (line: string) => void;
  now?: () => number;
}) {
  let cached: ChatGateway | null = null;
  const gateway = () => (cached ??= getGateway());

  /**
   * Writes staff users without replacing existing ones: new to Stream → created; existing →
   * partial name/role update (keeps token revocation); deactivated on Stream → skipped (a partial
   * update would fail with code 16). Returns the ids that may be added to channels.
   */
  async function writeStaffUsers(stream: ChatGateway, staff: { id: number; name: string }[]) {
    if (staff.length === 0) return [];
    const users = staff.map((s): ChatUser => ({ id: String(s.id), name: s.name, role: "staff" }));
    const found = new Map((await stream.findUsers(users.map((u) => u.id))).map((u) => [u.id, u.deactivated]));
    const fresh = users.filter((u) => !found.has(u.id));
    const known = users.filter((u) => found.get(u.id) === false);
    if (fresh.length > 0) await stream.upsertUsers(fresh);
    if (known.length > 0) await stream.updateUsersPartial(known);
    return [...fresh, ...known].map((u) => u.id);
  }

  /**
   * Mirror of meetta-v3 server/chat/ensure-channel.ts: keep identical behaviour.
   *
   * Upserts the student, creates the channel (by `meetta`, with only the student) when missing,
   * then reconciles members on every call: the student and each active staff member, all plain
   * channel members, nobody else. Staff users are written only when missing from the channel
   * (see writeStaffUsers); a staff member deactivated on Stream is left out. Null when the id is
   * not a student. 16.1: the channel's frozen flag follows the student's "deactivatedAt" (re-read
   * just before the write), written only when it differs, so a failed freeze or unfreeze repairs
   * itself.
   */
  async function ensureStudentChannel(studentId: number): Promise<{ channelId: string } | null> {
    const student = await directory.student(studentId);
    if (!student) return null;
    const staff = await directory.activeStaff();
    const stream = gateway();
    const studentUserId = String(student.id);
    await stream.upsertUsers([{ id: studentUserId, name: student.name, role: "user" }]);
    const channelId = channelIdOf(student.id);
    const { memberIds, frozen } = await stream.getOrCreateChannel(channelId, [studentUserId]);
    const current = new Set(memberIds);
    const wanted = [studentUserId, ...staff.map((s) => String(s.id))];
    const addStaff = await writeStaffUsers(stream, staff.filter((s) => !current.has(String(s.id))));
    const add = [...(current.has(studentUserId) ? [] : [studentUserId]), ...addStaff];
    const extra = memberIds.filter((id) => !wanted.includes(id));
    if (add.length > 0) await stream.addMembers(channelId, add);
    if (extra.length > 0) await stream.removeMembers(channelId, extra);
    // Re-read right before the write, so a delete or restore that committed during the Stream calls
    // above still lands (a stale read would leave the channel open for a closed account).
    const closed = (await directory.student(studentId))?.deactivated ?? student.deactivated;
    if (frozen !== closed) await stream.setChannelFrozen(channelId, closed);
    return { channelId };
  }

  /** Runs `change` on every listed channel; returns how many failed and the first error. */
  async function eachChannel(channelIds: string[], change: (channelId: string) => Promise<void>) {
    let failed = 0;
    let firstError: unknown = null;
    for (const channelId of channelIds) {
      try {
        await change(channelId);
      } catch (error) {
        failed += 1;
        firstError ??= error;
      }
    }
    return { failed, firstError };
  }

  /** Adds an active staff member (Stream role `staff`) to every student channel. */
  async function addStaffToAllChannels(userId: number) {
    const staff = await directory.staff(userId);
    if (!staff?.active) return;
    const stream = gateway();
    const id = String(userId);
    // Deactivated on Stream (reactivate failed): nothing to add.
    if ((await writeStaffUsers(stream, [{ id: userId, name: staff.name }])).length === 0) return;
    const { failed, firstError } = await eachChannel(await stream.listChannelIds(), (channelId) =>
      stream.addMembers(channelId, [id]),
    );
    if (failed > 0) log(`chat.staff_add_failed user=${userId} failed=${failed} ${errorTag(firstError)}`);
  }

  /** Removes a user from every student channel they belong to. */
  async function removeStaffFromAllChannels(userId: number) {
    const stream = gateway();
    const id = String(userId);
    const { failed, firstError } = await eachChannel(await stream.listChannelIds(id), (channelId) =>
      stream.removeMembers(channelId, [id]),
    );
    if (failed > 0) log(`chat.staff_remove_failed user=${userId} failed=${failed} ${errorTag(firstError)}`);
  }

  async function revokeStaffTokens(userId: number) {
    await gateway().revokeTokens(String(userId));
  }

  /** Runs one step of a hook; a failure is logged with ids only and never thrown. */
  async function attempt(line: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (error) {
      log(`${line} ${errorTag(error)}`);
    }
  }

  return {
    ensureStudentChannel,
    addStaffToAllChannels,
    removeStaffFromAllChannels,
    revokeStaffTokens,

    /** Add student: never fails the add; the backfill or the next token call repairs it. */
    async studentCreated(studentId: number) {
      await attempt(`chat.ensure_channel_failed student=${studentId}`, () => ensureStudentChannel(studentId));
    },
    /** Add staff: never fails the add; `npm run chat:backfill` in meetta-v3 repairs it. */
    async staffCreated(userId: number) {
      await attempt(`chat.staff_add_failed user=${userId}`, () => addStaffToAllChannels(userId));
    },
    /** Deactivate: every part runs even if an earlier one failed. */
    async staffDeactivated(userId: number) {
      await attempt(`chat.staff_remove_failed user=${userId}`, () => removeStaffFromAllChannels(userId));
      await attempt(`chat.revoke_failed user=${userId}`, () => revokeStaffTokens(userId));
      await attempt(`chat.deactivate_failed user=${userId}`, () => gateway().deactivateUser(String(userId)));
    },
    /** Reactivate: the Stream user comes back first, then the memberships. */
    async staffReactivated(userId: number) {
      await attempt(`chat.reactivate_failed user=${userId}`, () => gateway().reactivateUser(String(userId)));
      await attempt(`chat.staff_add_failed user=${userId}`, () => addStaffToAllChannels(userId));
    },

    /** A 1-hour token with `iat`, so a later revocation applies to it. Upserts the staff user first. */
    async mintStaffToken(staff: { userId: number; name: string }): Promise<MintedToken> {
      const stream = gateway();
      const userId = String(staff.userId);
      await writeStaffUsers(stream, [{ id: staff.userId, name: staff.name }]);
      const iat = Math.floor(now() / 1000);
      const exp = iat + TOKEN_SECONDS;
      return {
        apiKey: stream.apiKey,
        userId,
        token: stream.mintToken(userId, exp, iat),
        expiresAt: new Date(exp * 1000).toISOString(),
      };
    },

    sendSystemMessage: (channelId: string, message: SystemMessage) => gateway().sendSystemMessage(channelId, message),

    channelThreads: (channelIds: string[], viewerId: number) =>
      channelIds.length === 0 ? Promise.resolve([]) : gateway().channelThreads(channelIds, String(viewerId)),
  };
}

export type Chat = ReturnType<typeof createChat>;

// Stream's queryChannels page size limit.
const PAGE = 30;
// Enough to find the newest non-deleted message behind a run of deleted ones.
const MESSAGES_PER_CHANNEL = 25;

function required(env: Record<string, string | undefined>, name: string) {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** The node-sdk message fields the Inbox reads. */
type StreamMessage = Pick<MessageResponse, "id" | "text" | "type" | "attachments" | "custom"> & {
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
    ...(action ? { actionPreview: `${action.kind === "guide" ? "📘" : "📎"} ${action.title.en}` } : {}),
  };
}

/** The node-sdk adapter. */
export function streamGateway(env: Record<string, string | undefined> = process.env): ChatGateway {
  const apiKey = required(env, "STREAM_API_KEY");
  const client = new StreamClient(apiKey, required(env, "STREAM_API_SECRET"));
  const channel = (channelId: string) => client.chat.channel(CHANNEL_TYPE, channelId);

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
          member_limit: 0,
          user_id: viewerId,
        });
        for (const entry of channels) {
          if (!entry.channel) continue;
          threads.push({
            channelId: entry.channel.id,
            // Stream sends them oldest first.
            messages: entry.messages.map(chatMessageOf).reverse(),
          });
        }
      }
      return threads;
    },
    async sendSystemMessage(channelId, { id, text, silent, custom }) {
      try {
        await channel(channelId).sendMessage({
          message: { id, text, silent, user_id: SYSTEM_USER_ID, custom },
          skip_push: true,
        });
        return "sent";
      } catch (error) {
        // Stream: code 4 "message with id ... already exists".
        if (prop(error, "code") === 4 && /already exists/i.test(String(prop(error, "message")))) return "duplicate";
        throw error;
      }
    },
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

/** The SQL directory on a client. */
export const sqlChatDirectory = (client: Pick<typeof db, "$queryRaw">): ChatDirectory => ({
  async student(id) {
    const [row] = await client.$queryRaw<{ id: number; name: string; deactivated: boolean }[]>`
      SELECT id, name::text, "deactivatedAt" IS NOT NULL AS deactivated FROM users WHERE id = ${id} AND role = 'student'`;
    return row ?? null;
  },
  async activeStaff() {
    return client.$queryRaw<{ id: number; name: string }[]>`
      SELECT id, name::text FROM users
      WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id`;
  },
  async staff(id) {
    const [row] = await client.$queryRaw<{ id: number; name: string; active: boolean }[]>`
      SELECT id, name::text, ("deactivatedAt" IS NULL) AS active FROM users
      WHERE id = ${id} AND role IN ('admin', 'super_admin')`;
    return row ?? null;
  },
});

/** The app's chat: Stream from env, Neon through the shared client. */
export const chat = createChat({ gateway: () => streamGateway(), directory: sqlChatDirectory(db) });
