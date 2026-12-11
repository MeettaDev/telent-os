import "server-only";
import { z } from "zod";
import {
  ANNOUNCEMENTS_PAGE_SIZE,
  sendAnnouncementInputSchema,
  type AnnouncementListQuery,
  type AnnouncementStatus,
  type AnnouncementsList,
  type RecipientsCount,
  type SendAnnouncementResult,
} from "@/features/announcements/schemas";
import { pushAnnouncement, type FcmSender, type PushTarget } from "./announcement-push";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { runDb, type RunSql, type Transact } from "./sql";

// 22.1 announcements (docs/features/22-announcements.md, Server). The Neon triggers back every rule:
// the sender is active staff, rows go only to active students and only before recipients is set,
// the send result is set once, nothing is deleted.

const sql = Prisma.sql;
const SENDING_MS = 2 * 60 * 1000;

// ---------------------------------------------------------------- reads

/** done once finished; sending for 2 minutes after the insert; unfinished after that. */
export function announcementStatus(sentAt: Date, finishedAt: Date | null, now: Date): AnnouncementStatus {
  if (finishedAt) return "done";
  return now.getTime() - sentAt.getTime() < SENDING_MS ? "sending" : "unfinished";
}

const countRow = z.array(z.object({ total: z.number().int(), now: z.date() })).length(1);
const listRow = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  sentByName: z.string(),
  sentAt: z.date(),
  recipients: z.number().int().nullable(),
  phonesTargeted: z.number().int().nullable(),
  phonesReached: z.number().int().nullable(),
  finishedAt: z.date().nullable(),
});

/** One page, newest first; `status` from the database clock. */
export async function listAnnouncements(
  query: AnnouncementListQuery,
  run: RunSql = runDb,
): Promise<AnnouncementsList> {
  const [{ total, now }] = countRow.parse(
    await run(sql`SELECT count(*)::int AS total, now() AS now FROM announcements`),
  );
  if (total === 0) return { total, items: [] };
  const rows = z.array(listRow).parse(
    await run(sql`SELECT a.id::text AS id, a.title, a.body, u.name AS "sentByName", a.created_at AS "sentAt",
        a.recipients, a.phones_targeted AS "phonesTargeted", a.phones_reached AS "phonesReached",
        a.send_finished_at AS "finishedAt"
      FROM announcements a JOIN users u ON u.id = a.sent_by
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${ANNOUNCEMENTS_PAGE_SIZE} OFFSET ${(query.page - 1) * ANNOUNCEMENTS_PAGE_SIZE}`),
  );
  return {
    total,
    items: rows.map((row) => ({
      ...row,
      // Set in the send transaction; never NULL once committed.
      recipients: row.recipients ?? 0,
      sentAt: row.sentAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
      status: announcementStatus(row.sentAt, row.finishedAt, now),
    })),
  };
}

const activeStudents = sql`role = 'student' AND "deactivatedAt" IS NULL`;

/** Active students now (the confirm view's count; the send reads its own inside the transaction). */
export async function countRecipients(run: RunSql = runDb): Promise<RecipientsCount> {
  const [row] = z
    .array(z.object({ count: z.number().int() }))
    .length(1)
    .parse(await run(sql`SELECT count(*)::int AS count FROM users WHERE ${activeStudents}`));
  return row;
}

// ---------------------------------------------------------------- send

export type Commit =
  | { kind: "new"; id: string; recipients: number }
  | { kind: "replay"; id: string; recipients: number; phonesTargeted: number | null; phonesReached: number | null }
  | { kind: "changed"; id: string }
  | { kind: "foreign" };

/** A committed send as stored, found by its key and sender. */
export type StoredSend = {
  id: string;
  title: string;
  body: string;
  recipients: number;
  phonesTargeted: number | null;
  phonesReached: number | null;
};

/** Same text: the stored result; other text: changed. */
function replayOf(row: StoredSend, title: string, body: string): Commit {
  if (row.title !== title || row.body !== body) return { kind: "changed", id: row.id };
  const { id, recipients, phonesTargeted, phonesReached } = row;
  return { kind: "replay", id, recipients, phonesTargeted, phonesReached };
}

export type AnnouncementStore = {
  /** The send transaction: the announcement, one row per active student, recipients. Throws to roll back. */
  commit(input: { staffId: number; requestKey: string; title: string; body: string }): Promise<Commit>;
  /** The committed send with this key by this sender, or null (outside any transaction). */
  lookup(input: { staffId: number; requestKey: string }): Promise<StoredSend | null>;
  /** Signed-in phones of the recipients whose switch is on, each with its own notifications row. */
  pushTargets(id: string): Promise<PushTarget[]>;
  /** Stores the send result once; false when it was already set. */
  finish(input: { id: string; targeted: number; reached: number }): Promise<boolean>;
  /** Deletes the device_tokens rows of tokens FCM called dead; returns how many went. */
  removeGoneTokens(tokens: string[]): Promise<number>;
};

/** Explicit: Prisma's default interactive timeout is 5 s. */
const SEND_TRANSACTION = { maxWait: 5_000, timeout: 15_000 };

const sendTransact: Transact = (fn) =>
  db.$transaction((tx) => fn((query) => tx.$queryRaw<unknown[]>(query)), SEND_TRANSACTION);

const idRow = z.array(z.object({ id: z.string() })).max(1);
const existingRow = z.array(
    z.object({
      id: z.string(),
      sentBy: z.number().int(),
      title: z.string(),
      body: z.string(),
      recipients: z.number().int(),
      phonesTargeted: z.number().int().nullable(),
      phonesReached: z.number().int().nullable(),
    }),
  );
const targetRows = z.array(z.object({ token: z.string(), studentId: z.number().int(), notificationId: z.string() }));

const dedupeKey = (id: string) => `announcement-${id}`;

const storedColumns = sql`id::text AS id, sent_by AS "sentBy", title, body, recipients,
  phones_targeted AS "phonesTargeted", phones_reached AS "phonesReached"`;

/**
 * The 22.1 store on a transaction runner and a plain runner. `testOnlyStudents` limits the send to
 * those students for the rolled-back database test; the app's store (dbAnnouncementStore) has none.
 */
export function createAnnouncementStore(
  transact: Transact,
  run: RunSql,
  options: { testOnlyStudents?: number[] } = {},
): AnnouncementStore {
  const onlyStudents = options.testOnlyStudents
    ? sql`AND u.id = ANY(${options.testOnlyStudents}::int[])`
    : Prisma.empty;
  return {
    commit: ({ staffId, requestKey, title, body }) =>
      transact(async (tx) => {
        // A racing send with the same key waits here for the other transaction, then does nothing.
        const [inserted] = idRow.parse(
          await tx(sql`INSERT INTO announcements (request_key, title, body, sent_by)
            VALUES (${requestKey}::uuid, ${title}, ${body}, ${staffId}::int)
            ON CONFLICT (request_key) DO NOTHING RETURNING id::text AS id`),
        );
        if (!inserted) {
          const [row] = existingRow.length(1).parse(
            await tx(sql`SELECT ${storedColumns} FROM announcements WHERE request_key = ${requestKey}::uuid`),
          );
          if (row.sentBy !== staffId) return { kind: "foreign" };
          return replayOf(row, title, body);
        }
        const id = inserted.id;
        const [{ n }] = z
          .array(z.object({ n: z.number().int() }))
          .length(1)
          .parse(
            await tx(sql`WITH ins AS (
                INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
                SELECT u.id, ${staffId}::int, 'student', 'announcement',
                  jsonb_build_object('announcementId', ${id}::bigint),
                  jsonb_build_object('kind', 'announcement', 'id', ${id}::text),
                  ${dedupeKey(id)}, true
                FROM users u WHERE u.role = 'student' AND u."deactivatedAt" IS NULL ${onlyStudents}
                RETURNING 1)
              SELECT count(*)::int AS n FROM ins`),
          );
        // After the rows: the trigger refuses announcement rows once recipients is set.
        const [updated] = idRow.parse(
          await tx(sql`UPDATE announcements SET recipients = ${n}::int
            WHERE id = ${id}::bigint AND recipients IS NULL RETURNING id::text AS id`),
        );
        if (!updated) throw new Error("announcements: recipients not set");
        return { kind: "new", id, recipients: n };
      }),

    lookup: async ({ staffId, requestKey }) =>
      existingRow.max(1).parse(
        await run(sql`SELECT ${storedColumns} FROM announcements
          WHERE request_key = ${requestKey}::uuid AND sent_by = ${staffId}::int`),
      )[0] ?? null,

    pushTargets: async (id) =>
      targetRows.parse(
        await run(sql`SELECT t.token, t.user_id AS "studentId", n.id::text AS "notificationId"
          FROM device_tokens t
          JOIN sessions s ON s.id = t.session_id AND s."userId" = t.user_id AND s."expiresAt" > (now() AT TIME ZONE 'UTC')
          JOIN notifications n ON n.student_id = t.user_id AND n.audience = 'student' AND n.dedupe_key = ${dedupeKey(id)}
          LEFT JOIN user_preferences p ON p.user_id = t.user_id
          WHERE p.notify_announcements IS DISTINCT FROM false
          ORDER BY t.id`),
      ),

    finish: async ({ id, targeted, reached }) =>
      idRow.parse(
        await run(sql`UPDATE announcements
          SET phones_targeted = ${targeted}::int, phones_reached = ${reached}::int, send_finished_at = now()
          WHERE id = ${id}::bigint AND send_finished_at IS NULL RETURNING id::text AS id`),
      ).length === 1,

    // A dead token never works again, so its row only inflates "phones targeted". The app posts a new
    // token on its next launch. Stream drops its own copy when FCM refuses it.
    removeGoneTokens: async (tokens) =>
      z
        .array(z.object({ id: z.string() }))
        .parse(
          await run(sql`DELETE FROM device_tokens WHERE token = ANY(${tokens}::text[]) RETURNING id::text AS id`),
        ).length,
  };
}

export const dbAnnouncementStore = createAnnouncementStore(sendTransact, runDb);

/** SQLSTATE (or Prisma code) as a log token; never the message, which can quote the text. */
function errorCode(error: unknown) {
  const code =
    prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalCode") ?? prop(error, "code");
  return typeof code === "string" && /^\w{1,10}$/.test(code) ? code : "-";
}

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  store: AnnouncementStore;
  /** The FCM sender, or null with no usable key. */
  sender: () => FcmSender | null;
  log: (line: string) => void;
};

export function createAnnouncementActions({ getStaff, store, sender, log }: Deps) {
  /** Any active staff member. Once committed, never an error: null counts mean the alerts are open. */
  async function sendAnnouncement(input: unknown): Promise<SendAnnouncementResult> {
    const staff = await getStaff();
    if (!staff) return { error: "UNAUTHORIZED" };
    const parsed = sendAnnouncementInputSchema.safeParse(input);
    if (!parsed.success) return { error: "INVALID" };
    const { requestKey, title, body } = parsed.data;

    let commit: Commit;
    try {
      commit = await store.commit({ staffId: staff.userId, requestKey, title, body });
    } catch (error) {
      log(`announcements.send_failed by=${staff.userId} code=${errorCode(error)}`);
      // The commit may have landed with its answer lost: the key's row then holds the result.
      try {
        const row = await store.lookup({ staffId: staff.userId, requestKey });
        if (!row) return { error: "FAILED" };
        commit = replayOf(row, title, body);
      } catch {
        return { error: "FAILED" };
      }
    }
    if (commit.kind === "foreign") return { error: "INVALID" };
    if (commit.kind === "changed") return { error: "ALREADY_SENT", id: commit.id };
    if (commit.kind === "replay") {
      const { id, recipients, phonesTargeted, phonesReached } = commit;
      return { id, recipients, phonesTargeted, phonesReached };
    }

    const { id, recipients } = commit;
    const open = { id, recipients, phonesTargeted: null, phonesReached: null };
    let targets: PushTarget[];
    try {
      targets = await store.pushTargets(id);
    } catch {
      log(`announcements.targets_failed id=${id}`);
      return open;
    }
    const { targeted, reached, gone } = await pushAnnouncement({
      announcement: { id, title, body },
      targets,
      sender: sender(),
      log,
    });
    if (gone.length > 0) {
      try {
        log(`announcements.tokens_removed id=${id} n=${await store.removeGoneTokens(gone)}`);
      } catch {
        log(`announcements.tokens_remove_failed id=${id}`);
      }
    }
    try {
      if (!(await store.finish({ id, targeted, reached }))) return open;
    } catch {
      log(`announcements.finish_failed id=${id}`);
      return open;
    }
    return { id, recipients, phonesTargeted: targeted, phonesReached: reached };
  }
  return { sendAnnouncement };
}
