import "server-only";
import type { Message } from "firebase-admin/messaging";

// 22.1 announcement push: the one rule source for the FCM message (meetta-v3 docs/features/22-announcements.md,
// Push message). Logs carry counts and FCM error codes only: never tokens, the key or student data.

export type PushTarget = { token: string; studentId: number; notificationId: string };
export type PushAnnouncement = { id: string; title: string; body: string };

/** One sendEach answer, in message order (firebase-admin BatchResponse, narrowed to what is read). */
export type FcmBatchResult = {
  responses: ReadonlyArray<{ success: boolean; error?: { code?: string } }>;
};
/** messaging.sendEach for at most 500 messages; null when there is no usable Firebase key. */
export type FcmSender = (messages: Message[]) => Promise<FcmBatchResult>;

export const NO_KEY_LINE = "announcement push: no Firebase key";
const BATCH_SIZE = 500;
const EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;
const PREVIEW_CHARS = 150;
const DEFAULT_LIMITS = { batchMs: 10_000, totalMs: 60_000 };
/** FCM codes that mean a token is dead for good (the app was uninstalled or reinstalled, or the token rotated). */
const GONE_CODES = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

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

const LATE = Symbol("late");

/** The sender's answer, or LATE after `ms` (the batch may still reach phones; it isn't counted). */
async function withLimit(send: () => Promise<FcmBatchResult>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => resolve(LATE), Math.max(0, ms));
  });
  try {
    return await Promise.race([send(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** An FCM error code as a log token, or "other" (a code is never free text). */
const codeToken = (code: unknown) =>
  typeof code === "string" && /^[\w/.-]{1,80}$/.test(code) ? code : "other";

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
  const deadline = Date.now() + limits.totalMs;
  const codes = new Map<string, number>();
  const gone: string[] = [];
  let reached = 0;
  let thrown = 0;
  let late = 0;
  let skipped = 0;
  for (let start = 0; start < targeted; start += BATCH_SIZE) {
    const batch = targets.slice(start, start + BATCH_SIZE);
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      skipped += batch.length;
      continue;
    }
    try {
      const messages = batch.map((t) => announcementMessage(announcement, t, now));
      const answer = await withLimit(() => sender(messages), Math.min(limits.batchMs, remaining));
      if (answer === LATE) {
        late++;
        continue;
      }
      for (let i = 0; i < batch.length; i++) {
        const response = answer.responses[i];
        if (response?.success === true) reached++;
        else {
          const raw = response?.error?.code;
          if (typeof raw === "string" && GONE_CODES.has(raw)) gone.push(batch[i].token);
          const code = codeToken(raw);
          codes.set(code, (codes.get(code) ?? 0) + 1);
        }
      }
    } catch {
      // The error can quote a token or the request; only the count is logged.
      thrown++;
    }
  }
  const codeList = [...codes].map(([code, n]) => `${code}=${n}`).join(",") || "-";
  log(
    `announcement push: id=${announcement.id} targeted=${targeted} reached=${reached} ` +
      `failed_batches=${thrown} late=${late} skipped=${skipped} codes=${codeList}`,
  );
  return { targeted, reached, gone };
}
