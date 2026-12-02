import "server-only";
import { z } from "zod";
import {
  contactEntrySchema,
  detailLastClosedSchema,
  detailLastCompletedSchema,
  detailOpenBookingSchema,
  savedUniversitySchema,
  setNextActionInputSchema,
  studentDetailSchema,
  studentJourneySchema,
  type SetNextActionResult,
  type StudentDetail,
} from "@/features/students/types/detail";
import { APP_SIGNUP } from "@/features/students/types/create";
import { journeyStages } from "@/features/students/types/list";
import { confirmationMethods, planStatuses } from "@/features/students/types/plan";
import { actorSchema } from "@/features/students/types/student";
import { db } from "./db";
import { googleImage, OPEN_CHANGE_REQUEST, signUpOf } from "./students";

// Student detail read and set next action (feature doc 02.3). Any staff member may do both.

type GetStaff = () => Promise<{ userId: number } | null>;

export type NextActionRow = z.output<typeof setNextActionInputSchema>;

export type DetailStore = {
  /** One raw row for a `role = 'student'` user, or null. */
  find(studentId: number): Promise<unknown>;
  /**
   * Conditional update of the student's active journey at `expectedRevision`, bumping `revision`.
   * False when nothing matched (stale, missing, or owner not staff).
   */
  setNextAction(row: NextActionRow): Promise<boolean>;
  /** The active journey's current revision when it belongs to the student, else null. */
  journeyRevision(journeyId: string, studentId: number): Promise<{ revision: number } | null>;
};

/**
 * The SQL store on a client. To prove the SQL by hand, run it on a `db.$transaction` client
 * against Neon and throw at the end so everything rolls back.
 */
export const sqlDetailStore = (client: Pick<typeof db, "$queryRaw">): DetailStore => ({
  async find(studentId) {
    const [row] = await client.$queryRaw<unknown[]>`
      SELECT u.id, u.name::text, u.email, u.image, u."createdById" IS NOT NULL AS "staffCreated",
        u."claimedAt", u."createdAt",
        j.id AS "journeyId", j.current_stage::text AS stage, j.custom_action AS "customAction",
        to_char(j.next_check, 'YYYY-MM-DD') AS "nextCheck", j.next_actor::text AS turn,
        j.contact_channel AS "contactChannel", j.revision, o.id AS "ownerId", o.name::text AS "ownerName",
        j.phone AS "intakePhone", j.contact_person AS "contactPerson", j.came_in_by AS "cameInBy",
        j.heard_from AS "heardFrom",
        s.created_at AS "submittedAt", s.goal, s.timing, s.edu_code::text AS education,
        COALESCE((SELECT array_agg(f.field::text ORDER BY fs.id) FROM field_submissions fs
          JOIN fields f ON f.id = fs.field_id WHERE fs.submission_id = s.id), '{}') AS fields,
        s.korean_level AS korean, s.english_level AS english, s.passport::text AS passport,
        s.birth_year::int AS "birthYear", s.phone, s.contact_by AS "contactBy",
        COALESCE((SELECT json_agg(json_build_object('universityId', us.university_id::text,
            'universityName', un.university_name, 'routeId', us.route_id)
            ORDER BY us.id)
          FROM university_submissions us JOIN universities un ON un.id = us.university_id
          WHERE us.submission_id = s.id), '[]') AS saved,
        s.id IS NOT NULL AS "onboardingDone",
        EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed')
          AS "consultationDone",
        -- 02.5 layout. openBookingDate (04.1) is this booking's date.
        (SELECT json_build_object('id', b.id, 'startsAt', b.starts_at,
            'date', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD'),
            'time', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'HH24:MI'),
            'mode', b.mode, 'status', b.status)
          FROM booking b WHERE b.journey_id = j.id AND b.status IN ('scheduled', 'delayed')
          ORDER BY b.starts_at LIMIT 1) AS "openBooking",
        (SELECT json_build_object('completedAt', COALESCE(b.completed_at, b.starts_at),
            'completedByName', cb.name)
          FROM booking b LEFT JOIN users cb ON cb.id = b.completed_by
          WHERE b.journey_id = j.id AND b.status = 'completed'
          ORDER BY COALESCE(b.completed_at, b.starts_at) DESC, b.id LIMIT 1) AS "lastCompleted",
        (SELECT json_build_object('status', b.status,
            'date', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD'))
          FROM booking b WHERE b.journey_id = j.id AND b.status IN ('no_show', 'cancelled')
          ORDER BY b.starts_at DESC, b.id LIMIT 1) AS "lastClosed",
        -- One plan row per journey; a draft was never sent.
        (SELECT json_build_object('version', sp.version, 'status', sp.status,
            'university', sp.university, 'program', sp.program, 'schedule', sp.schedule,
            'topik', sp.topik, 'confirmedAt', sp.confirmed_at,
            'confirmationMethod', sp.confirmation_method)
          FROM student_plans sp WHERE sp.journey_id = j.id AND sp.status <> 'draft') AS plan,
        -- The Change requests tile's rule (students.ts), as a boolean.
        (TRUE ${OPEN_CHANGE_REQUEST}) AS "changePending",
        (SELECT c.name::text FROM users c WHERE c.id = u."createdById") AS "addedByName",
        -- 02.6 contact history, keyed by the student so it outlives a journey.
        COALESCE((SELECT json_agg(json_build_object('id', sc.id, 'channel', sc.channel,
            'note', sc.note, 'recordedAt', sc.recorded_at, 'recordedByName', rb.name::text)
            ORDER BY sc.recorded_at DESC, sc.id DESC)
          FROM student_contacts sc JOIN users rb ON rb.id = sc.recorded_by
          WHERE sc.student_id = u.id), '[]') AS contacts,
        -- A self-signed-up student came in by the app, whatever staff record later.
        CASE WHEN u."createdById" IS NULL THEN ${APP_SIGNUP}
          ELSE (SELECT sc.channel FROM student_contacts sc WHERE sc.student_id = u.id
            ORDER BY sc.recorded_at, sc.id LIMIT 1) END AS "firstChannel"
      FROM users u
        LEFT JOIN LATERAL (SELECT * FROM student_journeys WHERE student_id = u.id AND status = 'active'
          ORDER BY created_at DESC LIMIT 1) j ON true
        LEFT JOIN users o ON o.id = j.owner_id
        LEFT JOIN LATERAL (SELECT * FROM onboarding_submissions WHERE user_id = u.id
          ORDER BY created_at DESC, id DESC LIMIT 1) s ON true
      WHERE u.id = ${studentId} AND u.role = 'student'`;
    return row ?? null;
  },
  async setNextAction(r) {
    // One statement: the revision check, the staff-owner check and the write happen together.
    const rows = await client.$queryRaw<unknown[]>`
      UPDATE student_journeys SET custom_action = ${r.customAction}, next_check = ${r.nextCheck}::date,
        next_actor = ${r.turn}::next_actor, owner_id = ${r.ownerId}::int, revision = revision + 1
      WHERE id = ${r.journeyId} AND student_id = ${r.studentId} AND status = 'active'
        AND revision = ${r.expectedRevision}
        AND (${r.ownerId}::int IS NULL OR EXISTS (
          SELECT 1 FROM users WHERE id = ${r.ownerId}::int AND role IN ('admin', 'super_admin')))
      RETURNING id`;
    return rows.length > 0;
  },
  async journeyRevision(journeyId, studentId) {
    const [row] = await client.$queryRaw<{ revision: number }[]>`
      SELECT revision FROM student_journeys
      WHERE id = ${journeyId} AND student_id = ${studentId} AND status = 'active'`;
    return row ?? null;
  },
});
const dbStore = sqlDetailStore(db);

// The app stores skipped answers as ""; the page shows "—" for null.
const blankToNull = z.string().nullable().transform((value) => value || null);

const rawJourney = z
  .object({
    journeyId: z.string(),
    stage: z.enum(journeyStages),
    customAction: z.string().nullable(),
    nextCheck: z.string().nullable(),
    turn: actorSchema,
    contactChannel: z.string().nullable(),
    revision: z.number().int(),
    ownerId: z.number().int().nullable(),
    ownerName: z.string().nullable(),
    intakePhone: z.string().nullable(),
  })
  .extend(studentJourneySchema.pick({ contactPerson: true, cameInBy: true, heardFrom: true }).shape)
  .transform(({ journeyId, ownerId, ownerName, intakePhone, ...journey }) => ({
    id: journeyId,
    ...journey,
    phone: intakePhone,
    owner: ownerId === null ? null : { id: ownerId, name: ownerName ?? "" },
  }));

const rawOnboarding = z.object({
  submittedAt: z.date().transform((at) => at.toISOString()),
  goal: z.string(),
  timing: z.string(),
  education: z.string(),
  fields: z.array(z.string()),
  korean: z.string(),
  english: blankToNull,
  passport: z.string(),
  birthYear: z.number().int().nullable(),
  phone: blankToNull,
  contactBy: blankToNull,
});

const instant = z.coerce.date().transform((at) => at.toISOString());

const rawLayout = z.object({
  openBooking: detailOpenBookingSchema.extend({ startsAt: instant }).nullable(),
  lastCompleted: detailLastCompletedSchema.extend({ completedAt: instant }).nullable(),
  lastClosed: detailLastClosedSchema.nullable(),
  plan: z
    .object({
      version: z.number().int(),
      status: z.enum(planStatuses),
      university: z.string(),
      program: z.string(),
      schedule: z.string(),
      topik: z.string(),
      confirmedAt: instant.nullable(),
      confirmationMethod: z.enum(confirmationMethods).nullable(),
    })
    .nullable()
    .transform((plan) => {
      if (plan === null || plan.status === "draft") return null;
      const { schedule, status, ...rest } = plan;
      return { ...rest, status, start: schedule };
    }),
  changePending: z.boolean(),
  addedByName: z.string().nullable(),
  contacts: z.array(contactEntrySchema.extend({ recordedAt: instant })),
  firstChannel: studentDetailSchema.shape.firstChannel,
});

const rawDetail = z
  .looseObject({
    id: z.number().int(),
    name: z.string(),
    email: z.string().nullable(),
    image: z.string().nullable().transform(googleImage),
    staffCreated: z.boolean(),
    claimedAt: z.date().nullable(),
    createdAt: z.date(),
    journeyId: z.string().nullable(),
    submittedAt: z.date().nullable(),
    saved: z.array(savedUniversitySchema),
    onboardingDone: z.boolean(),
    consultationDone: z.boolean(),
  })
  .transform((row): StudentDetail => ({
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    signUp: signUpOf(row.staffCreated, row.claimedAt, row.createdAt),
    onboardingDone: row.onboardingDone,
    consultationDone: row.consultationDone,
    journey: row.journeyId === null ? null : rawJourney.parse(row),
    onboarding: row.submittedAt === null ? null : rawOnboarding.parse(row),
    savedUniversities: row.saved,
    ...layoutOf(rawLayout.parse(row), row.staffCreated, row.createdAt),
  }));

function layoutOf(
  { addedByName, ...layout }: z.output<typeof rawLayout>,
  staffCreated: boolean,
  createdAt: Date,
) {
  // addedByName is null only for app sign-ups: the creator FK nulls createdById on delete, and
  // users.name is NOT NULL.
  const addedBy =
    staffCreated && addedByName !== null ? { name: addedByName, at: createdAt.toISOString() } : null;
  return { ...layout, openBookingDate: layout.openBooking?.date ?? null, addedBy };
}

const headers = { "Cache-Control": "no-store" };
const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers });
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

/** GET /api/students/[id] → StudentDetail; 401 without staff, 404 for a bad id or non-student. */
export async function studentDetailResponse(
  id: string,
  { getStaff, store = dbStore }: { getStaff: GetStaff; store?: DetailStore },
): Promise<Response> {
  if (!(await getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return notFound();
  const row = await store.find(studentId.data);
  if (row === null) return notFound();
  return Response.json(rawDetail.parse(row), { headers });
}

export function createDetailActions({
  getStaff,
  store = dbStore,
  log = (line) => console.info(line),
}: {
  getStaff: GetStaff;
  store?: DetailStore;
  log?: (line: string) => void;
}) {
  async function setNextAction(input: unknown): Promise<SetNextActionResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = setNextActionInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, journeyId, expectedRevision, turn, ownerId } = parsed.data;
    if (await store.setNextAction(parsed.data)) {
      log(
        `student.next_action_set student=${studentId} journey=${journeyId} by=${staff.userId}` +
          ` turn=${turn} owner=${ownerId ?? "none"}`,
      );
      return { ok: true };
    }
    // Nothing matched: say why. Same revision means the only failing condition was the owner.
    const current = await store.journeyRevision(journeyId, studentId);
    if (!current) return { ok: false, code: "NOT_FOUND" };
    if (current.revision !== expectedRevision) return { ok: false, code: "STALE" };
    return { ok: false, code: "INVALID" };
  }

  return { setNextAction };
}
