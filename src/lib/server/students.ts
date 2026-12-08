import "server-only";
import { z } from "zod";
import { actorSchema } from "@/features/students/types/student";
import { LEGALIZED_STAGE_PREFIX } from "@/shared/evidence/stage-status";
import {
  journeyStages,
  studentsListQuerySchema,
  type StudentsList,
  type StudentsListQuery,
} from "@/features/students/types/list";
import { db } from "./db";
import { reviewStepKeys } from "./evidence-review";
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
};
/** The list's WHERE inputs; the 20.1 dashboard reads its rows through the same FROM. */
export type StudentFilter = Partial<Omit<ListRange, "offset" | "limit">>;

/** Raw rows, newest first; journey and owner columns are null without an active journey. */
export type StudentReader = {
  list(range: ListRange): Promise<{ rows: unknown[]; total: number }>;
};

/**
 * Students (never staff) matching the search and turn, joined to their active journey. Never
 * deactivated ones (16.1), except under the 16.2 Deactivated filter, which shows only them.
 */
export const studentsFrom = ({
  q,
  turn,
  attention,
  changes,
  review,
  owner,
  deactivated,
  plans,
}: StudentFilter) => Prisma.sql`
  FROM users u
    LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
    LEFT JOIN users o ON o.id = j.owner_id
  WHERE u.role = 'student'
    AND ${deactivated ? Prisma.sql`u."deactivatedAt" IS NOT NULL` : ACTIVE_STUDENT}
    ${q ? Prisma.sql`AND (u.name ILIKE ${like(q)} OR u.email ILIKE ${like(q)})` : Prisma.empty}
    ${turn ? Prisma.sql`AND j.next_actor = ${turn}::next_actor` : Prisma.empty}
    ${attention ? NEEDS_ACTION : Prisma.empty}
    ${changes ? OPEN_CHANGE_REQUEST : Prisma.empty}
    ${review ? WAITING_REVIEW : Prisma.empty}
    ${plans ? Prisma.sql`AND (${PLAN_TO_WRITE} OR ${PENDING_CHANGE})` : Prisma.empty}
    ${ownerFilter(owner)}`;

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
// 20.1: the dashboard counts and dates a student's review row from these same attempts.
export const WAITING_ATTEMPTS = Prisma.sql`FROM student_checklist_tasks ct
    JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key IN (${Prisma.join([...reviewStepKeys])})
    JOIN submission a ON a.task_step_id = s.id AND a.status = 'submitted'
  WHERE ct.checklist_id = j.active_checklist_id
    AND (s.step_key LIKE ${`${LEGALIZED_STAGE_PREFIX}%`}
      OR a.attempt = (SELECT max(b.attempt) FROM submission b WHERE b.task_step_id = s.id))`;
export const WAITING_REVIEW = Prisma.sql`AND EXISTS (SELECT 1 ${WAITING_ATTEMPTS})`;

// Search text is matched literally: escape LIKE's wildcards and its escape character.
export const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** The SQL reader on a client (db tests pass a rolled-back transaction). */
export const sqlStudentReader = (client: Pick<typeof db, "$queryRaw">): StudentReader => ({
  async list(range) {
    const [rows, [{ total }]] = await Promise.all([
      client.$queryRaw<unknown[]>`
        SELECT u.id, u.name::text, u.email, u.image, u."createdById" IS NOT NULL AS "staffCreated",
          u."claimedAt", u."createdAt", j.current_stage::text AS stage, j.custom_action AS "customAction",
          to_char(j.next_check, 'YYYY-MM-DD') AS "nextCheck", j.next_actor::text AS turn,
          o.id AS "ownerId", o.name::text AS "ownerName",
          EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.user_id = u.id) AS "onboardingDone",
          EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation')
            AS "consultationDone",
          EXISTS (SELECT 1 FROM route_change_requests rc WHERE rc.journey_id = j.id AND rc.status = 'pending')
            AS "changePending",
          u."deactivatedAt" IS NOT NULL AS deactivated
        ${studentsFrom(range)}
        ORDER BY u."createdAt" DESC, u.id DESC
        LIMIT ${range.limit} OFFSET ${range.offset}`,
      client.$queryRaw<
        { total: number }[]
      >`SELECT count(*)::int AS total ${studentsFrom(range)}`,
    ]);
    return { rows, total };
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
    stage: z.enum(journeyStages).nullable(),
    customAction: z.string().nullable(),
    nextCheck: z.string().nullable(),
    turn: actorSchema.nullable(),
    ownerId: z.number().int().nullable(),
    ownerName: z.string().nullable(),
    onboardingDone: z.boolean(),
    consultationDone: z.boolean(),
    changePending: z.boolean(),
    deactivated: z.boolean(),
  })
  .transform(
    ({ staffCreated, claimedAt, createdAt, ownerId, ownerName, ...row }) => ({
      ...row,
      signUp: signUpOf(staffCreated, claimedAt, createdAt),
      owner: ownerId === null ? null : { id: ownerId, name: ownerName ?? "" },
    }),
  );

/** `viewerId`: the session's staff id, which `owner=me` filters on (never an id from the client). */
export async function listStudents(
  query: StudentsListQuery,
  viewerId: number,
  reader: StudentReader = dbReader,
): Promise<StudentsList> {
  const { pageSize, q, turn, attention, changes, review, deactivated, plans } = query;
  const owner = query.owner === "me" ? viewerId : query.owner;
  const read = (page: number) =>
    reader.list({
      offset: (page - 1) * pageSize,
      limit: pageSize,
      q,
      turn,
      attention,
      changes,
      review,
      owner,
      ...(deactivated ? { deactivated: true } : {}),
      ...(plans ? { plans: true } : {}),
    });
  let page = query.page;
  let { rows, total } = await read(page);
  // Past the last page (a stale URL, or rows gone): answer with the last page and its number.
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (page > lastPage) {
    page = lastPage;
    ({ rows, total } = await read(page));
  }
  return { rows: z.array(rawRow).parse(rows), total, page, pageSize };
}

const headers = { "Cache-Control": "no-store" };

/** GET /api/students?page=&pageSize=&q=&turn=&attention=&changes=&review=&owner=&deactivated=&plans= → { rows, total, page, pageSize } */
export async function studentsListResponse(
  params: URLSearchParams,
  deps: { getStaff: GetStaff; reader?: StudentReader },
): Promise<Response> {
  const staff = await deps.getStaff();
  if (!staff)
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const query = studentsListQuerySchema.safeParse(Object.fromEntries(params));
  if (!query.success)
    return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(await listStudents(query.data, staff.userId, deps.reader), {
    headers,
  });
}
