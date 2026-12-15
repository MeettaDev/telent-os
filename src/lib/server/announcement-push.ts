import "server-only";
import type { Message } from "firebase-admin/messaging";
import { sendInBatches, type FcmSender } from "./fcm-send";

// 22.1 announcement push: the one rule source for the FCM message (meetta-v3 docs/features/22-announcements.md,
// Push message). Logs carry counts and FCM error codes only: never tokens, the key or student data.

export type PushTarget = { token: string; studentId: number; notificationId: string };
export type PushAnnouncement = { id: string; title: string; body: string };

export type { FcmBatchResult, FcmSender } from "./fcm-send";

export const NO_KEY_LINE = "announcement push: no Firebase key";
const EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;
const PREVIEW_CHARS = 150;
const DEFAULT_LIMITS = { batchMs: 10_000, totalMs: 60_000 };

/** The first 150 characters (code points), "…" when cut. */
function preview(body: string) {
  const chars = Array.from(body);
  return chars.length > PREVIEW_CHARS ? `${chars.slice(0, PREVIEW_CHARS).join("")}…` : body;
}

/** The FCM message for one phone. */
export function announcementMessage(a: PushAnnouncement, t: PushTarget, now: Date): Message {
  const body = preview(a.body);
  return {
    token: t.token,
    data: {
      kind: "announcement",
      announcementId: a.id,
      notificationId: t.notificationId,
      receiver_id: String(t.studentId),
      title: a.title,
      body,
    },
    // Data-only: the app draws it (expo-notifications, Meetta channel).
    android: { priority: "high", ttl: EXPIRY_MS },
    apns: {
      headers: { "apns-expiration": String(Math.floor((now.getTime() + EXPIRY_MS) / 1000)) },
      payload: { aps: { alert: { title: a.title, body }, threadId: "meetta-announcement" } },
    },
  };
}

/**
 * Sends one message per target with sendEach, 500 at a time, one batch after another; each batch has
 * `batchMs` and all of them `totalMs`. A batch that throws or answers late counts as not reached.
 * `gone` lists the tokens FCM called dead, for the caller to delete. Never throws.
 */
export async function pushAnnouncement(input: {
  announcement: PushAnnouncement;
  targets: readonly PushTarget[];
  sender: FcmSender | null;
  log: (line: string) => void;
  now?: Date;
  limits?: { batchMs: number; totalMs: number };
}): Promise<{ targeted: number; reached: number; gone: string[] }> {
  const { announcement, targets, sender, log } = input;
  const limits = input.limits ?? DEFAULT_LIMITS;
  const targeted = targets.length;
  if (!sender) {
    log(NO_KEY_LINE);
    return { targeted, reached: 0, gone: [] };
  }
  if (targeted === 0) return { targeted, reached: 0, gone: [] };

  const now = input.now ?? new Date();
  const { reached, gone, summary } = await sendInBatches({
    targets,
    message: (t) => announcementMessage(announcement, t, now),
    sender,
    limits,
  });
  log(`announcement push: id=${announcement.id} ${summary}`);
  return { targeted, reached, gone };
}
