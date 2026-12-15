import "server-only";
import { z } from "zod";
import { inboxFilters, type InboxThread, type InboxThreadsPage } from "@/features/inbox/types";
import { channelIdOf, chat, SYSTEM_USER_ID, type ChannelThread, type ChatMessage } from "./chat";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { streamGateway } from "./stream-gateway";
import { ACTIVE_STUDENT, googleImage, like } from "./students";

// Inbox thread list (13.1): every student from Neon, left-joined with their Stream channel, then
// filtered (Waiting, Mine, search) and paged on the server. Any active staff member sees every thread.

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;
export type InboxStudent = { id: number; name: string; ownerId: number | null; image?: string | null };

export const PAGE_SIZE = 30;

const headers = { "Cache-Control": "no-store" };
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

const query = z.object({
  filter: z.enum(inboxFilters).default("waiting"),
  // Postgres rejects NUL; no control character belongs in a name search.
  q: z.string().trim().max(100).refine((q) => !/[\u0000-\u001f\u007f]/.test(q)).default(""),
  cursor: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
});

/** Sort key: newest last message first, then students without messages; ties by student id, descending. */
type Key = { at: number | null; id: number };

const encodeCursor = ({ at, id }: Key) => Buffer.from(`${at ?? "n"}.${id}`).toString("base64url");
function decodeCursor(cursor: string): Key | null {
  const match = /^(n|\d{1,15})\.([1-9]\d{0,9})$/.exec(Buffer.from(cursor, "base64url").toString());
  if (!match) return null;
  return { at: match[1] === "n" ? null : Number(match[1]), id: Number(match[2]) };
}

/** Negative when `a` sorts before `b`. */
function compare(a: Key, b: Key) {
  if (a.at !== b.at) {
    if (a.at === null) return 1;
    if (b.at === null) return -1;
    return b.at - a.at;
  }
  return b.id - a.id;
}

/**
 * The newest non-deleted message decides the row; system and staff authors are never the student.
 * 13.3 events and cards are skipped, so they never become the preview. An event a staff member
 * caused (booked, plan sent, paper approved...) newer than the student's message answers it, so the
 * thread is no longer Waiting; events the student or the system caused never change Waiting. So
 * does a staff reaction made after it (any message: reacting means they saw it).
 */
// Decided by user id: the student's Stream id is their users.id; `meetta` and staff ids never match it.
const byStudent = (m: ChatMessage, studentId: number) => m.userId === String(studentId) && m.userId !== SYSTEM_USER_ID;

/**
 * 13.6: the student's own messages in the window (not deleted, not events or cards) newer than the
 * viewer's last_read; no read state counts from the beginning. Window only, by design (no "+").
 */
function unreadOf(studentId: number, channel: ChannelThread | undefined, viewerId: number) {
  if (!channel) return 0;
  const lastRead = channel.reads[String(viewerId)] ?? 0;
  return channel.messages.filter((m) => byStudent(m, studentId) && !m.deleted && !m.event && m.at > lastRead).length;
}

function threadOf(student: InboxStudent, channel: ChannelThread | undefined, viewerId: number): InboxThread {
  const last = channel?.messages.find((m) => !m.deleted && !m.event) ?? null;
  const fromStudent = last !== null && byStudent(last, student.id);
  return {
    studentId: student.id,
    channelId: channelIdOf(student.id),
    name: student.name,
    image: googleImage(student.image ?? null),
    lastMessage: last && {
      // An action card shows what it carries (paper or guide), not the staff message.
      text: last.actionPreview ?? last.text,
      at: new Date(last.at).toISOString(),
      fromStudent,
      attachments: last.attachments,
    },
    // The newest message that is not an event, or a staff-caused event or staff reaction, decides: only the first is a student.
    waiting:
      fromStudent &&
      last !== null &&
      !channel?.messages.some(
        (m) =>
          !m.deleted &&
          ((m.staffEvent && m.at > last.at) ||
            m.reactions?.some((r) => r.at > last.at && r.userId !== String(student.id) && r.userId !== SYSTEM_USER_ID)),
      ),
    ownerId: student.ownerId,
    unread: unreadOf(student.id, channel, viewerId),
  };
}

const keyOf = (row: InboxThread): Key => ({ at: row.lastMessage ? Date.parse(row.lastMessage.at) : null, id: row.studentId });

/**
 * GET /api/inbox/threads?filter=waiting|all|mine&q=&cursor= → InboxThreadsPage. Waiting and search
 * filter before paging, so `waitingCount` is the number of rows Waiting shows for this search.
 */
export async function inboxThreadsResponse(
  params: URLSearchParams,
  {
    getStaff,
    students = sqlInboxStudents(db),
    // The Inbox reads Stream live (Waiting clears the moment staff reply); only the bell and Today cache.
    threads = liveThreads,
    logError = defaultLogError,
  }: {
    getStaff: GetStaff;
    students?: (q: string) => Promise<InboxStudent[]>;
    threads?: ReadThreads;
    logError?: LogError;
  },
): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const parsed = query.safeParse({
    filter: params.get("filter") ?? undefined,
    q: params.get("q") ?? undefined,
    cursor: params.get("cursor") ?? undefined,
  });
  const after = parsed.success && parsed.data.cursor ? decodeCursor(parsed.data.cursor) : null;
  if (!parsed.success || (parsed.data.cursor && !after)) {
    return Response.json({ error: "invalid" }, { status: 400, headers });
  }
  const { filter, q } = parsed.data;

  const found = await students(q);
  let rows: InboxThread[];
  try {
    rows = await readThreadRows(found, staff.userId, threads);
  } catch (error) {
    logError(`inbox.threads_failed by=${staff.userId}`, error);
    return Response.json({ error: "chat_unavailable" }, { status: 503, headers });
  }
  const waitingCount = rows.filter((row) => row.waiting).length;

  const shown = rows
    .filter((row) => {
      if (filter === "waiting") return row.waiting;
      // Mine: every student the session user owns (15.3), with or without messages.
      if (filter === "mine") return row.ownerId === staff.userId;
      return true;
    })
    .sort((a, b) => compare(keyOf(a), keyOf(b)))
    .filter((row) => !after || compare(keyOf(row), after) > 0);
  const page = shown.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  const body: InboxThreadsPage = {
    threads: page,
    waitingCount,
    nextCursor: shown.length > PAGE_SIZE && last ? encodeCursor(keyOf(last)) : null,
  };
  return Response.json(body, { headers });
}

type ReadThreads = (channelIds: string[], viewerId: number) => Promise<ChannelThread[]>;
const liveThreads: ReadThreads = (ids, viewer) => chat.channelThreads(ids, viewer);

/**
 * 19.1: one Stream read per window, shared by concurrent callers; a failed read is not kept.
 * shortcut: per server process (each instance reads its own), fine for a few staff servers.
 */
export function createThreadCache({
  read,
  ttlMs,
  now = Date.now,
}: {
  read: () => Promise<ChannelThread[]>;
  ttlMs: number;
  now?: () => number;
}) {
  let kept: { at: number; threads: Promise<Map<string, ChannelThread>> } | null = null;
  return {
    /** 13.6: the next get reads Stream again (a staff read moved its last_read). */
    clear() {
      kept = null;
    },
    get(): Promise<Map<string, ChannelThread>> {
      if (kept && now() - kept.at < ttlMs) return kept.threads;
      const entry = {
        at: now(),
        threads: read().then((list) => new Map(list.map((c) => [c.channelId, c]))),
      };
      kept = entry;
      entry.threads.catch(() => {
        if (kept === entry) kept = null;
      });
      return entry.threads;
    },
  };
}

// Every active student's channel, read as the system user `meetta` (never a staff member). Shared
// across staff, so ChannelThread must stay viewer-independent (every member's read state, never one
// viewer's unread counts or own reactions): inbox.test.ts pins its fields. Bell and Today only: their Waiting may lag a reply by
// 30 s; the Inbox list reads live.
const sharedThreads = createThreadCache({
  ttlMs: 30_000,
  read: async () => {
    const ids = (await sqlInboxStudents(db)("")).map((s) => channelIdOf(s.id));
    return ids.length === 0 ? [] : streamGateway().channelThreads(ids, SYSTEM_USER_ID);
  },
});

/**
 * 13.6 Server Action chatReadChanged: active staff only; drops the shared cache so the next
 * dashboard and bell read sees the staff member's new last_read.
 */
export const createChatReadChanged =
  ({ getStaff, clear = () => sharedThreads.clear() }: { getStaff: GetStaff; clear?: () => void }) =>
  async (): Promise<ChatReadChangedResult> => {
    if (!(await getStaff())) return { ok: false, code: "FORBIDDEN" };
    clear();
    return { ok: true };
  };
export type ChatReadChangedResult = { ok: true } | { ok: false; code: "FORBIDDEN" };

const cachedThreads: ReadThreads = async (ids) => {
  const map = await sharedThreads.get();
  return ids.flatMap((id) => map.get(id) ?? []);
};

/**
 * Each student's thread row; `row.waiting` is the Inbox's Waiting filter. Shared by the Inbox list
 * (live reads), the 20.1 dashboard (Chat replies) and the 19.1 bell (both on the 30 s cache by
 * default). Throws when Stream fails.
 */
export async function readThreadRows(
  found: InboxStudent[],
  viewerId: number,
  threads: ReadThreads = cachedThreads,
): Promise<InboxThread[]> {
  // shortcut: the cache reads every active student's channel (one Stream call per 30 students)
  // every 30 s. Fine for hundreds of students; past that, keep last-message state in Neon.
  const channels = await threads(found.map((s) => channelIdOf(s.id)), viewerId);
  const byChannel = new Map(channels.map((c) => [c.channelId, c]));
  return found.map((s) => threadOf(s, byChannel.get(channelIdOf(s.id)), viewerId));
}

/** Students (never staff, never deactivated: 16.1) whose name matches, with their active journey's owner. */
export const sqlInboxStudents =
  (client: Pick<typeof db, "$queryRaw">) =>
  (q: string): Promise<InboxStudent[]> =>
    client.$queryRaw<InboxStudent[]>`
      SELECT u.id, u.name::text, u.image, j.owner_id AS "ownerId"
      FROM users u
        LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
      WHERE u.role = 'student' AND ${ACTIVE_STUDENT} ${q ? Prisma.sql`AND u.name ILIKE ${like(q)}` : Prisma.empty}`;

// The conversation header and side panel read (inbox-thread.ts), kept importable from here.
export { inboxThreadResponse, threadDetailOf } from "./inbox-thread";
