import "server-only";
import type { Message } from "firebase-admin/messaging";

// The FCM send both senders share (22.1 announcements, 27.1 student pushes): sendEach in batches of
// 500, one after another, with time limits, dead-token codes and a log summary of counts and FCM
// codes only (never tokens, text or student ids).

/** One sendEach answer, in message order (firebase-admin BatchResponse, narrowed to what is read). */
export type FcmBatchResult = {
  responses: ReadonlyArray<{ success: boolean; error?: { code?: string } }>;
};
/** messaging.sendEach for at most 500 messages; null when there is no usable Firebase key. */
export type FcmSender = (messages: Message[]) => Promise<FcmBatchResult>;
export type SendLimits = { batchMs: number; totalMs: number };

const BATCH_SIZE = 500;
/** How long FCM and APNs keep an undelivered push. */
export const EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The FCM message both senders use: data-only on Android (the app draws it, high priority, 3-day
 * ttl) and an APNs alert with its thread, an optional collapse id and a 3-day expiry; no badge.
 */
export function dataPushMessage(m: {
  token: string;
  data: Record<string, string>;
  alert: { title: string; body: string };
  threadId: string;
  collapseId?: string;
  now: Date;
}): Message {
  return {
    token: m.token,
    data: m.data,
    android: { priority: "high", ttl: EXPIRY_MS },
    apns: {
      headers: {
        ...(m.collapseId ? { "apns-collapse-id": m.collapseId } : {}),
        "apns-expiration": String(Math.floor((m.now.getTime() + EXPIRY_MS) / 1000)),
      },
      payload: { aps: { alert: m.alert, threadId: m.threadId } },
    },
  };
}
/** FCM codes that mean a token is dead for good (the app was uninstalled or reinstalled, or the token rotated). */
const GONE_CODES = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

export const LATE = Symbol("late");

/** The work's answer, or LATE after `ms` (the work may still finish; it isn't counted). */
export async function withLimit<T>(work: () => Promise<T>, ms: number): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => resolve(LATE), Math.max(0, ms));
  });
  try {
    return await Promise.race([work(), late]);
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
 * `gone` lists the tokens FCM called dead; `summary` is the log tail. Never throws.
 */
export async function sendInBatches<T extends { token: string }>(input: {
  targets: readonly T[];
  message: (target: T) => Message;
  sender: FcmSender;
  limits: SendLimits;
}): Promise<{ targeted: number; reached: number; gone: string[]; summary: string }> {
  const { targets, message, sender, limits } = input;
  const targeted = targets.length;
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
      const messages = batch.map(message);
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
  const summary =
    `targeted=${targeted} reached=${reached} ` +
    `failed_batches=${thrown} late=${late} skipped=${skipped} codes=${codeList}`;
  return { targeted, reached, gone, summary };
}
