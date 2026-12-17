import "server-only";
import { z } from "zod";
import {
  activityEntrySchema,
  contactEntrySchema,
  outcomeEntrySchema,
  detailLastClosedSchema,
  detailLastCompletedSchema,
  detailOpenBookingSchema,
  savedUniversityOptionSchema,
  savedUniversitySchema,
  setNextActionInputSchema,
  studentDetailSchema,
  studentJourneySchema,
  type OnboardingLatest,
  type SetNextActionResult,
  type StudentDetail,
} from "@/features/students/types/detail";
import { APP_SIGNUP } from "@/features/students/types/create";
import { JOURNEY_STAGES, parseStages } from "@/shared/checklist/status";
import { confirmationMethods, planStatuses } from "@/features/students/types/plan";
import { actorSchema } from "@/features/students/types/student";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { googleImage, OPEN_CHANGE_REQUEST, signUpOf, TASK_STAGES, visibleOf } from "./students";
import type { ChangeOwnerRow } from "@/features/students/lib/change-owner";
import { withOwnerHistory } from "./owner-history";
import { guardedWrite, isStudentDeactivated, STUDENT_DEACTIVATED } from "./student-active";
import { latestRecord } from "./step-records";

// Student detail read and set next action (feature doc 02.3). Any staff member may do both.

type GetStaff = () => Promise<{ userId: number } | null>;

export type NextActionRow = z.output<typeof setNextActionInputSchema>;

export type DetailStore = {
  /** One raw row for a `role = 'student'` user, or null. */
  find(studentId: number): Promise<unknown>;
  /**
   * Conditional update of the student's active journey at `expectedRevision`, bumping `revision`.
   * False when nothing matched (stale, missing, or owner deactivated or not staff).
   */
  setNextAction(row: NextActionRow, staffId: number): Promise<boolean>;
  /** 15.3: see `changeOwnerWith`'s `changeOwner` dep. */
  changeOwner(row: ChangeOwnerRow, staffId: number): Promise<{ from: number | null; to: number | null } | null>;
  /** The active journey's revision and owner when it belongs to the student, else null. */
  journeyOwner(journeyId: string, studentId: number): Promise<{ revision: number; ownerId: number | null } | null>;
};

const NO_OUTCOME = Prisma.sql`NULL::text AS result, NULL::text AS outcome, NULL::text AS "routeId",
  NULL::timestamptz AS "previousStartsAt", NULL::timestamptz AS "newStartsAt"`;
const NO_PLAN = Prisma.sql`NULL::int AS version, NULL::text AS method`;
// 15.3 owner columns, then `key` (the source row id), which makes the Activity order total. An owner
// row's changed_at is clock_timestamp(), so it already sorts above the entry that caused it.
// 28.1: then the task key (skip rows only).
const NO_OWNER = (key: Prisma.Sql) => Prisma.sql`NULL::text, NULL::text, NULL::text, ${key}, NULL::text`;
// One row per event: added or signed up (users), bookings (booked: created_at, NULL on old rows and
// walk-ins; completed; no-show/cancelled at their start, a no-show only without its no_show outcome
// row), outcome rows, plan sent and confirmed (one plan row per journey: its current version), plan
// withdrawals (09.0b, staff-only),
// owner changes (15.3; names of deactivated staff still show), and Skip for now / Undo skip (28.1).
const ACTIVITY = Prisma.sql`
  SELECT CASE WHEN u."createdById" IS NULL THEN 'signed_up' ELSE 'added' END AS kind, u."createdAt" AS at,
    (SELECT c.name::text FROM users c WHERE c.id = u."createdById") AS "byName",
    NULL::timestamptz AS "startsAt", ${NO_OUTCOME}, ${NO_PLAN},
    NULL::text AS "fromName", NULL::text AS "toName", NULL::text AS reason, u.id::text AS key, NULL::text AS "taskKey"
  UNION ALL
  SELECT 'booked', b.created_at, NULL, b.starts_at, ${NO_OUTCOME}, ${NO_PLAN}, ${NO_OWNER(Prisma.sql`b.id::text`)}
    FROM booking b WHERE b.journey_id = j.id AND b.created_at IS NOT NULL AND b.purpose = 'consultation'
  UNION ALL
  SELECT 'completed', COALESCE(b.completed_at, b.starts_at), cb.name::text, b.starts_at, ${NO_OUTCOME}, ${NO_PLAN},
      ${NO_OWNER(Prisma.sql`b.id::text`)}
    FROM booking b LEFT JOIN users cb ON cb.id = b.completed_by
    WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation'
  UNION ALL
  SELECT b.status::text, b.starts_at, NULL, b.starts_at, ${NO_OUTCOME}, ${NO_PLAN}, ${NO_OWNER(Prisma.sql`b.id::text`)}
    FROM booking b WHERE b.journey_id = j.id AND b.purpose = 'consultation' AND (b.status = 'cancelled' OR (b.status = 'no_show'
      AND NOT EXISTS (SELECT 1 FROM consultation_outcomes o WHERE o.booking_id = b.id AND o.result = 'no_show')))
  UNION ALL
  SELECT 'outcome', o.recorded_at, rb.name::text, NULL, o.result::text, o.outcome::text, o.route_id,
      o.previous_starts_at, o.new_starts_at, ${NO_PLAN}, ${NO_OWNER(Prisma.sql`o.id::text`)}
    FROM consultation_outcomes o JOIN users rb ON rb.id = o.recorded_by WHERE o.journey_id = j.id
  UNION ALL
  SELECT 'plan_sent', sp.sent_at, sb.name::text, NULL, ${NO_OUTCOME}, sp.version, NULL, ${NO_OWNER(Prisma.sql`sp.journey_id`)}
    FROM student_plans sp LEFT JOIN users sb ON sb.id = sp.sent_by
    WHERE sp.journey_id = j.id AND sp.status <> 'draft' AND sp.sent_at IS NOT NULL
  UNION ALL
  SELECT 'plan_confirmed', sp.confirmed_at, cf.name::text, NULL, ${NO_OUTCOME}, sp.version,
      sp.confirmation_method::text, ${NO_OWNER(Prisma.sql`sp.journey_id`)}
    FROM student_plans sp LEFT JOIN users cf ON cf.id = sp.confirmed_by
    WHERE sp.journey_id = j.id AND sp.confirmed_at IS NOT NULL
  UNION ALL
  SELECT 'plan_withdrawn', pw.withdrawn_at, wb.name::text, NULL, ${NO_OUTCOME}, pw.withdrawn_version, NULL,
      ${NO_OWNER(Prisma.sql`pw.id::text`)}
    FROM plan_withdrawals pw LEFT JOIN users wb ON wb.id = pw.withdrawn_by WHERE pw.journey_id = j.id
  UNION ALL
  SELECT 'owner_changed', oc.changed_at, cb.name::text, NULL, ${NO_OUTCOME}, ${NO_PLAN},
      fu.name::text, tu.name::text, oc.reason::text, oc.id::text, NULL::text
    FROM student_owner_changes oc LEFT JOIN users cb ON cb.id = oc.changed_by
      LEFT JOIN users fu ON fu.id = oc.from_owner_id LEFT JOIN users tu ON tu.id = oc.to_owner_id
    WHERE oc.journey_id = j.id
  UNION ALL
  SELECT CASE WHEN e.action = 'skip' THEN 'task_skipped' ELSE 'task_skip_undone' END, e.acted_at, eb.name::text,
      NULL, ${NO_OUTCOME}, ${NO_PLAN}, NULL::text, NULL::text, NULL::text, e.id::text, e.task_key
    FROM task_skip_events e JOIN users eb ON eb.id = e.acted_by WHERE e.journey_id = j.id`;

/** meetta-v3 checkSavedUniversities: a non-retired program of the university in an active route. */
const SAVED_PAIR_RULE = Prisma.sql`FROM university_programs p JOIN routes r ON r.id = p.route_id AND r.active WHERE p.retired_at IS NULL`;

/**
 * The SQL store on a client. To prove the SQL by hand, run it on a `db.$transaction` client
 * against Neon and throw at the end so everything rolls back.
 */
export const sqlDetailStore = (client: Pick<typeof db, "$queryRaw">): DetailStore => ({
  async find(studentId) {
    const [row] = await client.$queryRaw<unknown[]>`
      SELECT u.id, u.name::text, u.email, u.image, u."createdById" IS NOT NULL AS "staffCreated",
        u."claimedAt", u."createdAt",
        -- 16.2 banner: the marker, and the staff member's name (null for the student's own delete).
        u."deactivatedAt", u."deactivatedById",
        (SELECT d.name::text FROM users d WHERE d.id = u."deactivatedById" AND d.id <> u.id) AS "deactivatedByName",
        j.id AS "journeyId", COALESCE(j.current_stage_key, j.current_stage::text) AS stage, j.current_stage::text AS "stageHost",
        (SELECT c.stages FROM student_checklists c WHERE c.id = j.active_checklist_id AND c.journey_id = j.id) AS stages,
        ${TASK_STAGES},
        j.custom_action AS "customAction",
        to_char(j.next_check, 'YYYY-MM-DD') AS "nextCheck", j.next_actor::text AS turn,
        j.contact_channel AS "contactChannel", j.revision, o.id AS "ownerId", o.name::text AS "ownerName",
        j.phone AS "intakePhone", j.contact_person AS "contactPerson", j.came_in_by AS "cameInBy",
        j.heard_from AS "heardFrom",
        s.created_at AS "submittedAt", s.goal, s.timing, s.edu_code::text AS education,
        COALESCE((SELECT array_agg(f.field::text ORDER BY fs.id) FROM field_submissions fs
          JOIN fields f ON f.id = fs.field_id WHERE fs.submission_id = s.id), '{}') AS fields,
        s.korean_level AS korean, s.english_level AS english, s.passport::text AS passport,
        s.birth_year::int AS "birthYear", s.contact_by AS "contactBy",
        -- 36.6 (edge-cases 5): the panel's phone is her latest non-empty one (the app's loadPhone); the dialog
        -- prefill keeps her latest snapshot's own value.
        (SELECT ps.phone::text FROM onboarding_submissions ps WHERE ps.user_id = u.id AND ps.phone <> ''
          ORDER BY ps.created_at DESC, ps.id DESC LIMIT 1) AS phone,
        s.phone::text AS "snapshotPhone",
        COALESCE((SELECT json_agg(json_build_object('universityId', us.university_id::text,
            'universityName', un.university_name, 'routeId', us.route_id,
            -- 36.6: the pair still passes checkSavedUniversities (meetta-v3) today.
            'valid', EXISTS (SELECT 1 ${SAVED_PAIR_RULE} AND p.university_id = us.university_id AND p.route_id = us.route_id))
            ORDER BY us.id)
          FROM university_submissions us JOIN universities un ON un.id = us.university_id
          WHERE us.submission_id = s.id), '[]') AS saved,
        s.id IS NOT NULL AS "onboardingDone",
        -- 36.6: the staff dialog's prefill and label (the author only as a boolean), her app city, the picker.
        s.id::text AS "submissionId", s.written_by IS NOT NULL AS "writtenByStaff", s.country_code::text AS "countryCode",
        s.high_school_graduation_year::int AS "graduationYear", s.grade::text AS grade,
        CASE WHEN jsonb_typeof(u.profile -> 'city') = 'string' THEN u.profile ->> 'city' END AS city,
        COALESCE((SELECT json_agg(json_build_object('universityId', opt.id, 'universityName', opt.name, 'routeIds', opt.routes)
            ORDER BY opt.name, opt.id)
          FROM (SELECT p.university_id::text AS id, un.university_name::text AS name,
              array_agg(DISTINCT p.route_id ORDER BY p.route_id) AS routes
            FROM university_programs p JOIN routes r ON r.id = p.route_id AND r.active
              JOIN universities un ON un.id = p.university_id WHERE p.retired_at IS NULL
            GROUP BY p.university_id, un.university_name) opt), '[]') AS "savedOptions",
        EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation')
          AS "consultationDone",
        -- 02.5 layout.
        (SELECT json_build_object('id', b.id, 'startsAt', b.starts_at,
            'date', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD'),
            'time', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'HH24:MI'),
            'mode', b.mode, 'status', b.status)
          FROM booking b WHERE b.journey_id = j.id AND b.status IN ('scheduled', 'delayed') AND b.purpose = 'consultation'
          ORDER BY b.starts_at LIMIT 1) AS "openBooking",
        -- 36.5: the open interview practice and the school-interview step of the active checklist.
        (SELECT json_build_object('id', b.id, 'startsAt', b.starts_at,
            'date', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD'),
            'time', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'HH24:MI'),
            'mode', b.mode, 'status', b.status)
          FROM booking b WHERE b.journey_id = j.id AND b.status IN ('scheduled', 'delayed') AND b.purpose = 'interview_practice'
          ORDER BY b.starts_at LIMIT 1) AS "openPractice",
        -- \`done\` is filled below by the action's own rule (practice_done anywhere in the same-application run).
        -- One school-interview step per checklist (protected key); ORDER BY s.id is the shared tie-break
        -- (staff-bookings interviewStep, notifications practiceAwareTarget).
        (SELECT json_build_object('stepStatus', s.status, 'done', false)
          FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key = 'school-interview'
          WHERE ct.checklist_id = j.active_checklist_id ORDER BY s.id LIMIT 1) AS practice,
        (SELECT json_build_object('bookingId', b.id, 'startsAt', b.starts_at,
            'date', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD'),
            'time', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'HH24:MI'), 'mode', b.mode,
            'completedAt', COALESCE(b.completed_at, b.starts_at), 'completedByName', cb.name)
          FROM booking b LEFT JOIN users cb ON cb.id = b.completed_by
          WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation'
          ORDER BY COALESCE(b.completed_at, b.starts_at) DESC, b.id LIMIT 1) AS "lastCompleted",
        (SELECT json_build_object('status', b.status,
            'date', to_char(b.starts_at AT TIME ZONE 'Asia/Yangon', 'YYYY-MM-DD'))
          FROM booking b WHERE b.journey_id = j.id AND b.status IN ('no_show', 'cancelled') AND b.purpose = 'consultation'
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
        -- 02.7 outcome rows on the journey, newest first (latest = max recorded_at, then id).
        COALESCE((SELECT json_agg(json_build_object('id', o.id, 'bookingId', o.booking_id,
            'result', o.result, 'outcome', o.outcome, 'routeId', o.route_id, 'notes', o.notes,
            'previousStartsAt', o.previous_starts_at, 'newStartsAt', o.new_starts_at,
            'recordedAt', o.recorded_at, 'recordedByName', rb.name::text)
            ORDER BY o.recorded_at DESC, o.id DESC)
          FROM consultation_outcomes o JOIN users rb ON rb.id = o.recorded_by
          WHERE o.journey_id = j.id), '[]') AS outcomes,
        -- 02.7 Activity card from existing rows, newest first.
        COALESCE((SELECT json_agg(a ORDER BY a.at DESC, a.kind, a.key DESC) FROM (${ACTIVITY}) a), '[]') AS activity,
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
    if (!row) return null;
    // 36.5: practice.done by the book-practice rule (latestRecord: the whole same-application run), so the
    // Book practice pill and the action agree.
    const facts = z.object({ journeyId: z.string(), practice: z.object({ stepStatus: z.string() }) }).safeParse(row);
    if (!facts.success) return row;
    const run = (query: Prisma.Sql) => client.$queryRaw<unknown[]>(query);
    const done = (await latestRecord(run, facts.data.journeyId, "school-interview", "practice_done")) !== null;
    return { ...Object(row), practice: { ...facts.data.practice, done } };
  },
  async setNextAction(r, staffId) {
    // One statement: the revision check, the staff-owner check, the write and its owner history row
    // (15.3, only when the owner changed) happen together. FOR SHARE makes a racing deactivation wait
    // (it then clears this owner) or win first (refused here).
    // 16.1: behind the student's journey lock and the deactivated check (throws StudentDeactivatedError).
    const rows = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<unknown[]>(
      withOwnerHistory(
      Prisma.sql`
        UPDATE student_journeys SET custom_action = ${r.customAction}, next_check = ${r.nextCheck}::date,
          next_actor = ${r.turn}::next_actor, owner_id = ${r.ownerId}::int, revision = revision + 1
        WHERE id = ${r.journeyId} AND student_id = ${r.studentId} AND status = 'active'
          AND revision = ${r.expectedRevision} AND ${activeStaffOrNull(r.ownerId)}`,
      "next_action",
      staffId,
      Prisma.sql`SELECT id FROM c`,
      ),
    ));
    return rows.length > 0;
  },
  async changeOwner(r, staffId) {
    // 15.3, one statement: only owner_id and revision change; nothing matches when the journey is
    // missing, stale, already has this owner, or the new owner isn't active staff (FOR SHARE, as above).
    const [row] = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<{ f: number | null; t: number | null }[]>(
      withOwnerHistory(
      Prisma.sql`
        UPDATE student_journeys SET owner_id = ${r.ownerId}::int, revision = revision + 1
        WHERE id = ${r.journeyId} AND student_id = ${r.studentId} AND status = 'active'
          AND revision = ${r.expectedRevision} AND owner_id IS DISTINCT FROM ${r.ownerId}::int
          AND ${activeStaffOrNull(r.ownerId)}`,
      "change_owner",
      staffId,
      Prisma.sql`SELECT f, t FROM c`,
      ),
    ));
    return row ? { from: row.f, to: row.t } : null;
  },
  async journeyOwner(journeyId, studentId) {
    const [row] = await client.$queryRaw<{ revision: number; ownerId: number | null }[]>`
      SELECT revision, owner_id AS "ownerId" FROM student_journeys
      WHERE id = ${journeyId} AND student_id = ${studentId} AND status = 'active'`;
    return row ?? null;
  },
});
export const dbDetailStore = sqlDetailStore(db);

/** No owner, or an active staff member locked FOR SHARE (a racing deactivation waits, or wins first). */
const activeStaffOrNull = (ownerId: number | null) => Prisma.sql`(${ownerId}::int IS NULL OR EXISTS (
  SELECT 1 FROM users WHERE id = ${ownerId}::int AND role IN ('admin', 'super_admin')
    AND "deactivatedAt" IS NULL FOR SHARE))`;

// The app stores skipped answers as ""; the page shows "—" for null.
const blankToNull = z.string().nullable().transform((value) => value || null);

const rawJourney = z
  .object({
    journeyId: z.string(),
    stage: z.string(),
    stageHost: z.enum(JOURNEY_STAGES),
    stages: z.unknown().transform((raw) => parseStages(raw)),
    taskStages: z.array(z.string()).nullable(),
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
  .transform(({ journeyId, ownerId, ownerName, intakePhone, stageHost, taskStages, ...journey }) => ({
    id: journeyId,
    ...journey,
    // 35.5: a staff key outside the (possibly fallback) order shows the stored host, no throw.
    stage: journey.stages.some((s) => s.key === journey.stage) ? journey.stage : stageHost,
    // Only the stages the app shows (an empty stage hidden), so the stepper and "Step n of m" match.
    stages: visibleOf(journey.stages, taskStages),
    phone: intakePhone,
    owner: ownerId === null ? null : { id: ownerId, name: ownerName ?? "" },
  }));

const savedRowSchema = savedUniversitySchema.extend({ valid: z.boolean() });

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

/** 36.6: the latest snapshot as stored (raw codes, "" for blanks) for the staff onboarding dialog. */
const rawLatest = z
  .object({
    submissionId: z.string(),
    writtenByStaff: z.boolean(),
    countryCode: z.string().nullable(),
    graduationYear: z.number().int().nullable(),
    education: z.string(),
    goal: z.string(),
    fields: z.array(z.string()),
    birthYear: z.number().int().nullable(),
    grade: z.string().nullable(),
    korean: z.string(),
    english: z.string().nullable(),
    timing: z.string(),
    snapshotPhone: z.string(),
    contactBy: z.string(),
    passport: z.string(),
    saved: z.array(savedRowSchema),
  })
  .transform((r): OnboardingLatest => ({
    id: r.submissionId,
    writtenByStaff: r.writtenByStaff,
    countryCode: r.countryCode,
    highSchoolGraduationYear: r.graduationYear,
    answers: {
      edu: r.education,
      goal: r.goal,
      field: r.fields,
      birth: r.birthYear === null ? "" : String(r.birthYear),
      grade: r.grade ?? "",
      topik: r.korean,
      eng: r.english ?? "",
      when: r.timing,
    },
    contact: { phone: r.snapshotPhone, contactBy: r.contactBy, passport: r.passport },
    // As her own read: a saved row with no route is left out.
    savedUniversities: r.saved.flatMap(({ routeId, ...s }) => (routeId === null ? [] : [{ ...s, routeId }])),
  }));

const instant = z.coerce.date().transform((at) => at.toISOString());
const instantOrNull = instant.nullable();

const rawLayout = z.object({
  openBooking: detailOpenBookingSchema.extend({ startsAt: instant }).nullable(),
  openPractice: detailOpenBookingSchema.extend({ startsAt: instant }).nullable().default(null),
  practice: studentDetailSchema.shape.practice.default(null),
  lastCompleted: detailLastCompletedSchema.extend({ startsAt: instant, completedAt: instant }).nullable(),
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
  outcomes: z.array(outcomeEntrySchema.extend({ previousStartsAt: instantOrNull, newStartsAt: instantOrNull, recordedAt: instant })),
  activity: z.array(
    activityEntrySchema.extend({
      at: instant,
      startsAt: instantOrNull,
      previousStartsAt: instantOrNull,
      newStartsAt: instantOrNull,
    }),
  ),
  firstChannel: studentDetailSchema.shape.firstChannel,
});

export const rawDetail = z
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
    saved: z.array(savedRowSchema),
    city: z.string().nullable(),
    savedOptions: z.array(savedUniversityOptionSchema),
    onboardingDone: z.boolean(),
    consultationDone: z.boolean(),
    deactivatedAt: z.date().nullable(),
    deactivatedById: z.number().int().nullable(),
    deactivatedByName: z.string().nullable(),
  })
  .transform((row): StudentDetail => ({
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    signUp: signUpOf(row.staffCreated, row.claimedAt, row.createdAt),
    profile: { name: row.name, city: row.city },
    signedUp: !row.staffCreated || row.claimedAt !== null,
    onboardingDone: row.onboardingDone,
    consultationDone: row.consultationDone,
    journey: row.journeyId === null ? null : rawJourney.parse(row),
    onboarding: row.submittedAt === null ? null : { ...rawOnboarding.parse(row), latest: rawLatest.parse(row) },
    savedUniversities: row.saved.map(({ universityId, universityName, routeId }) => ({ universityId, universityName, routeId })),
    savedUniversityOptions: row.savedOptions,
    ...layoutOf(rawLayout.parse(row), row.staffCreated, row.createdAt),
    deactivation: deactivationOf(row),
  }));

/** 16.2: the marker as the banner reads it; the student's own id means they deleted the account. */
function deactivationOf(row: {
  id: number;
  deactivatedAt: Date | null;
  deactivatedById: number | null;
  deactivatedByName: string | null;
}): StudentDetail["deactivation"] {
  if (row.deactivatedAt === null) return null;
  const self = row.deactivatedById === row.id;
  return { at: row.deactivatedAt.toISOString(), kind: self ? "self" : "staff", byName: self ? null : row.deactivatedByName };
}

function layoutOf(
  { addedByName, ...layout }: z.output<typeof rawLayout>,
  staffCreated: boolean,
  createdAt: Date,
) {
  // addedByName is null only for app sign-ups: the creator FK nulls createdById on delete, and
  // users.name is NOT NULL.
  const addedBy =
    staffCreated && addedByName !== null ? { name: addedByName, at: createdAt.toISOString() } : null;
  const bookingId = layout.lastCompleted?.bookingId;
  const latestOutcome =
    layout.outcomes.find((o) => o.result === "completed" && o.bookingId === bookingId) ?? null;
  return { ...layout, addedBy, latestOutcome };
}

const headers = { "Cache-Control": "no-store" };
const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers });
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

/** GET /api/students/[id] → StudentDetail; 401 without staff, 404 for a bad id or non-student. */
export async function studentDetailResponse(
  id: string,
  { getStaff, store = dbDetailStore }: { getStaff: GetStaff; store?: DetailStore },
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
  store = dbDetailStore,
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
    let written: boolean;
    try {
      written = await store.setNextAction(parsed.data, staff.userId);
    } catch (error) {
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      throw error;
    }
    if (written) {
      log(
        `student.next_action_set student=${studentId} journey=${journeyId} by=${staff.userId}` +
          ` turn=${turn} owner=${ownerId ?? "none"}`,
      );
      return { ok: true };
    }
    // Nothing matched: say why. Same revision means the only failing condition was the owner.
    const current = await store.journeyOwner(journeyId, studentId);
    if (!current) return { ok: false, code: "NOT_FOUND" };
    if (current.revision !== expectedRevision) return { ok: false, code: "STALE" };
    return { ok: false, code: ownerId == null ? "INVALID" : "OWNER_UNAVAILABLE" };
  }

  return { setNextAction };
}
