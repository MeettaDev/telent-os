import "server-only";
import { z } from "zod";
import { bookingModeSchema, bookingPurposeSchema } from "@/features/consultations/types";
import {
  dashboardGroups,
  type Dashboard,
  type DashboardRow,
} from "@/features/dashboard/types";
import type { InboxThread } from "@/features/inbox/types";
import { reviewDocumentOfStep } from "@/features/students/review-documents";
import { actorSchema } from "@/features/students/types/student";
import { ANY_PURPOSE_COUNTED, sqlStore as sqlBookingStore } from "./consultation-actions";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { readThreadRows, sqlInboxStudents } from "./inbox";
import { prop } from "./pg-errors";
import { fillPlaceholders } from "./student-checklist";
import {
  ACTIVE_STUDENT,
  PLAN_TO_WRITE,
  sqlStudentReader,
  studentsFrom,
  WAITING_ATTEMPTS,
  type StudentReader,
} from "./students";

// Today dashboard (feature doc 20.1): tiles, the Do first queue and the sidebar counts in one
// staff-only read. Rows and counts reuse the Students list SQL (studentsFrom and its filters), so a
// tile always equals its list's total and the Review/Plan/No next action rows. Yangon days come from SQL.

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;

/** Raw SQL rows; Yangon days ("YYYY-MM-DD") already computed in SQL. */
export type DashboardReader = {
  /** The Yangon today and tomorrow. */
  days(): Promise<unknown>;
  /** Every row kind except chat, against `today` (the Yangon day days() gave, read once per request). */
  rows(today: string): Promise<unknown[]>;
  /** Per waiting thread: the Yangon day the student wrote, and their active journey (nulls without one). */
  chatFacts(threads: { studentId: number; at: string }[]): Promise<unknown[]>;
  /** The /api/consultations/today count. */
  consultationsToday(): Promise<unknown>;
};

const YANGON = "Asia/Yangon";
const sql = Prisma.sql;
const yangonDay = (at: Prisma.Sql, plus = 0) =>
  sql`to_char((${at} AT TIME ZONE ${YANGON})::date + ${plus}::int, 'YYYY-MM-DD')`;

// The student and their active journey, from studentsFrom's `u`, `j` and `o`.
const PERSON = sql`u.id AS "studentId", u.name::text AS "studentName", j.id AS "journeyId", j.revision,
  j.next_actor::text AS turn, o.id AS "ownerId", o.name::text AS "ownerName"`;

// The 2-day promise counts calendar days from the item's own Yangon day.
const promised = (kind: string, at: Prisma.Sql, filter: Prisma.Sql) => sql`
  SELECT x.*, ${yangonDay(sql`x.at`, 2)} AS "dueDay" FROM (
    SELECT ${kind} AS kind, ${PERSON}, ${at} AS at ${filter}) x`;

export const sqlDashboardReader = (client: Pick<typeof db, "$queryRaw">): DashboardReader => ({
  async days() {
    const [row] = await client.$queryRaw<unknown[]>`
      SELECT to_char(d, 'YYYY-MM-DD') AS today, to_char(d + 1, 'YYYY-MM-DD') AS tomorrow
      FROM (SELECT (now() AT TIME ZONE ${YANGON})::date AS d) t`;
    return row;
  },
  async rows(today) {
    const day = sql`${today}::date`;
    const parts = await Promise.all([
      // Review: n and the oldest attempt follow WAITING_REVIEW's attempts exactly.
      client.$queryRaw<unknown[]>`
        SELECT x.*, ${yangonDay(sql`x.at`, 2)} AS "dueDay",
          c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course,
          c.plan_snapshot->>'topik' AS level, up.min_topik::float8 AS "programMinTopik", ro.min_topik::float8 AS "routeMinTopik"
        FROM (
          SELECT 'review' AS kind, ${PERSON}, j.active_checklist_id AS "checklistId",
            (SELECT count(*)::int ${WAITING_ATTEMPTS}) AS count,
            (SELECT min(a.submitted_at) ${WAITING_ATTEMPTS}) AS at,
            (SELECT json_build_object('stepKey', s.step_key, 'stepTitle', s.content->'title',
                'taskTitle', (SELECT t.content->'title' FROM tasks t WHERE t.id = ct.task_id))
              ${WAITING_ATTEMPTS} ORDER BY a.submitted_at, a.id LIMIT 1) AS oldest
          ${studentsFrom({ review: true })}) x
          LEFT JOIN student_checklists c ON c.id = x."checklistId"
          LEFT JOIN university_programs up ON up.id = c.university_program_id
          LEFT JOIN routes ro ON ro.id = c.route_id`,
      client.$queryRaw<unknown[]>(
        promised(
          "plan",
          sql`(SELECT max(b.starts_at) FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation')`,
          sql`${studentsFrom({})} AND ${PLAN_TO_WRITE}`,
        ),
      ),
      // One pending request per journey (partial unique index).
      client.$queryRaw<unknown[]>(
        promised(
          "changeRequest",
          sql`(SELECT rc.requested_at FROM route_change_requests rc WHERE rc.journey_id = j.id AND rc.status = 'pending')`,
          studentsFrom({ changes: true }),
        ),
      ),
      client.$queryRaw<unknown[]>`
        SELECT 'noNextAction' AS kind, ${PERSON}, NULL::text AS "dueDay", NULL::timestamptz AS at,
          j.custom_action AS "customAction", to_char(j.next_check, 'YYYY-MM-DD') AS "nextCheck"
        ${studentsFrom({ attention: true })}`,
      // The Consultations count's bookings (ANY_PURPOSE_COUNTED) for today and tomorrow; earlier ones
      // still open need an outcome. Unlike that count, deactivated students are left out (16). Journey
      // and owner are the student's active journey (Claim and Mine), not the booking's own.
      client.$queryRaw<unknown[]>`
        SELECT CASE WHEN b.starts_at < ${day}::timestamp AT TIME ZONE ${YANGON} THEN 'outcome' ELSE 'consultation' END AS kind,
          ${PERSON}, b.id::text AS "bookingId", b.mode, b.purpose, b.starts_at AS at, ${yangonDay(sql`b.starts_at`)} AS "dueDay"
        FROM booking b
          JOIN student_journeys bj ON bj.id = b.journey_id
          JOIN users u ON u.id = bj.student_id
          LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
          LEFT JOIN users o ON o.id = j.owner_id
        WHERE ${ANY_PURPOSE_COUNTED}
          AND b.starts_at < (${day} + 2)::timestamp AT TIME ZONE ${YANGON}
          AND u.role = 'student' AND ${ACTIVE_STUDENT}`,
    ]);
    return parts.flat();
  },
  chatFacts(threads) {
    return client.$queryRaw<unknown[]>`
      SELECT x.id AS "studentId", ${yangonDay(sql`x.at`)} AS "dueDay", j.id AS "journeyId", j.revision,
        j.next_actor::text AS turn, o.id AS "ownerId", o.name::text AS "ownerName"
      FROM unnest(${threads.map((t) => t.studentId)}::int[], ${threads.map((t) => t.at)}::timestamptz[]) AS x(id, at)
        LEFT JOIN student_journeys j ON j.student_id = x.id AND j.status = 'active'
        LEFT JOIN users o ON o.id = j.owner_id`;
  },
  consultationsToday: () => sqlBookingStore(client).todayOpen(),
});

const days = z.object({ today: z.string(), tomorrow: z.string() });
const storedTitle = z.object({ en: z.string(), mm: z.string().nullish().transform((v) => v ?? "") });
const journeyColumns = {
  // Null only on a booking row whose student has no active journey any more.
  journeyId: z.string().nullable(),
  revision: z.number().int().nullable(),
  turn: actorSchema.nullable(),
  ownerId: z.number().int().nullable(),
  ownerName: z.string().nullable(),
};
const sqlRow = z.object({
  kind: z.enum(["review", "consultation", "outcome", "plan", "changeRequest", "noNextAction"]),
  studentId: z.number().int(),
  studentName: z.string(),
  dueDay: z.string().nullable(),
  at: z.date().nullable(),
  ...journeyColumns,
  // review
  count: z.number().int().nullish(),
  oldest: z.object({ stepKey: z.string(), stepTitle: z.unknown(), taskTitle: z.unknown() }).nullish(),
  school: z.string().nullish(),
  course: z.string().nullish(),
  level: z.string().nullish(),
  programMinTopik: z.number().nullish(),
  routeMinTopik: z.number().nullish(),
  // consultation, outcome
  bookingId: z.string().nullish(),
  mode: bookingModeSchema.nullish(),
  purpose: bookingPurposeSchema.nullish(),
  // noNextAction
  customAction: z.string().nullish(),
  nextCheck: z.string().nullish(),
});
const chatFact = z.object({
  studentId: z.number().int(),
  dueDay: z.string(),
  journeyId: z.string().nullable(),
  revision: z.number().int().nullable(),
  turn: actorSchema.nullable(),
  ownerId: z.number().int().nullable(),
  ownerName: z.string().nullable(),
});

type Journey = DashboardRow["journey"];
const journeyOf = (r: {
  journeyId: string | null;
  revision: number | null;
  turn: z.infer<typeof actorSchema> | null;
  ownerId: number | null;
  ownerName: string | null;
}): Journey =>
  r.journeyId === null || r.revision === null || r.turn === null
    ? null
    : {
        id: r.journeyId,
        revision: r.revision,
        turn: r.turn,
        owner: r.ownerId === null ? null : { id: r.ownerId, name: r.ownerName ?? "" },
      };

function detailOf(r: z.infer<typeof sqlRow>): DashboardRow["detail"] {
  if (r.kind === "review") {
    const fill = fillPlaceholders({
      school: r.school ?? null,
      course: r.course ?? null,
      level: r.level ?? null,
      program_min_topik: r.programMinTopik ?? null,
      route_min_topik: r.routeMinTopik ?? null,
    });
    const title = (raw: unknown) => {
      const parsed = storedTitle.safeParse(raw);
      return fill(parsed.success ? parsed.data : { en: "", mm: "" });
    };
    return {
      count: r.count ?? 1,
      documentId: (r.oldest && reviewDocumentOfStep(r.oldest.stepKey)) ?? undefined,
      stepTitle: title(r.oldest?.stepTitle),
      taskTitle: title(r.oldest?.taskTitle),
    };
  }
  if (r.kind === "consultation" || r.kind === "outcome")
    return { mode: r.mode ?? undefined, purpose: r.purpose ?? undefined };
  if (r.kind === "noNextAction")
    return { customAction: r.customAction ?? null, nextCheck: r.nextCheck ?? null };
  return {};
}

const keyOf = (r: z.infer<typeof sqlRow>) =>
  r.bookingId ? `${r.kind}:${r.studentId}:${r.bookingId}` : `${r.kind}:${r.studentId}`;

const groupOf = (kind: DashboardRow["kind"], dueDay: string | null, d: z.infer<typeof days>): DashboardRow["group"] => {
  if (kind === "noNextAction") return "noNextAction";
  // A dated kind without a day (none expected) is shown, not lost: Overdue.
  if (dueDay === null) return "overdue";
  if (dueDay < d.today) return "overdue";
  if (dueDay === d.today) return "today";
  if (dueDay === d.tomorrow) return "tomorrow";
  return "later";
};

// Nulls sort last.
const cmp = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1;
const order = (a: DashboardRow, b: DashboardRow) =>
  dashboardGroups.indexOf(a.group) - dashboardGroups.indexOf(b.group) ||
  cmp(a.dueDay, b.dueDay) ||
  cmp(a.at, b.at) ||
  cmp(a.key, b.key);

/** Resolves like `promise`, or rejects after `ms`. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const headers = { "Cache-Control": "no-store" };
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

/** Every active student's thread row for the viewer (no search): the same rows as GET /api/inbox/threads. */
const inboxThreads = async (viewerId: number) => readThreadRows(await sqlInboxStudents(db)(""), viewerId);

/**
 * GET /api/dashboard → Dashboard. 401 without staff. Stream failing or slower than 5 s → chatReplies
 * and inboxUnread null, no chat rows.
 */
export async function dashboardResponse({
  getStaff,
  reader = sqlDashboardReader(db),
  students = sqlStudentReader(db),
  threads = inboxThreads,
  timeoutMs = 5_000,
  logError = defaultLogError,
}: {
  getStaff: GetStaff;
  reader?: DashboardReader;
  students?: StudentReader;
  threads?: (viewerId: number) => Promise<InboxThread[]>;
  timeoutMs?: number;
  logError?: LogError;
}): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  try {
    const body = await readDashboard(staff.userId, { reader, students, threads, timeoutMs, logError });
    return Response.json(body, { headers });
  } catch (error) {
    logError(`dashboard.read_failed by=${staff.userId}`, error);
    throw error;
  }
}

async function readDashboard(
  staffId: number,
  {
    reader,
    students,
    threads,
    timeoutMs,
    logError,
  }: {
    reader: DashboardReader;
    students: StudentReader;
    threads: (viewerId: number) => Promise<InboxThread[]>;
    timeoutMs: number;
    logError: LogError;
  },
): Promise<Dashboard> {
  // The Students list's own ranges (everyone, first page of none), so totals match the links.
  const total = async (filter: { review?: true; plans?: true; attention?: true }) =>
    (
      await students.list({
        offset: 0,
        limit: 0,
        q: undefined,
        turn: undefined,
        attention: false,
        changes: false,
        review: false,
        owner: undefined,
        ...filter,
      })
    ).total;
  // Chat is optional: Stream failing or slow leaves no chat rows and chatReplies and inboxUnread
  // null; the chat facts read (Neon) failing nulls chatReplies and its rows only. The rest still answers.
  const failed = (error: unknown) => {
    logError(`dashboard.chat_failed by=${staffId}`, error);
    return null;
  };
  const streamRead = withTimeout(threads(staffId), timeoutMs).catch(failed);
  const chat = streamRead
    .then(async (all) => {
      if (all === null) return null;
      const waiting = all.filter((t) => t.waiting);
      const written = waiting.flatMap((t) =>
        t.lastMessage ? [{ thread: t, studentId: t.studentId, at: t.lastMessage.at }] : [],
      );
      const facts =
        written.length === 0
          ? []
          : z.array(chatFact).parse(await reader.chatFacts(written.map(({ studentId, at }) => ({ studentId, at }))));
      return { count: waiting.length, written, facts: new Map(facts.map((f) => [f.studentId, f])) };
    })
    .catch(failed);
  const inboxUnread = streamRead.then((all) => (all === null ? null : all.reduce((sum, t) => sum + t.unread, 0)));
  const [d, consultations, studentsTotal, reviews, plans, noNextAction, chatRead, unreadTotal] = await Promise.all([
    reader.days().then((r) => days.parse(r)),
    reader.consultationsToday().then((n) => z.number().int().parse(n)),
    total({}),
    total({ review: true }),
    total({ plans: true }),
    total({ attention: true }),
    chat,
    inboxUnread,
  ]);
  // Rows group by the same Yangon day they were read against.
  const raw = z.array(sqlRow).parse(await reader.rows(d.today));

  const rows: DashboardRow[] = raw.map((r) => ({
    kind: r.kind,
    key: keyOf(r),
    group: groupOf(r.kind, r.dueDay, d),
    dueDay: r.dueDay,
    at: r.at?.toISOString() ?? null,
    student: { id: r.studentId, name: r.studentName },
    journey: journeyOf(r),
    detail: detailOf(r),
  }));

  for (const { thread, at } of chatRead?.written ?? []) {
    const fact = chatRead?.facts.get(thread.studentId);
    if (!fact) continue;
    rows.push({
      kind: "chat",
      key: `chat:${thread.studentId}`,
      group: groupOf("chat", fact.dueDay, d),
      dueDay: fact.dueDay,
      at,
      student: { id: thread.studentId, name: thread.name },
      journey: journeyOf(fact),
      detail: { text: (thread.lastMessage?.text ?? "").trim().split("\n")[0].trim() },
    });
  }
  rows.sort(order);

  return {
    today: d.today,
    counts: {
      reviews,
      chatReplies: chatRead === null ? null : chatRead.count,
      inboxUnread: unreadTotal,
      consultations,
      plans,
      noNextAction,
      // Sidebar badge: only what needs staff now (overdue, today, no next action), not tomorrow or later.
      queue: rows.filter((r) => r.group === "overdue" || r.group === "today" || r.group === "noNextAction").length,
      students: studentsTotal,
    },
    rows,
  };
}
