import "server-only";
import type { Message } from "firebase-admin/messaging";
import { after } from "next/server";
import { z } from "zod";
import { dbAnnouncementStore } from "./announcements";
import { LATE, sendInBatches, withLimit, type FcmSender } from "./fcm-send";
import { fcmSender } from "./firebase-admin";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { runDb, type RunSql } from "./sql";
import { studentPushBody } from "./student-push-text";

// 27.1 staff-action pushes (admin doc 27, Push sender; mobile doc 27, Push message): the one rule
// source. After the writer's commit, one statement reads the row (its id, student and actor,
// audience student, notified), the student's active state and Task updates (no row = on), and only
// that student's signed-in, unexpired phones; then one FCM message per phone and dead-token
// clean-up. `notified` means "eligible", not "delivered". Capped at 8 s, never throws; logs carry the
// event code, counts and FCM codes only (never tokens, text or student ids).

/** The writer's call: the row this call inserted (or its own replay's) and the session staff id. */
export type StudentPush = { studentId: number; notificationId: string; actorId: number };
/** What the read found: the row's event, payload and target, and the phones to send to. */
export type PushRow = { eventCode: string; payload: unknown; target: unknown; tokens: string[] };
/** Schedules work after the response (`after` from next/server; tests pass their own). */
export type Defer = (task: () => Promise<unknown>) => void;
export type PushStudent = (p: StudentPush) => Promise<void>;

export const PUSH_LIMIT_MS = 8000;
const EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;
const callSchema = z.object({
  studentId: z.number().int().positive().max(2147483647),
  notificationId: z.string().regex(/^[1-9][0-9]{0,17}$/),
  actorId: z.number().int().positive().max(2147483647),
});
const sql = Prisma.sql;
const rowSchema = z.object({
  eventCode: z.string(),
  payload: z.unknown(),
  target: z.unknown(),
  tokens: z.array(z.string()),
});

/** The one read (security B1: the row must match its id, student and actor; only that student's phones). */
export async function readStudentPush(run: RunSql, p: StudentPush): Promise<PushRow | null> {
  const [row] = await run(sql`
    SELECT n.event_code AS "eventCode", n.payload, n.target,
      COALESCE((SELECT array_agg(t.token ORDER BY t.id) FROM device_tokens t
        JOIN sessions s ON s.id = t.session_id AND s."userId" = t.user_id AND s."expiresAt" > (now() AT TIME ZONE 'UTC')
        WHERE t.user_id = n.student_id), '{}') AS tokens
    FROM notifications n
      JOIN users u ON u.id = n.student_id AND u.role = 'student' AND u."deactivatedAt" IS NULL
      LEFT JOIN user_preferences pr ON pr.user_id = n.student_id
    WHERE n.id = ${p.notificationId}::bigint AND n.student_id = ${p.studentId}::int
      AND n.actor_id = ${p.actorId}::int AND n.audience = 'student' AND n.notified
      AND pr.notify_tasks IS DISTINCT FROM false`);
  return row ? rowSchema.parse(row) : null;
}

const str = (value: unknown) => (typeof value === "string" && value ? value : null);

/** The FCM message for one phone. */
export function studentPushMessage(
  m: StudentPush & { eventCode: string; body: string; target: unknown },
  token: string,
  now: Date,
): Message {
  const keys = {
    targetKind: str(prop(m.target, "kind")),
    targetId: str(prop(m.target, "id")),
    stageKey: str(prop(m.target, "stageKey")),
    stepKey: str(prop(m.target, "stepKey")),
  };
  const target = Object.fromEntries(Object.entries(keys).filter((e): e is [string, string] => e[1] !== null));
  return {
    token,
    data: {
      kind: "notification",
      notificationId: m.notificationId,
      receiver_id: String(m.studentId),
      eventCode: m.eventCode,
      title: "Meetta",
      body: m.body,
      ...target,
    },
    // Data-only: the app draws it (expo-notifications, `meetta_updates` channel, id notification-<id>).
    android: { priority: "high", ttl: EXPIRY_MS },
    apns: {
      headers: {
        "apns-collapse-id": `notification-${m.notificationId}`,
        "apns-expiration": String(Math.floor((now.getTime() + EXPIRY_MS) / 1000)),
      },
      payload: { aps: { alert: { title: "Meetta", body: m.body }, threadId: "meetta-event" } },
    },
  };
}

/** An event code as a log token (stored codes are snake_case). */
const eventToken = (code: string) => (/^[a-z_]{1,40}$/.test(code) ? code : "other");

export function createStudentPush(deps: {
  read: (p: StudentPush) => Promise<PushRow | null>;
  sender: () => FcmSender | null;
  removeGoneTokens: (tokens: string[]) => Promise<number>;
  log: (line: string) => void;
  now?: () => Date;
  limitMs?: number;
}): PushStudent {
  const { read, sender, removeGoneTokens, log, now = () => new Date(), limitMs = PUSH_LIMIT_MS } = deps;

  async function send(p: StudentPush, deadline: number) {
    let row: PushRow | null;
    try {
      row = await read(p);
    } catch {
      log("student push: read_failed");
      return;
    }
    if (!row || row.tokens.length === 0) return;
    const body = studentPushBody(row.eventCode, row.payload);
    if (body === null) return;
    const fcm = sender();
    if (!fcm) {
      log("student push: no Firebase key");
      return;
    }
    const event = eventToken(row.eventCode);
    const at = now();
    const remaining = Math.max(0, deadline - Date.now());
    const { gone, summary } = await sendInBatches({
      targets: row.tokens.map((token) => ({ token })),
      message: ({ token }) => studentPushMessage({ ...p, eventCode: row.eventCode, body, target: row.target }, token, at),
      sender: fcm,
      limits: { batchMs: remaining, totalMs: remaining },
    });
    log(`student push: event=${event} ${summary}`);
    if (gone.length === 0) return;
    try {
      log(`student push: tokens_removed n=${await removeGoneTokens(gone)}`);
    } catch {
      log(`student push: tokens_remove_failed event=${event}`);
    }
  }

  return async function pushStudentNotification(p) {
    if (!callSchema.safeParse(p).success) return;
    try {
      const answer = await withLimit(() => send(p, Date.now() + limitMs), limitMs);
      if (answer === LATE) log("student push: timeout");
    } catch {
      log("student push: failed");
    }
  };
}

export const pushStudentNotification = createStudentPush({
  read: (p) => readStudentPush(runDb, p),
  sender: fcmSender,
  removeGoneTokens: (tokens) => dbAnnouncementStore.removeGoneTokens(tokens),
  log: (line) => console.info(line),
});

/**
 * 27.1: a replay's stored-row lookup for its push. The action already committed, so a failing lookup
 * only skips the push: logged by code (never the message, which can quote values), never thrown.
 */
export async function storedForPush<T>(
  lookup: () => Promise<T | null>,
  log: (line: string) => void = (line) => console.error(line),
): Promise<T | null> {
  try {
    return await lookup();
  } catch (error) {
    const code = prop(error, "code");
    log(`student push: lookup_failed code=${typeof code === "string" && /^\w{1,10}$/.test(code) ? code : "-"}`);
    return null;
  }
}

/**
 * The writers' scheduling:runs the push after the response (`defer` = `after` in a Server Action).
 * Never throws: outside a request scope `after` throws, and the action has already committed.
 */
export const deferPush =
  (defer: Defer, push: PushStudent) =>
  (p: StudentPush): void => {
    try {
      defer(() => push(p));
    } catch {
      console.error("student push: not scheduled");
    }
  };

/** The writers' default: `after` from next/server and the real sender. */
export const afterPush = deferPush(after, pushStudentNotification);
