import "server-only";
import type { Message } from "firebase-admin/messaging";
import { dataPushMessage, sendInBatches, type FcmSender } from "./fcm-send";

// 22.1 announcement push: the one rule source for the FCM message (meetta-v3 docs/features/22-announcements.md,
// Push message). Logs carry counts and FCM error codes only: never tokens, the key or student data.

export type PushTarget = { token: string; studentId: number; notificationId: string };
export type PushAnnouncement = { id: string; title: string; body: string };

export const NO_KEY_LINE = "announcement push: no Firebase key";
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
  // Data-only on Android: the app draws it (expo-notifications, Meetta channel).
  return dataPushMessage({
    token: t.token,
    data: {
      kind: "announcement",
      announcementId: a.id,
      notificationId: t.notificationId,
      receiver_id: String(t.studentId),
      title: a.title,
      body,
    },
    alert: { title: a.title, body },
    threadId: "meetta-announcement",
    now,
  });
}

/** Sends the announcement to every target (sendInBatches); `gone` is for the caller to delete. Never throws. */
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
