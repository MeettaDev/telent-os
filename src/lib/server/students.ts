import "server-only";
import { z } from "zod";
import { actorSchema } from "@/features/students/types/student";
import { LEGALIZED_STAGE_PREFIX } from "@/shared/evidence/stage-status";
import {
  routeGroups,
  studentCountsSchema,
  studentsListQuerySchema,
  type RouteGroup,
  type StudentCounts,
  type StudentsBoard,
  type StudentsList,
  type StudentsListQuery,
} from "@/features/students/types/list";
import { db } from "./db";
import { reviewStepKeys } from "./evidence-review";
import { PROTECTED_KEYS } from "@/shared/steps/protected-keys";
import { DEFAULT_STAGES, hostOf, isBuiltInStage, parseStages, visibleStages, type StageInfo } from "@/shared/checklist/status";
import { Prisma } from "./generated/prisma/client";

// Students list read (feature doc 02.1). Any staff member may read every student.

type GetStaff = () => Promise<{ userId: number } | null>;
type ListRange = Pick<
  StudentsListQuery,
  "q" | "turn" | "attention" | "changes" | "review"
> & {
  offset: number;
  limit: number;
  /** 15.3: a staff id (Mine: the viewer, from the session), "none" (Unassigned), or everyone. */
  owner: number | "none" | undefined;
  /** 16.2: only deactivated students instead of only active ones (the default). */
  deactivated?: boolean;
  /** 20.1: a plan to write or an open change request (the Plans tile). */
  plans?: boolean;
  /** 23.1 route chip, from the active journey's plan route. */
  route?: RouteGroup;
  /** 23.1 Plans to confirm: the plan was sent and waits on the student. */
  confirm?: boolean;
  /** 23.1 Deadline this week: next check from the Yangon today through today + 6. */
  deadline?: boolean;
};
/** The list's WHERE inputs; the 20.1 dashboard reads its rows through the same FROM. */
export type StudentFilter = Partial<Omit<ListRange, "offset" | "limit">>;

/** Raw rows, newest first; journey, plan and owner columns are null without an active journey. */
export type StudentReader = {
  list(range: ListRange): Promise<{ rows: unknown[]; total: number }>;
};
/** 23.1: the list reader plus the counts and the Board read (the Students page's reads). */
export type StudentsReader = StudentReader & {
  /** One flat row: `{ all, "turn.meetta", "route.e7m", "stage.visa", ... }` (see studentCounts). */
  counts(filter: StudentFilter): Promise<unknown>;
  /** 35.5: per staff stage key on an active checklist, that newest checklist's `stages` ({ key, stages }). */
  staffStages(): Promise<unknown[]>;
  /** Active-journey students, newest first, at most `limit`; totals over every matching student. */
  board(
    filter: StudentFilter,
    limit: number,
  ): Promise<{ rows: unknown[]; total: number; withoutJourney: number }>;
};

/** 23.1 route chips: plan route ids per group; `other` is any route outside these, or none. */
const ROUTE_IDS: Record<Exclude<RouteGroup, "other">, string[]> = {
  e7m: ["e7m"],
  root: ["root"],
  caregiver: ["care", "care_ba"],
};

// Every student (never staff) with their active journey, its plan (one per journey) and route.
const STUDENTS_JOINS = Prisma.sql`FROM users u
    LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
    LEFT JOIN users o ON o.id = j.owner_id
    LEFT JOIN student_plans p ON p.journey_id = j.id
    LEFT JOIN routes r ON r.id = p.route_id`;

/**
 * The list's WHERE: students matching the search and every filter. Never deactivated ones
 * (16.1), except under the 16.2 Deactivated filter, which shows only them. Filters AND together.
 */
export const studentsWhere = ({
  q,
  turn,
  attention,
  changes,
  review,
  owner,
  deactivated,
  plans,
  route,
  confirm,
  deadline,
}: StudentFilter) => Prisma.sql`u.role = 'student'
    AND ${deactivated ? Prisma.sql`u."deactivatedAt" IS NOT NULL` : ACTIVE_STUDENT}
    ${q ? searchFilter(like(q)) : Prisma.empty}
    ${turn ? Prisma.sql`AND j.next_actor = ${turn}::next_actor` : Prisma.empty}
    ${attention ? NEEDS_ACTION : Prisma.empty}
    ${changes ? OPEN_CHANGE_REQUEST : Prisma.empty}
    ${review ? WAITING_REVIEW : Prisma.empty}
    ${plans ? Prisma.sql`AND (${PLAN_TO_WRITE} OR ${PENDING_CHANGE})` : Prisma.empty}
    ${routeFilter(route)}
    ${confirm ? PLAN_TO_CONFIRM : Prisma.empty}
    ${deadline ? DEADLINE_THIS_WEEK : Prisma.empty}
    ${ownerFilter(owner)}`;

/** The list's FROM and WHERE; the 20.1 dashboard reads its rows through it too. */
export const studentsFrom = (filter: StudentFilter) => Prisma.sql`
  ${STUDENTS_JOINS}
  WHERE ${studentsWhere(filter)}`;

// 23.1: name or email, or the active journey's phone or NRC (staff-only columns; this API is staff-only).
const searchFilter = (pattern: string) =>
  Prisma.sql`AND (u.name ILIKE ${pattern} OR u.email ILIKE ${pattern} OR j.phone ILIKE ${pattern} OR j.nrc ILIKE ${pattern})`;

const routeFilter = (route: RouteGroup | undefined) => {
  if (!route) return Prisma.empty;
  if (route !== "other") return Prisma.sql`AND p.route_id IN (${Prisma.join(ROUTE_IDS[route])})`;
  return Prisma.sql`AND (p.route_id IS NULL OR p.route_id NOT IN (${Prisma.join(Object.values(ROUTE_IDS).flat())}))`;
};

// 23.1 Plans to confirm: the active journey's plan was sent and waits on the student.
const PLAN_TO_CONFIRM = Prisma.sql`AND p.status = 'sent'`;

// 23.1 Deadline this week: next check from the Yangon today through today + 6 (as NEEDS_ACTION's day).
const DEADLINE_THIS_WEEK = Prisma.sql`AND j.next_check BETWEEN (now() AT TIME ZONE 'Asia/Yangon')::date AND (now() AT TIME ZONE 'Asia/Yangon')::date + 6`;

/** 16.1: not deactivated (deleted by staff or by the student). Every staff list and count uses it. */
export const ACTIVE_STUDENT = Prisma.sql`u."deactivatedAt" IS NULL`;

// Unassigned means an active journey with no owner, so students who can't be assigned never show.
const ownerFilter = (owner: ListRange["owner"]) => {
  if (owner === undefined) return Prisma.empty;
  if (owner === "none") return Prisma.sql`AND j.id IS NOT NULL AND j.owner_id IS NULL`;
  return Prisma.sql`AND j.owner_id = ${owner}::int`;
};

// An active journey with no next action (blank counts), or one whose check date passed (Yangon day).
export const NEEDS_ACTION = Prisma.sql`AND j.id IS NOT NULL
    AND (NULLIF(btrim(j.custom_action), '') IS NULL OR j.next_check < (now() AT TIME ZONE 'Asia/Yangon')::date)`;

// One pending request per journey (partial unique index) and one active journey per student,
// so this list's total is the number of open change requests on active journeys.
const PENDING_CHANGE = Prisma.sql`EXISTS (SELECT 1 FROM route_change_requests rc WHERE rc.journey_id = j.id AND rc.status = 'pending')`;
export const OPEN_CHANGE_REQUEST = Prisma.sql`AND ${PENDING_CHANGE}`;

// 20.1: an active journey with a completed consultation and no plan yet. Plans are only inserted
// as sent, so a journey with an open change request (which needs a sent plan) never matches too.
export const PLAN_TO_WRITE = Prisma.sql`(j.id IS NOT NULL
    AND EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation')
    AND NOT EXISTS (SELECT 1 FROM student_plans sp WHERE sp.journey_id = j.id))`;

// 07.2: a reviewable step (one staff can open: reviewStepKeys) of the active checklist whose
// latest attempt waits for staff. Passport now; 08–11 add theirs to reviewDocuments. 08.4: a
// Legalized stage (shared isLegalizedStage) counts any submitted attempt, one per paper; other
// steps keep the latest attempt (completed arrival steps hold old open attempts).
// 35.4: staff-added upload steps (key outside PROTECTED_KEYS) count too; they open at "item-<stepKey>".
// 20.1: the dashboard counts and dates a student's review row from these same attempts.
export const WAITING_ATTEMPTS = Prisma.sql`FROM student_checklist_tasks ct
    JOIN task_steps s ON s.task_id = ct.task_id AND (s.step_key IN (${Prisma.join([...reviewStepKeys])})
      OR (s.kind = 'upload' AND s.step_key <> ALL(${Object.keys(PROTECTED_KEYS)}::text[])))
    JOIN submission a ON a.task_step_id = s.id AND a.status = 'submitted'
  WHERE ct.checklist_id = j.active_checklist_id
    AND (s.step_key LIKE ${`${LEGALIZED_STAGE_PREFIX}%`}
      OR a.attempt = (SELECT max(b.attempt) FROM submission b WHERE b.task_step_id = s.id))`;
export const WAITING_REVIEW = Prisma.sql`AND EXISTS (SELECT 1 ${WAITING_ATTEMPTS})`;

// Search text is matched literally: escape LIKE's wildcards and its escape character.
export const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** The SQL reader on a client (db tests pass a rolled-back transaction). */
/**
 * 23.1 counts, one query. Each number counts the list's WHERE (studentsWhere) with every other
 * filter and the search applied and only its own group replaced, so a chip or tile equals the
 * list it opens:
 * - all: the route group's All (route dropped). Includes students without an active journey.
 * - turn.all / turn.<actor> / turn.attention: the status group (turn and attention) dropped, then
 *   set to nothing (All), that turn, or attention=1 (No next action).
 * - route.<group>: route set to that group (other includes students without a journey).
 * - plansToConfirm: confirm=1 added; deadlineThisWeek: deadline=week added.
 * - stage: the full filter (all groups), grouped by the active journey's effective stage (35.5:
 *   staff stages too; see stageCounts): the Board columns.
 */
export const studentCounts = (filter: StudentFilter): [string, Prisma.Sql][] => {
  const status = { turn: undefined, attention: false };
  return [
    ["all", studentsWhere({ ...filter, route: undefined })],
    ["turn.all", studentsWhere({ ...filter, ...status })],
    ...actorSchema.options.map((turn): [string, Prisma.Sql] => [
      `turn.${turn}`,
      studentsWhere({ ...filter, ...status, turn }),
    ]),
    ["turn.attention", studentsWhere({ ...filter, ...status, attention: true })],
    ...routeGroups.map((route): [string, Prisma.Sql] => [
      `route.${route}`,
      studentsWhere({ ...filter, route }),
    ]),
    ["plansToConfirm", studentsWhere({ ...filter, confirm: true })],
    ["deadlineThisWeek", studentsWhere({ ...filter, deadline: true })],
  ];
};

/** 35.5: the stages the app shows for these task stages (null = no checklist: all of them). */
export function visibleOf(stages: StageInfo[], taskStages: readonly string[] | null): StageInfo[] {
  const keys = visibleStages(taskStages?.map((stage) => ({ stage })) ?? null, stages.map((s) => s.key));
  return stages.filter((s) => keys.includes(s.key));
}

/** 35.5: the active checklist's task stages (effective keys) for the visible stages; NULL = no checklist. */
export const TASK_STAGES = Prisma.sql`CASE WHEN j.active_checklist_id IS NOT NULL THEN COALESCE((
            SELECT array_agg(DISTINCT COALESCE(t.stage_key, t.stage::text))
            FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.journey_id = ct.journey_id
            WHERE ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id), '{}') END AS "taskStages"`;

// One row per student; journey, plan and owner columns are null without an active journey.
const ROW_COLUMNS = Prisma.sql`u.id, u.name::text, u.email, u.image, u."createdById" IS NOT NULL AS "staffCreated",
          u."claimedAt", u."createdAt", COALESCE(j.current_stage_key, j.current_stage::text) AS stage,
          (SELECT c.stages FROM student_checklists c WHERE c.id = j.active_checklist_id AND c.journey_id = j.id) AS stages,
          ${TASK_STAGES},
          j.custom_action AS "customAction",
          to_char(j.next_check, 'YYYY-MM-DD') AS "nextCheck", j.next_actor::text AS turn,
          o.id AS "ownerId", o.name::text AS "ownerName",
          EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.user_id = u.id) AS "onboardingDone",
          EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation')
            AS "consultationDone",
          EXISTS (SELECT 1 FROM route_change_requests rc WHERE rc.journey_id = j.id AND rc.status = 'pending')
            AS "changePending",
          u."deactivatedAt" IS NOT NULL AS deactivated,
          r.id AS "routeId", r.code AS "routeCode", NULLIF(btrim(p.university), '') AS school,
          p.status::text AS "planStatus", to_char(j.start_date, 'YYYY-MM-DD') AS "startDate",
          NULLIF(btrim(j.contact_channel), '') AS "contactChannel"`;

/** The SQL reader on a client (db tests pass a rolled-back transaction). */
export const sqlStudentReader = (client: Pick<typeof db, "$queryRaw">): StudentsReader => ({
  async list(range) {
    const [rows, [{ total }]] = await Promise.all([
      client.$queryRaw<unknown[]>`
        SELECT ${ROW_COLUMNS}
        ${studentsFrom(range)}
        ORDER BY u."createdAt" DESC, u.id DESC
        LIMIT ${range.limit} OFFSET ${range.offset}`,
      client.$queryRaw<
        { total: number }[]
      >`SELECT count(*)::int AS total ${studentsFrom(range)}`,
    ]);
    return { rows, total };
  },
  async counts(filter) {
    const columns = studentCounts(filter).map(
      ([alias, where]) => Prisma.sql`count(*) FILTER (WHERE ${where})::int AS ${Prisma.raw(`"${alias}"`)}`,
    );
    // 35.5: the Board columns as one GROUP BY on the effective stage, as { key: n } (stage keys stay values).
    const stage = Prisma.sql`COALESCE((SELECT json_object_agg(g.key, g.n) FROM (
        SELECT COALESCE(j.current_stage_key, j.current_stage::text) AS key, count(*)::int AS n ${STUDENTS_JOINS}
        WHERE u.role = 'student' AND ${studentsWhere(filter)} AND j.id IS NOT NULL GROUP BY 1) g), '{}') AS "stage"`;
    const [row] = await client.$queryRaw<Record<string, unknown>[]>`
      SELECT ${Prisma.join([...columns, stage])} ${STUDENTS_JOINS} WHERE u.role = 'student'`;
    return row;
  },
  async staffStages() {
    return client.$queryRaw<unknown[]>`
      SELECT DISTINCT ON (s.e->>'key') s.e->>'key' AS key, c.stages
      FROM student_journeys j
        JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.stages) = 'array' THEN c.stages ELSE '[]'::jsonb END) s(e)
      WHERE j.status = 'active' AND s.e->>'key' LIKE 'stage-%'
      ORDER BY s.e->>'key', c.assigned_at DESC, c.id DESC`;
  },
  async board(filter, limit) {
    const [rows, [totals]] = await Promise.all([
      client.$queryRaw<unknown[]>`
        SELECT ${ROW_COLUMNS}
        ${studentsFrom(filter)} AND j.id IS NOT NULL
        ORDER BY u."createdAt" DESC, u.id DESC
        LIMIT ${limit}`,
      client.$queryRaw<{ total: number; withoutJourney: number }[]>`
        SELECT count(*) FILTER (WHERE j.id IS NOT NULL)::int AS total,
          count(*) FILTER (WHERE j.id IS NULL)::int AS "withoutJourney"
        ${studentsFrom(filter)}`,
    ]);
    return { rows, ...totals };
  },
});
const dbReader = sqlStudentReader(db);

// Only Google profile photos reach the page; any other stored image URL is dropped.
export function googleImage(image: string | null) {
  if (!image) return null;
  try {
    const { protocol, hostname } = new URL(image);
    const google =
      hostname === "googleusercontent.com" ||
      hostname.endsWith(".googleusercontent.com");
    return protocol === "https:" && google ? image : null;
  } catch {
    return null;
  }
}

// Staff-created rows stay "not signed up" until the student claims them with Google (02.2).
export const signUpOf = (
  staffCreated: boolean,
  claimedAt: Date | null,
  createdAt: Date,
) =>
  staffCreated && !claimedAt
    ? { state: "notSignedUp" as const, at: null }
    : {
        state: "signedUp" as const,
        at: (claimedAt ?? createdAt).toISOString(),
      };

const rawRow = z
  .object({
    id: z.number().int(),
    name: z.string(),
    email: z.string().nullable(),
    image: z.string().nullable().transform(googleImage),
    staffCreated: z.boolean(),
    claimedAt: z.date().nullable(),
    createdAt: z.date(),
    stage: z.string().nullable(),
    stages: z.unknown().transform((raw) => parseStages(raw)),
    taskStages: z.array(z.string()).nullable(),
    customAction: z.string().nullable(),
    nextCheck: z.string().nullable(),
    turn: actorSchema.nullable(),
    ownerId: z.number().int().nullable(),
    ownerName: z.string().nullable(),
    onboardingDone: z.boolean(),
    consultationDone: z.boolean(),
    changePending: z.boolean(),
    deactivated: z.boolean(),
    routeId: z.string().nullable(),
    routeCode: z.string().nullable(),
    school: z.string().nullable(),
    planStatus: z.enum(["draft", "sent", "confirmed", "changeRequested"]).nullable(),
    startDate: z.string().nullable(),
    contactChannel: z.string().nullable(),
  })
  .transform(
    ({ staffCreated, claimedAt, createdAt, ownerId, ownerName, routeId, routeCode, stages, taskStages, ...row }) => ({
      ...row,
      // 35.5: the stages the app shows, in order; null without a checklist (the six).
      stageOrder: taskStages === null ? null : visibleOf(stages, taskStages).map((s) => s.key),
      signUp: signUpOf(staffCreated, claimedAt, createdAt),
      owner: ownerId === null ? null : { id: ownerId, name: ownerName ?? "" },
      route: routeId === null ? null : { id: routeId, code: routeCode ?? routeId },
    }),
  );

// The counts SQL's row ("group.key" aliases; stage: an object) into StudentCounts.
const rawCounts = z.record(z.string(), z.unknown()).transform(
  (row, ctx): StudentCounts => {
    const nested: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const [group, name] = key.split(".");
      if (name === undefined) nested[group] = value;
      else nested[group] = { ...(nested[group] as object | undefined), [name]: value };
    }
    const counts = studentCountsSchema.safeParse(nested);
    if (!counts.success) {
      ctx.addIssue({ code: "custom", message: "bad counts row" });
      return z.NEVER;
    }
    return counts.data;
  },
);

/**
 * 35.5: the six built-ins plus each staff stage on an active checklist, titled from the newest
 * checklist that has it (a key its own list doesn't validly hold is dropped), each after its host.
 */
async function listStages(reader: StudentsReader): Promise<StageInfo[]> {
  const staff = z
    .array(z.object({ key: z.string(), stages: z.unknown() }))
    .parse(await reader.staffStages())
    .flatMap(({ key, stages }) => {
      const order = parseStages(stages);
      const entry = order.find((s) => s.key === key && !isBuiltInStage(s.key));
      return entry ? [{ entry, host: hostOf(key, order.map((s) => s.key)) }] : [];
    })
    .toSorted((a, b) => a.entry.key.localeCompare(b.entry.key));
  return DEFAULT_STAGES.flatMap((builtIn) => [
    builtIn,
    ...staff.filter((s) => s.host === builtIn.key).map((s) => s.entry),
  ]);
}

/** The list's WHERE inputs from the query; `owner=me` becomes the session's staff id. */
function filterOf(query: StudentsListQuery, viewerId: number): Omit<ListRange, "offset" | "limit"> {
  const { q, turn, attention, changes, review, deactivated, plans, route, confirm, deadline } = query;
  return {
    q,
    turn,
    attention,
    changes,
    review,
    owner: query.owner === "me" ? viewerId : query.owner,
    ...(deactivated ? { deactivated: true } : {}),
    ...(plans ? { plans: true } : {}),
    ...(route ? { route } : {}),
    ...(confirm ? { confirm: true } : {}),
    ...(deadline ? { deadline: true } : {}),
  };
}

/** `viewerId`: the session's staff id, which `owner=me` filters on (never an id from the client). */
export async function listStudents(
  query: StudentsListQuery,
  viewerId: number,
  reader: StudentsReader = dbReader,
): Promise<StudentsList> {
  const { pageSize } = query;
  const filter = filterOf(query, viewerId);
  const read = (page: number) =>
    reader.list({ offset: (page - 1) * pageSize, limit: pageSize, ...filter });
  let page = query.page;
  const stages = await listStages(reader);
  const [first, counts] = await Promise.all([read(page), reader.counts(filter)]);
  let { rows, total } = first;
  // Past the last page (a stale URL, or rows gone): answer with the last page and its number.
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (page > lastPage) {
    page = lastPage;
    ({ rows, total } = await read(page));
  }
  return {
    stages,
    rows: z.array(rawRow).parse(rows),
    total,
    page,
    pageSize,
    counts: withStages(rawCounts.parse(counts), stages),
  };
}

/** Every listed stage in order, 0 when no student is in it (the GROUP BY has no row for it). */
const withStages = (counts: StudentCounts, stages: StageInfo[]): StudentCounts => ({
  ...counts,
  stage: Object.fromEntries(stages.map((s) => [s.key, counts.stage[s.key] ?? 0])),
});

/** 23.1 Board cap: the newest 500 matching active-journey students. */
export const BOARD_CAP = 500;

/** 23.1 Board: every active-journey student matching the filters (page ignored), capped, with counts. */
export async function boardStudents(
  query: StudentsListQuery,
  viewerId: number,
  reader: StudentsReader = dbReader,
): Promise<StudentsBoard> {
  const filter = filterOf(query, viewerId);
  // One row over the cap tells a full board from a truncated one.
  const stages = await listStages(reader);
  const [board, counts] = await Promise.all([
    reader.board(filter, BOARD_CAP + 1),
    reader.counts(filter),
  ]);
  return {
    stages,
    rows: z.array(rawRow).parse(board.rows.slice(0, BOARD_CAP)),
    total: board.total,
    truncated: board.rows.length > BOARD_CAP,
    withoutJourney: board.withoutJourney,
    counts: withStages(rawCounts.parse(counts), stages),
  };
}

const headers = { "Cache-Control": "no-store" };

type ReadDeps = { getStaff: GetStaff; reader?: StudentsReader };

/** Staff only (401 JSON), params from the one schema (400), then `read`. */
async function guardedRead(
  params: URLSearchParams,
  { getStaff }: ReadDeps,
  read: (query: StudentsListQuery, viewerId: number) => Promise<unknown>,
): Promise<Response> {
  const staff = await getStaff();
  if (!staff)
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const query = studentsListQuerySchema.safeParse(Object.fromEntries(params));
  if (!query.success)
    return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(await read(query.data, staff.userId), { headers });
}

/** GET /api/students?page=&pageSize=&q=&turn=&attention=&changes=&review=&owner=&deactivated=&plans=&route=&confirm=&deadline= → { rows, total, page, pageSize, counts } */
export const studentsListResponse = (params: URLSearchParams, deps: ReadDeps) =>
  guardedRead(params, deps, (query, viewerId) => listStudents(query, viewerId, deps.reader));

/** GET /api/students/board?<the list's params> → { rows, total, truncated, withoutJourney, counts } */
export const studentsBoardResponse = (params: URLSearchParams, deps: ReadDeps) =>
  guardedRead(params, deps, (query, viewerId) => boardStudents(query, viewerId, deps.reader));
