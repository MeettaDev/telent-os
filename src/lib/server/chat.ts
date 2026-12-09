import "server-only";
import type { ChatDirectory, ChatGateway, ChatUser, MintedToken, SystemMessage } from "./chat-model";
import { db } from "./db";
import { errorTag, streamGateway } from "./stream-gateway";

// Stream Chat server side (13.1). The model is shared with meetta-v3's server/chat and must match
// it exactly: user id = String(users.id); channel type `student_chat` (created by meetta-v3's
// `npm run chat:setup`); channel id `student-<studentId>`; members = the student + every active
// staff user; Stream user data holds `name` only; staff have the Stream role `staff`; the system
// user `meetta` is never a member. The node-sdk adapter is stream-gateway.ts.

export { CHANNEL_TYPE, SYSTEM_USER_ID } from "./stream-gateway";
export const TOKEN_SECONDS = 3600;
export const channelIdOf = (studentId: number) => `student-${studentId}`;
// Stream calls in flight at once when a staff change touches every student channel.
const CONCURRENCY = 8;

export type * from "./chat-model";
export { chatMessageOf } from "./chat-model";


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
   * Writes users without replacing existing ones (a full upsert drops a deactivation and token
   * revocation): new to Stream → created; existing → partial name/role update; deactivated on
   * Stream → skipped (a partial update would fail with code 16). Returns the ids that may be
   * added to channels.
   */
  async function writeUsers(stream: ChatGateway, users: ChatUser[]) {
    if (users.length === 0) return [];
    const found = new Map((await stream.findUsers(users.map((u) => u.id))).map((u) => [u.id, u.deactivated]));
    const fresh = users.filter((u) => !found.has(u.id));
    const known = users.filter((u) => found.get(u.id) === false);
    if (fresh.length > 0) await stream.upsertUsers(fresh);
    if (known.length > 0) await stream.updateUsersPartial(known);
    return [...fresh, ...known].map((u) => u.id);
  }
  const writeStaffUsers = (stream: ChatGateway, staff: { id: number; name: string }[]) =>
    writeUsers(stream, staff.map((s): ChatUser => ({ id: String(s.id), name: s.name, role: "staff" })));

  /**
   * Same rules as meetta-v3 server/chat/ensure-channel.ts, which differs only in what it is given:
   * it takes the student, the active staff and `frozen` from its caller, while this one reads them
   * (null when the id is not a student) and re-reads "deactivatedAt" just before the freeze write.
   *
   * The student user: frozen (deactivated) → no Stream user read or write; else created when
   * missing, partially updated when active, left alone when deactivated on Stream. Creates the
   * channel (by `meetta`, with only the student) when missing, then reconciles members on every
   * call: the student (unless frozen or deactivated on Stream) and each active staff member, all
   * plain channel members, nobody else. Staff users are written only when missing from the
   * channel; a staff member deactivated on Stream is left out. 16.1: the channel's frozen flag
   * follows "deactivatedAt", written only when it differs, so a failed freeze or unfreeze repairs
   * itself.
   */
  async function ensureStudentChannel(studentId: number): Promise<{ channelId: string } | null> {
    const student = await directory.student(studentId);
    if (!student) return null;
    const staff = await directory.activeStaff();
    const stream = gateway();
    const studentUserId = String(student.id);
    const studentOk = student.deactivated
      ? false
      : (await writeUsers(stream, [{ id: studentUserId, name: student.name, role: "user" }])).length > 0;
    const channelId = channelIdOf(student.id);
    const { memberIds, frozen } = await stream.getOrCreateChannel(channelId, [studentUserId]);
    const current = new Set(memberIds);
    const wanted = [studentUserId, ...staff.map((s) => String(s.id))];
    const addStaff = await writeStaffUsers(stream, staff.filter((s) => !current.has(String(s.id))));
    const add = [...(studentOk && !current.has(studentUserId) ? [studentUserId] : []), ...addStaff];
    const extra = memberIds.filter((id) => !wanted.includes(id));
    if (add.length > 0) await stream.addMembers(channelId, add);
    if (extra.length > 0) await stream.removeMembers(channelId, extra);
    // Re-read right before the write, so a delete or restore that committed during the Stream calls
    // above still lands (a stale read would leave the channel open for a closed account).
    const closed = (await directory.student(studentId))?.deactivated ?? student.deactivated;
    if (frozen !== closed) await stream.setChannelFrozen(channelId, closed);
    return { channelId };
  }

  /** Runs `change` on every listed channel, CONCURRENCY at a time; returns how many failed and the first error. */
  async function eachChannel(channelIds: string[], change: (channelId: string) => Promise<void>) {
    let failed = 0;
    let firstError: unknown = null;
    let next = 0;
    const worker = async () => {
      while (next < channelIds.length) {
        const channelId = channelIds[next++];
        try {
          await change(channelId);
        } catch (error) {
          failed += 1;
          firstError ??= error;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, channelIds.length) }, worker));
    return { failed, firstError };
  }

  /** Adds an active staff member (Stream role `staff`) to every student channel; failures are logged. */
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

  /** Removes a user from every student channel they belong to; failures are logged. */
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
    /**
     * Deactivate: access ends first. Revoke (a partial update, refused once the user is deactivated),
     * then deactivate, then the membership removal, which can fail or hang without undoing either;
     * ensureStudentChannel also drops inactive staff. Every part runs even if an earlier one failed.
     */
    async staffDeactivated(userId: number) {
      await attempt(`chat.revoke_failed user=${userId}`, () => revokeStaffTokens(userId));
      await attempt(`chat.deactivate_failed user=${userId}`, () => gateway().deactivateUser(String(userId)));
      await attempt(`chat.staff_remove_failed user=${userId}`, () => removeStaffFromAllChannels(userId));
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
    /** 16.1 repair for chat-events: a send refused by a channel left frozen after a restore. */
    unfreezeChannel: (channelId: string) => gateway().setChannelFrozen(channelId, false),

    channelThreads: (channelIds: string[], viewerId: number) =>
      channelIds.length === 0 ? Promise.resolve([]) : gateway().channelThreads(channelIds, String(viewerId)),
  };
}

export type Chat = ReturnType<typeof createChat>;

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
