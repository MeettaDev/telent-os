import "server-only";
import { createHmac } from "node:crypto";
import { z } from "zod";
import {
  chatEventBaseId,
  chatEventFallbackText,
  chatEventField,
  chatEventSchema,
  type ChatEvent,
} from "@/features/inbox/lib/chat-events";
import { channelIdOf, chat, type SystemMessage } from "./chat";
import { db } from "./db";
import { prop } from "./pg-errors";
import { errorTag, isFrozen, isNotFound, secret } from "./stream-gateway";

// Chat cards (13.3), telent-os side. Mirror of meetta-v3 server/chat/events.ts: keep identical
// behaviour (the missing-channel and frozen-channel repairs included). An event is a message from `meetta` with a fixed id (a retry posts once), an English
// fallback text and the typed payload; each app renders it in the viewer's language.
//
// CONTRACT for the telent-os call sites (13.3 adds the plan and consultation calls; the evidence
// review calls go in through the 09–11 sessions):
// - `await postChatEvent(studentId, event)` only AFTER the write has resolved (after
//   `db.$transaction(...)` returns, or the one-statement write returns), never inside it, and only
//   when the action changed something (not on a no-op replay or a refused/stale call).
// - `studentId` comes from the record the action loaded or wrote (journey.student_id), never
//   from form input alone.
// - It never throws, never fails the action and gives up after 3 s. Result: 'sent' | 'duplicate'
//   (a retry; counts as sent) | 'skipped' (no active student) | 'invalid' | 'failed'.
// - `actorId` = the signed-in staff user's users.id (`staff.userId`); never a name or email. The
//   Inbox shows the current name from Neon ("A staff member" when the row is gone).
// - Times are ISO strings (Date#toISOString()); ids are the rows' uuid text.
//
// | kind                     | telent-os action                                  | after                           | payload
// | consultation_completed   | DONE 13.3: consultation-outcome record/change/walk-in; consultation-actions completeBooking (consultation purpose only) | transaction / update resolved | { bookingId, startsAt, mode, actorId }
// | consultation_no_show     | DONE 13.3: consultation-outcome record; consultation-actions markNoShow (consultation only) | transaction / update resolved | { bookingId, startsAt, mode, actorId }
// | consultation_rescheduled | DONE 13.3: consultation-outcome reschedule (Delayed alone posts none) | transaction resolved | { bookingId, startsAt: new, previousStartsAt: old, mode, actorId }
// | consultation_cancelled   | none: telent-os has no staff cancel yet; add with it | status update resolved | { bookingId, startsAt, mode, actorId }
// | consultation_booked      | staff Book a call (13.4); also tries the introduction | booking insert resolved      | { bookingId, startsAt, mode, actorId }
// | plan_sent                | DONE 13.3: student-plan.ts sendPlan                | send statement returned version | { journeyId, version, actorId }
// | plan_confirmed           | DONE 13.3: student-plan.ts confirmForStudent (created and replayed) | confirm transaction resolved | { journeyId, version, actorId }
// | paper_approved           | evidence-review decision, one per review row       | review transaction resolved     | { reviewId, attemptId, title: { en, mm }, version, actorId }
// | paper_fix_requested      | evidence-review decision, one per review row       | review transaction resolved     | { reviewId, attemptId, title: { en, mm }, version, actorId }
// Retries and refused, stale or rolled-back calls post nothing (except plan_confirmed replays, which
// dedupe on the fixed id).

type Ensure = (studentId: number) => Promise<{ channelId: string } | null>;
type Send = (channelId: string, message: SystemMessage) => Promise<"sent" | "duplicate">;
export type PostResult = "sent" | "duplicate" | "invalid" | "skipped" | "failed";

export const POST_TIMEOUT_MS = 3000;
const studentIdSchema = z.number().int().positive().max(2147483647);
// Kind only: the payload holds titles.
const kindOf = (event: unknown) => {
  const kind = prop(event, "kind");
  return typeof kind === "string" && /^[a-z_]{1,40}$/.test(kind) ? kind : "unknown";
};
/** `<base>-<first 32 hex of HMAC-SHA256(base, STREAM_API_SECRET)>`; same in meetta-v3, so a student can't take the id first. */
export const chatEventMessageId = (event: ChatEvent, secret: string) => {
  const base = chatEventBaseId(event);
  return `${base}-${createHmac("sha256", secret).update(base).digest("hex").slice(0, 32)}`;
};

export function createChatEvents({
  ensureChannel,
  activeStudent,
  unfreeze,
  send,
  secret,
  timeoutMs = POST_TIMEOUT_MS,
  log = (line) => console.error(line),
}: {
  ensureChannel: Ensure;
  /** A `student` account that is not deactivated. */
  activeStudent: (studentId: number) => Promise<boolean>;
  /** 16.1: lifts a frozen flag left behind by a failed unfreeze. */
  unfreeze: (channelId: string) => Promise<void>;
  send: Send;
  /** STREAM_API_SECRET; keys the message ids. */
  secret: () => string;
  timeoutMs?: number;
  log?: (line: string) => void;
}) {
  const failed = (studentId: number, event: ChatEvent, error: unknown) =>
    log(`chat.event_failed student=${studentId} kind=${event.kind} base=${chatEventBaseId(event)} ${errorTag(error)}`);

  async function sendOne(studentId: number, event: ChatEvent, key: string): Promise<PostResult> {
    const message: SystemMessage = {
      id: chatEventMessageId(event, key),
      text: chatEventFallbackText(event),
      // Out of Stream's unread counts; the introduction counts as unread, like the welcome.
      silent: event.kind !== "introduction",
      custom: { [chatEventField]: event },
    };
    const channelId = channelIdOf(studentId);
    try {
      return await send(channelId, message);
    } catch (error) {
      // 16.1: still frozen after a restore (a failed unfreeze): unfreeze only if the student is still active, retry once.
      if (isFrozen(error)) {
        if (!(await activeStudent(studentId))) return "skipped";
        await unfreeze(channelId);
        return send(channelId, message);
      }
      if (!isNotFound(error)) throw error;
    }
    // Channel never created (e.g. a staff-added student): recheck the student, ensure it, retry once.
    if (!(await activeStudent(studentId))) return "skipped";
    const channel = await ensureChannel(studentId);
    if (!channel) return "skipped";
    return send(channel.channelId, message);
  }

  async function post(studentId: number, event: ChatEvent): Promise<PostResult> {
    // 16.1: nothing goes to a deactivated student's (frozen) channel.
    if (!(await activeStudent(studentId))) return "skipped";
    const key = secret();
    const result = await sendOne(studentId, event, key);
    if (event.kind === "consultation_booked" && result !== "skipped") {
      const { bookingId, startsAt, mode } = event;
      const intro: ChatEvent = { kind: "introduction", studentId, bookingId, startsAt, mode };
      // Fixed id per student, tried with every booking until Stream takes it; never fails the booking line.
      await sendOne(studentId, intro, key).catch((error: unknown) => failed(studentId, intro, error));
    }
    return result;
  }

  return {
    /**
     * Validates, sends as `meetta` to student-<id> (a missing channel is ensured and the send
     * retried once); `consultation_booked` also tries the introduction. 3 s in all; logs kind,
     * base id and Stream code only; never throws.
     */
    async postChatEvent(studentId: number, event: ChatEvent): Promise<PostResult> {
      const parsed = chatEventSchema.safeParse(event);
      if (!parsed.success || !studentIdSchema.safeParse(studentId).success) {
        log(`chat.event_invalid kind=${kindOf(event)}`);
        return "invalid";
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          post(studentId, parsed.data),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { name: "Timeout" })), timeoutMs);
          }),
        ]);
      } catch (error) {
        failed(studentId, parsed.data, error);
        return "failed";
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export const { postChatEvent } = createChatEvents({
  ensureChannel: (studentId) => chat.ensureStudentChannel(studentId),
  activeStudent: async (studentId) => {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM users WHERE id = ${studentId} AND role = 'student' AND "deactivatedAt" IS NULL`;
    return rows.length > 0;
  },
  unfreeze: (channelId) => chat.unfreezeChannel(channelId),
  send: (channelId, message) => chat.sendSystemMessage(channelId, message),
  secret,
});
