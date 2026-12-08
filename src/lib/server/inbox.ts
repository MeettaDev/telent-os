import "server-only";
import { z } from "zod";
import {
  inboxFilters,
  type InboxThread,
  type InboxThreadDetail,
  type InboxThreadsPage,
} from "@/features/inbox/types";
import { reviewDocumentOfTask, reviewDocuments } from "@/features/students/review-documents";
import type { ChecklistStep, StudentChecklistPage } from "@/features/students/types/checklist";
import type { StudentDetail } from "@/features/students/types/detail";
import { channelIdOf, chat, SYSTEM_USER_ID, type ChannelThread } from "./chat";
import { buildChecklistPage, sqlChecklistStore } from "./student-checklist";
import { dbDetailStore, rawDetail } from "./student-detail";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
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
 * thread is no longer Waiting; events the student or the system caused never change Waiting.
 */
function threadOf(student: InboxStudent, channel: ChannelThread | undefined): InboxThread {
  const last = channel?.messages.find((m) => !m.deleted && !m.event) ?? null;
  // Decided by user id: the student's Stream id is their users.id; `meetta` and staff ids never match it.
  const fromStudent = last !== null && last.userId === String(student.id) && last.userId !== SYSTEM_USER_ID;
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
    // The newest message that is not an event, or a staff-caused event, decides: only the first is a student.
    waiting: fromStudent && last !== null && !channel?.messages.some((m) => !m.deleted && m.staffEvent && m.at > last.at),
    ownerId: student.ownerId,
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
    threads,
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

/**
 * Each student's thread row; `row.waiting` is the Inbox's Waiting filter. Shared by the Inbox list
 * and the 20.1 dashboard (Chat replies). Throws when Stream fails.
 */
export async function readThreadRows(
  found: InboxStudent[],
  viewerId: number,
  threads: ReadThreads = (ids, viewer) => chat.channelThreads(ids, viewer),
): Promise<InboxThread[]> {
  // shortcut: reads every matching student's channel per request (one Stream call per 30
  // students). Fine for hundreds of students; past that, keep last-message state in Neon.
  const channels = await threads(found.map((s) => channelIdOf(s.id)), viewerId);
  const byChannel = new Map(channels.map((c) => [c.channelId, c]));
  return found.map((s) => threadOf(s, byChannel.get(channelIdOf(s.id))));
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

// Conversation header and side panel (13.1), from the student pages' existing reads.

type DetailSlice = Pick<StudentDetail, "id" | "name" | "journey" | "plan" | "savedUniversities"> & { image?: string | null };
const checklistStore = sqlChecklistStore(db);
const OPEN = new Set<ChecklistStep["status"]>(["current", "submitted", "changes_requested"]);

/** The deepest open step under `steps`, depth first, else null. */
function openStep(steps: ChecklistStep[]): ChecklistStep | null {
  const open = steps.find((s) => OPEN.has(s.status));
  if (!open) return null;
  return openStep(open.steps) ?? open;
}

const anyStep = (steps: ChecklistStep[], test: (s: ChecklistStep) => boolean): boolean =>
  steps.some((s) => test(s) || anyStep(s.steps, test));

export function threadDetailOf(detail: DetailSlice, page: StudentChecklistPage): InboxThreadDetail {
  const tasks = page.checklist?.view === "active" ? page.checklist.tasks : [];
  const task = tasks.find((t) => OPEN.has(t.status)) ?? null;
  const current = task && openStep(task.steps);
  // The first review page with an attempt waiting for staff.
  const review =
    tasks
      .map((t) => reviewDocumentOfTask(t.taskKey))
      .find((id, i) => {
        if (!id) return false;
        const keys: readonly string[] = reviewDocuments[id].stepKeys;
        return anyStep(tasks[i].steps, (s) => keys.includes(s.stepKey) && s.status === "submitted");
      }) ?? null;
  const saved = detail.savedUniversities[0];
  const { journey } = detail;
  return {
    studentId: detail.id,
    channelId: channelIdOf(detail.id),
    name: detail.name,
    image: detail.image ?? null,
    ownerId: journey?.owner?.id ?? null,
    stage: journey?.stage ?? null,
    step: task && {
      task: task.content.title,
      step: current?.content.title ?? null,
      status: current?.status ?? task.status,
    },
    university: detail.plan
      ? { name: detail.plan.university, program: detail.plan.program || null, intake: detail.plan.start || null }
      : saved
        ? { name: saved.universityName, program: null, intake: null }
        : null,
    nextAction: journey && {
      text: journey.customAction,
      turn: journey.turn,
      nextCheck: journey.nextCheck,
      reviewDocumentId: review,
    },
  };
}

// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

// The student pages' own reads, called directly (the route has already checked the session).
async function readDetail(studentId: number): Promise<DetailSlice | null> {
  const row = await dbDetailStore.find(studentId);
  return row === null ? null : rawDetail.parse(row);
}
async function readChecklist(studentId: number): Promise<StudentChecklistPage | null> {
  const header = await checklistStore.header(studentId, "active");
  if (header === null) return null;
  const rows = header.journey_id && header.checklist_id ? await checklistStore.tree(header.checklist_id, header.journey_id) : null;
  return buildChecklistPage(header, rows);
}

/**
 * GET /api/inbox/threads/[studentId] → InboxThreadDetail. Ensures the student's channel first
 * (creates or repairs it), so opening a thread always has a channel to watch. 401 without staff,
 * 404 bad id or not a student, 503 when Stream fails.
 */
export async function inboxThreadResponse(
  id: string,
  {
    getStaff,
    ensureChannel = (studentId) => chat.ensureStudentChannel(studentId),
    detail = readDetail,
    checklist = readChecklist,
    logError = defaultLogError,
  }: {
    getStaff: GetStaff;
    ensureChannel?: (studentId: number) => Promise<{ channelId: string } | null>;
    detail?: (studentId: number) => Promise<DetailSlice | null>;
    checklist?: (studentId: number) => Promise<StudentChecklistPage | null>;
    logError?: LogError;
  },
): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  let channel: { channelId: string } | null;
  try {
    channel = await ensureChannel(studentId.data);
  } catch (error) {
    logError(`inbox.ensure_channel_failed student=${studentId.data} by=${staff.userId}`, error);
    return Response.json({ error: "chat_unavailable" }, { status: 503, headers });
  }
  if (!channel) return Response.json({ error: "not_found" }, { status: 404, headers });
  const [row, page] = await Promise.all([
    detail(studentId.data),
    checklist(studentId.data),
  ]);
  if (!row) return Response.json({ error: "not_found" }, { status: 404, headers });
  const body = threadDetailOf(row, page ?? { hasJourney: false, hasPrevious: false, checklist: null });
  return Response.json(body, { headers });
}
