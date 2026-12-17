import "server-only";
import { z } from "zod";
import {
  changeRequestSchema,
  confirmForStudentInputSchema,
  declineChangeRequestInputSchema,
  planBackupSchema,
  planPageSchema,
  planStatuses,
  sendPlanInputSchema,
  withdrawPlanReplacementInputSchema,
  type ConfirmForStudentResult,
  type DeclineChangeRequestResult,
  type PlanPage,
  type SendPlanResult,
  type WithdrawPlanReplacementResult,
} from "@/features/students/types/plan";
import { postChatEvent } from "./chat-events";
import { db } from "./db";
import {
  confirmPlan,
  PENDING_ON_CURRENT_VERSION,
  type ConfirmInput,
  type ConfirmResult,
} from "./plan-confirmation";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { guardedWrite, isStudentDeactivated, STUDENT_DEACTIVATED } from "./student-active";
import { afterPush, type StudentPush } from "./student-push";

// Plan form read and send (feature doc 04.2). Any staff member may do both. Sending never
// touches student_checklists or tasks (area 05 copies the checklist on confirmation).

type GetStaff = () => Promise<{ userId: number } | null>;

export type SendRow = z.output<typeof sendPlanInputSchema> & { staffId: number };

/** What the one send statement saw. `version` is the written version, or null when nothing was written. */
export type SendOutcome = {
  version: number | null;
  /** journeyId is the student's newest active journey. */
  journey: boolean;
  /** A completed booking exists on it. */
  consultation: boolean;
  /** Main program: non-retired, on the chosen route, route active. */
  program: boolean;
  /** Every backup: non-retired on an active route. */
  backups: boolean;
  /** Visa exists and is active. */
  visa: boolean;
  planStatus: (typeof planStatuses)[number] | null;
  planVersion: number | null;
  /** 19.3: who sent the current plan (student_plans.sent_by), or null. */
  planSentBy: number | null;
  /** 19.3: the current plan holds exactly what this request would write (a resend that already landed). */
  planSame: boolean;
  /** 27.1: the plan_sent row this statement inserted, or null. */
  notificationId: string | null;
  /** 27.1: the stored plan_sent row of the current plan version (a replay pushes it again), or null. */
  storedNotificationId: string | null;
};

export type DeclineRow = z.output<typeof declineChangeRequestInputSchema> & { staffId: number };

/** `declined`: this call declined it. `status`: the request's status before, or null when not on the student's active journey. */
export type DeclineOutcome = {
  declined: boolean;
  status: "pending" | "approved" | "declined" | "superseded" | null;
  /** The request's journey when this call declined it (19.1 chat line). */
  journeyId: string | null;
  /** 27.1: the student row this call inserted, or null. */
  notificationId: string | null;
  /** 19.3: it was already declined by this staff member: its journey and the stored row's id. */
  replay: { journeyId: string; notificationId: string } | null;
  /** 36.5: staff logged the request (logged_by): no student row, push or chat card. */
  loggedBy?: boolean;
};

export type WithdrawRow = z.output<typeof withdrawPlanReplacementInputSchema>;

/** What the one withdraw statement saw. `version`: the written version, or null when nothing was written. */
export type WithdrawOutcome = {
  version: number | null;
  /** A replacement (sent, newer than the active checklist's plan version) is out. */
  replacement: boolean;
  planVersion: number | null;
  /** A plan_withdrawals row on the journey restored the current plan version (a retry landed). */
  withdrawn: boolean;
};

export type PlanStore = {
  /** The student (role = 'student'), newest active journey, its plan row and prefill; or null. */
  find(studentId: number): Promise<unknown>;
  /** Active routes, non-retired programs on active routes, active visas. */
  options(): Promise<unknown>;
  /** One statement: insert v1 or update a sent plan at the expected version, plus why not. */
  send(row: SendRow): Promise<SendOutcome>;
  /** One statement: decline the request if it is pending on the student's active journey. */
  decline(row: DeclineRow): Promise<DeclineOutcome>;
  /**
   * One statement: restore the active checklist's plan over a sent replacement at the expected
   * version and, only when that wrote, log the withdrawn plan in plan_withdrawals (09.0b).
   */
  withdraw(row: WithdrawRow & { staffId: number }): Promise<WithdrawOutcome>;
};

const sql = Prisma.sql;
// Same label the options list shows (planProgramLabel).
const programLabel = sql`(p.name || COALESCE(' · ' || NULLIF(up.track, ''), ''))`;
const liveProgram = sql`university_programs up
  JOIN routes r ON r.id = up.route_id AND r.active
  JOIN universities un ON un.id = up.university_id
  JOIN programs p ON p.id = up.program_id`;

/**
 * The SQL store on a client. To prove the SQL by hand, run it on a `db.$transaction` client
 * against Neon and throw at the end so everything rolls back.
 */
export const sqlPlanStore = (client: Pick<typeof db, "$queryRaw">): PlanStore => ({
  async find(studentId) {
    const [row] = await client.$queryRaw<unknown[]>`
      SELECT u.id, u.name::text, j.id AS "journeyId",
        EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND b.status = 'completed' AND b.purpose = 'consultation')
          AS "consultationDone",
        (SELECT json_build_object('version', sp.version, 'status', sp.status,
            'sentAt', sp.sent_at, 'university', sp.university, 'program', sp.program,
            'schedule', sp.schedule, 'topik', sp.topik, 'why', sp.why, 'backup', sp.backup,
            'switchIf', sp.switch_if, 'note', sp.note, 'routeId', sp.route_id,
            'universityProgramId', sp.university_program_id, 'visaId', sp.visa_id,
            'planDetails', sp.plan_details, 'confirmedAt', sp.confirmed_at,
            'confirmedByName', (SELECT cb.name FROM users cb WHERE cb.id = sp.confirmed_by),
            'confirmationMethod', sp.confirmation_method)
          FROM student_plans sp WHERE sp.journey_id = j.id) AS plan,
        -- Same rule as the confirm service: pending on the plan's current version.
        ${PENDING_ON_CURRENT_VERSION} AS "changePending",
        (SELECT json_build_object('id', rc.id, 'category', rc.category, 'message', rc.message,
            'requestedOptionLabel', rc.requested_option->>'label',
            'sourcePlanVersion', rc.source_plan_version, 'requestedAt', rc.requested_at,
            -- 36.5: logged by staff for the student.
            'loggedBy', rc.logged_by IS NOT NULL)
          -- Any pending request on the journey (one at most), even on an older version, so staff can
          -- always decline it and the page agrees with the Change requests tile.
          FROM route_change_requests rc WHERE rc.journey_id = j.id AND rc.status = 'pending')
          AS "changeRequest",
        COALESCE(o.name, (SELECT sb.name FROM student_plans sp JOIN users sb ON sb.id = sp.sent_by
          WHERE sp.journey_id = j.id))::text AS "counselorName",
        -- The program (and its visa) only when exactly one live program fits; else the route alone.
        (SELECT json_build_object('routeId', first.route_id,
            'universityProgramId', CASE WHEN count(up.id) = 1 THEN min(up.id) END,
            'visaId', CASE WHEN count(up.id) = 1 THEN min(up.visa_id) END)
          FROM (SELECT us.university_id, us.route_id FROM university_submissions us
              WHERE us.submission_id = s.id ORDER BY us.id LIMIT 1) first
            JOIN routes r ON r.id = first.route_id AND r.active
            LEFT JOIN university_programs up ON up.university_id = first.university_id
              AND up.route_id = first.route_id AND up.retired_at IS NULL
          GROUP BY first.route_id) AS prefill,
        -- 02.7: Program interest of the latest Completed outcome, while its route is active.
        (SELECT o.route_id FROM consultation_outcomes o JOIN routes r ON r.id = o.route_id AND r.active
          WHERE o.journey_id = j.id AND o.result = 'completed' AND o.id = (SELECT o2.id
            FROM consultation_outcomes o2 WHERE o2.journey_id = j.id AND o2.result = 'completed'
            ORDER BY o2.recorded_at DESC, o2.id DESC LIMIT 1)) AS "outcomeRouteId"
      FROM users u
        LEFT JOIN LATERAL (SELECT id, owner_id FROM student_journeys WHERE student_id = u.id
          AND status = 'active' ORDER BY created_at DESC LIMIT 1) j ON true
        LEFT JOIN users o ON o.id = j.owner_id
        LEFT JOIN LATERAL (SELECT id FROM onboarding_submissions WHERE user_id = u.id
          ORDER BY created_at DESC, id DESC LIMIT 1) s ON true
      WHERE u.id = ${studentId} AND u.role = 'student'`;
    return row ?? null;
  },
  async options() {
    const [routes, programs, visas] = await Promise.all([
      client.$queryRaw<unknown[]>`SELECT id, code::text, label_key AS "labelKey" FROM routes
        WHERE active ORDER BY sort_order NULLS LAST, id`,
      client.$queryRaw<unknown[]>`SELECT up.id, up.route_id AS "routeId",
          un.university_name::text AS "universityName", p.name AS "programName", up.track,
          up.visa_id AS "visaId"
        FROM ${liveProgram} WHERE up.retired_at IS NULL ORDER BY un.university_name, p.name, up.id`,
      client.$queryRaw<unknown[]>`SELECT id, code::text, label_key AS "labelKey" FROM visas
        WHERE active ORDER BY code`,
    ]);
    return { routes, programs, visas };
  },
  async send(r) {
    const ids = r.backupProgramIds;
    // One statement: every check, the version guard and the write see the same snapshot.
    // A lost race (both tabs insert, or both update one version) writes nothing here.
    // 16.1: behind the student's journey lock and the deactivated check (throws StudentDeactivatedError).
    const [row] = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<SendOutcome[]>`
      WITH j AS (
        SELECT id FROM (SELECT j.id FROM student_journeys j
            JOIN users u ON u.id = j.student_id AND u.role = 'student'
            WHERE j.student_id = ${r.studentId}::int AND j.status = 'active'
            ORDER BY j.created_at DESC LIMIT 1) newest
        WHERE id = ${r.journeyId}::text),
      b AS (SELECT b.id FROM booking b JOIN j ON b.journey_id = j.id WHERE b.status = 'completed' AND b.purpose = 'consultation'
        ORDER BY b.completed_at DESC NULLS LAST, b.starts_at DESC LIMIT 1),
      m AS (SELECT un.university_name::text AS university, ${programLabel} AS program
        FROM ${liveProgram}
        WHERE up.id = ${r.universityProgramId}::text AND up.route_id = ${r.routeId}::text
          AND up.retired_at IS NULL),
      bk AS (SELECT x.id, x.ord, un.university_name || ' · ' || ${programLabel} AS label
        FROM unnest(${ids}::text[]) WITH ORDINALITY x(id, ord)
          JOIN ${liveProgram} ON up.id = x.id
        WHERE up.retired_at IS NULL),
      v AS (SELECT id FROM visas WHERE id = ${r.visaId}::text AND active),
      -- 19.3: sent_by and whether the stored plan already holds exactly this request (a resend's replay).
      cur AS (SELECT sp.version, sp.status::text AS status, sp.sent_by,
          sp.route_id IS NOT DISTINCT FROM ${r.routeId}::text
            AND sp.university_program_id IS NOT DISTINCT FROM ${r.universityProgramId}::text
            AND sp.visa_id IS NOT DISTINCT FROM ${r.visaId}::text
            AND sp.schedule = ${r.schedule} AND sp.topik = ${r.topik} AND sp.why = ${r.why}
            AND sp.switch_if = ${r.switchIf} AND sp.note = ${r.note}
            AND COALESCE((SELECT jsonb_agg(b.v->>'optionKey' ORDER BY b.ord)
                FROM jsonb_array_elements(sp.plan_details->'backups') WITH ORDINALITY b(v, ord)), '[]'::jsonb)
              = to_jsonb(${ids}::text[]) AS same
        FROM student_plans sp JOIN j ON sp.journey_id = j.id),
      ok AS (SELECT j.id AS journey_id, b.id AS booking_id, m.university, m.program,
          COALESCE((SELECT string_agg(label, E'\n' ORDER BY ord) FROM bk), '') AS backup,
          jsonb_build_object('backups', COALESCE((SELECT jsonb_agg(
            jsonb_build_object('optionKey', id, 'label', label) ORDER BY ord) FROM bk), '[]'::jsonb))
            AS details
        FROM j, b, m, v WHERE (SELECT count(*) FROM bk) = cardinality(${ids}::text[])),
      ins AS (
        INSERT INTO student_plans (journey_id, university, program, schedule, topik, why, backup,
          switch_if, note, version, status, updated_at, booking_id, route_id, visa_id,
          university_program_id, sent_at, sent_by, plan_details)
        SELECT journey_id, university, program, ${r.schedule}, ${r.topik}, ${r.why}, backup,
          ${r.switchIf}, ${r.note}, 1, 'sent'::plan_status, now(), booking_id, ${r.routeId}::text,
          ${r.visaId}::text, ${r.universityProgramId}::text, now(), ${r.staffId}::int, details
        FROM ok WHERE ${r.expectedPlanVersion}::int IS NULL AND NOT EXISTS (SELECT 1 FROM cur)
        ON CONFLICT (journey_id) DO NOTHING
        RETURNING journey_id, version),
      upd AS (
        UPDATE student_plans sp SET university = ok.university, program = ok.program,
          schedule = ${r.schedule}, topik = ${r.topik}, why = ${r.why}, backup = ok.backup,
          switch_if = ${r.switchIf}, note = ${r.note}, version = sp.version + 1, updated_at = now(),
          booking_id = ok.booking_id, route_id = ${r.routeId}::text, visa_id = ${r.visaId}::text,
          university_program_id = ${r.universityProgramId}::text, sent_at = now(),
          sent_by = ${r.staffId}::int,
          plan_details = COALESCE(sp.plan_details, '{}'::jsonb) || ok.details,
          -- A replacement over a confirmed plan (05.4): N stays in its checklist's plan_snapshot.
          status = 'sent', confirmed_at = NULL, confirmed_by = NULL, confirmation_method = NULL
        FROM ok
        WHERE sp.journey_id = ok.journey_id
          AND sp.status = (CASE WHEN ${r.replace}::boolean THEN 'confirmed' ELSE 'sent' END)::plan_status
          AND sp.version = ${r.expectedPlanVersion}::int
        RETURNING sp.journey_id, sp.version),
      -- N+1 answers any open request on the journey (approve only ever happens with a send).
      approved AS (
        UPDATE route_change_requests rc SET status = 'approved', resolved_by = ${r.staffId}::int,
          resolved_at = now(), promoted_plan_version = upd.version
        FROM upd WHERE rc.journey_id = upd.journey_id AND rc.status = 'pending'),
      -- 19.1: the student's plan_sent row, only when a version was written; always pushes.
      note AS (
        INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
        SELECT ${r.studentId}::int, ${r.staffId}::int, 'student', 'plan_sent',
          jsonb_build_object('planVersion', w.version), jsonb_build_object('kind', 'plan', 'id', w.journey_id),
          'plan-' || lower(w.journey_id) || '-v' || w.version, true
        FROM (SELECT journey_id, version FROM ins UNION ALL SELECT journey_id, version FROM upd) w
        ON CONFLICT DO NOTHING
        RETURNING id)
      SELECT COALESCE((SELECT version FROM ins), (SELECT version FROM upd)) AS version,
        EXISTS (SELECT 1 FROM j) AS journey, EXISTS (SELECT 1 FROM b) AS consultation,
        EXISTS (SELECT 1 FROM m) AS program,
        (SELECT count(*) FROM bk) = cardinality(${ids}::text[]) AS backups,
        EXISTS (SELECT 1 FROM v) AS visa,
        (SELECT status FROM cur) AS "planStatus", (SELECT version FROM cur) AS "planVersion",
        (SELECT sent_by FROM cur) AS "planSentBy", COALESCE((SELECT same FROM cur), false) AS "planSame",
        (SELECT id::text FROM note) AS "notificationId",
        -- 27.1: the current version's stored row (a replay's), as the snapshot saw it.
        (SELECT n.id::text FROM notifications n, j, cur WHERE n.student_id = ${r.studentId}::int
          AND n.audience = 'student' AND n.dedupe_key = 'plan-' || lower(j.id) || '-v' || cur.version)
          AS "storedNotificationId"`);
    return row;
  },
  async decline(r) {
    // The status read sees the statement's snapshot; the UPDATE re-checks `pending` under the
    // row lock, so a concurrent decline or replacement makes this one write nothing.
    const [row] = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<DeclineOutcome[]>`
      WITH j AS (SELECT j.id FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
          WHERE j.student_id = ${r.studentId}::int AND j.status = 'active'),
        rc AS (SELECT rc.id, rc.status::text AS status, rc.journey_id, rc.requested_at, rc.source_plan_version,
            rc.logged_by
          FROM route_change_requests rc JOIN j ON rc.journey_id = j.id
          WHERE rc.id = ${r.requestId}::uuid),
        upd AS (UPDATE route_change_requests t SET status = 'declined', resolved_by = ${r.staffId}::int,
            resolved_at = now(), resolution_note = ${r.messageToStudent}
          FROM rc WHERE t.id = rc.id AND t.status = 'pending' RETURNING t.id, t.journey_id, t.logged_by),
        -- 19.1: the student's row only when this call declined it; notified = the tickbox.
        note AS (
          INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
          SELECT ${r.studentId}::int, ${r.staffId}::int, 'student', 'change_request_declined',
            jsonb_build_object('requestId', upd.id::text), jsonb_build_object('kind', 'plan', 'id', upd.journey_id),
            'cr-' || upd.id::text || '-declined', ${r.notifyStudent}::boolean
          -- 36.5: a request staff logged for the student gets no student row (she never made it).
          FROM upd WHERE upd.logged_by IS NULL ON CONFLICT DO NOTHING
          RETURNING id)
      SELECT EXISTS (SELECT 1 FROM upd) AS declined, (SELECT status FROM rc) AS status,
        (SELECT journey_id FROM upd) AS "journeyId", (SELECT id::text FROM note) AS "notificationId",
        COALESCE((SELECT logged_by IS NOT NULL FROM rc), false) AS "loggedBy",
        -- 19.3: declined before this call by this staff member (its stored row's actor) and still the
        -- newest state (no later request, no newer plan version on the journey): a replay.
        (SELECT json_build_object('journeyId', rc.journey_id, 'notificationId', n.id::text) FROM rc
          JOIN notifications n ON n.student_id = ${r.studentId}::int AND n.audience = 'student'
            AND n.dedupe_key = 'cr-' || rc.id::text || '-declined'
          WHERE rc.status = 'declined' AND n.actor_id = ${r.staffId}::int
            AND NOT EXISTS (SELECT 1 FROM route_change_requests later WHERE later.journey_id = rc.journey_id
              AND (later.requested_at, later.id) > (rc.requested_at, rc.id))
            AND NOT EXISTS (SELECT 1 FROM student_plans sp WHERE sp.journey_id = rc.journey_id
              AND sp.version > rc.source_plan_version)) AS replay`);
    return row;
  },
  async withdraw(r) {
    // plan_snapshot is to_jsonb(student_plans) taken at send (status 'sent', no confirmation): the
    // plan fields come from it; the confirmation from the checklist's assignment. A student assignee
    // confirmed in the app (student_acceptance), staff for them (admin_confirmation).
    const [row] = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<WithdrawOutcome[]>`
      WITH j AS (SELECT j.id, j.student_id, j.active_checklist_id FROM student_journeys j
          JOIN users u ON u.id = j.student_id AND u.role = 'student'
          WHERE j.student_id = ${r.studentId}::int AND j.status = 'active'
          ORDER BY j.created_at DESC LIMIT 1),
        c AS (SELECT c.plan_snapshot AS s, c.plan_version, c.assigned_at, c.assigned_by,
            c.assigned_by = j.student_id AS by_student
          FROM student_checklists c JOIN j ON c.id = j.active_checklist_id AND c.journey_id = j.id),
        cur AS (SELECT sp.version, sp.status::text AS status FROM student_plans sp JOIN j ON sp.journey_id = j.id),
        -- The plan before the overwrite (statement snapshot); the UPDATE re-checks its version.
        old AS (SELECT to_jsonb(sp) AS plan, sp.version FROM student_plans sp JOIN j ON sp.journey_id = j.id),
        upd AS (
          UPDATE student_plans sp SET university = c.s->>'university', program = c.s->>'program',
            schedule = c.s->>'schedule', topik = c.s->>'topik', why = c.s->>'why',
            backup = c.s->>'backup', switch_if = c.s->>'switch_if', note = c.s->>'note',
            change_reason = c.s->>'change_reason', booking_id = (c.s->>'booking_id')::uuid,
            route_id = c.s->>'route_id', visa_id = c.s->>'visa_id',
            university_program_id = c.s->>'university_program_id', plan_details = c.s->'plan_details',
            sent_at = (c.s->>'sent_at')::timestamptz, sent_by = (c.s->>'sent_by')::int,
            status = 'confirmed', version = sp.version + 1, updated_at = now(),
            confirmed_at = c.assigned_at, confirmed_by = c.assigned_by,
            confirmation_method = CASE WHEN c.by_student THEN 'student_acceptance' ELSE 'admin_confirmation' END
          FROM j, c, old
          WHERE sp.journey_id = j.id AND sp.status = 'sent' AND sp.version > c.plan_version
            AND sp.version = ${r.expectedPlanVersion}::int AND sp.version = old.version
          RETURNING sp.journey_id, sp.version, old.plan, old.version AS old_version),
        -- Trigger-checked: active staff, plan journey/version match, restored = withdrawn + 1.
        ins AS (INSERT INTO plan_withdrawals (journey_id, withdrawn_version, withdrawn_plan,
            restored_version, withdrawn_by)
          SELECT upd.journey_id, upd.old_version, upd.plan, upd.version, ${r.staffId}::int FROM upd
          RETURNING id)
      SELECT (SELECT version FROM upd) AS version,
        EXISTS (SELECT 1 FROM cur, c WHERE cur.status = 'sent' AND cur.version > c.plan_version) AS replacement,
        (SELECT version FROM cur) AS "planVersion",
        EXISTS (SELECT 1 FROM plan_withdrawals w, j, cur
          WHERE w.journey_id = j.id AND w.restored_version = cur.version) AS withdrawn`);
    return row;
  },
});
const dbStore = sqlPlanStore(db);

/** The stored `program` snapshot for a catalog program; the form shows the same text. */
export const planProgramLabel = (programName: string, track: string | null) =>
  track ? `${programName} · ${track}` : programName;

const rawPlan = z
  .object({
    version: z.number().int(),
    status: z.enum(planStatuses),
    sentAt: z.coerce.date().nullable(),
    university: z.string(),
    program: z.string(),
    schedule: z.string(),
    topik: z.string(),
    why: z.string(),
    backup: z.string(),
    switchIf: z.string(),
    note: z.string(),
    routeId: z.string().nullable(),
    universityProgramId: z.string().nullable(),
    visaId: z.string().nullable(),
    planDetails: z
      .object({ backups: z.array(planBackupSchema) })
      .nullable()
      .catch(null),
    confirmedAt: z.coerce.date().nullable(),
    confirmedByName: z.string().nullable(),
    confirmationMethod: planPageSchema.shape.plan.unwrap().shape.confirmationMethod,
  })
  .transform(({ planDetails, sentAt, confirmedAt, ...plan }) => ({
    ...plan,
    sentAt: sentAt?.toISOString() ?? null,
    confirmedAt: confirmedAt?.toISOString() ?? null,
    backups: planDetails?.backups ?? [],
  }));

const rawStudent = z.object({
  id: z.number().int(),
  name: z.string(),
  journeyId: z.string().nullable(),
  consultationDone: z.boolean(),
  counselorName: z.string().nullable(),
  plan: rawPlan.nullable(),
  prefill: planPageSchema.shape.prefill,
  outcomeRouteId: z.string().nullable().default(null),
  changePending: z.boolean(),
  changeRequest: changeRequestSchema
    .extend({ requestedAt: z.coerce.date().transform((d) => d.toISOString()) })
    .nullable(),
});

const rawProgram = z
  .object({
    id: z.string(),
    routeId: z.string(),
    universityName: z.string(),
    programName: z.string(),
    track: z.string().nullable(),
    visaId: z.string().nullable(),
  })
  .transform((p) => ({ ...p, label: planProgramLabel(p.programName, p.track) }));

const rawOptions = planPageSchema.shape.options.extend({ programs: z.array(rawProgram) });

/** The outcome's route wins; the saved university's program and visa stay only on the same route. */
function prefillOf(prefill: PlanPage["prefill"], outcomeRouteId: string | null): PlanPage["prefill"] {
  if (outcomeRouteId === null || prefill?.routeId === outcomeRouteId) return prefill;
  return { routeId: outcomeRouteId, universityProgramId: null, visaId: null };
}

type LogError = (line: string, error: unknown) => void;
// Server log only, and only the error's name and code: a raw Prisma error can carry SQL values.
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

const headers = { "Cache-Control": "no-store" };
const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers });
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

/** GET /api/students/[id]/plan → PlanPage; 401 without staff, 404 for a bad id or non-student. */
export async function planPageResponse(
  id: string,
  {
    getStaff,
    store = dbStore,
    logError = defaultLogError,
  }: { getStaff: GetStaff; store?: PlanStore; logError?: LogError },
): Promise<Response> {
  if (!(await getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return notFound();
  try {
    const [row, options] = await Promise.all([store.find(studentId.data), store.options()]);
    if (row === null) return notFound();
    const { id: sid, name, journeyId, prefill, outcomeRouteId, ...rest } = rawStudent.parse(row);
    const body: PlanPage = {
      student: { id: sid, name, journeyId },
      ...rest,
      prefill: prefillOf(prefill, outcomeRouteId),
      options: rawOptions.parse(options),
    };
    return Response.json(body, { headers });
  } catch (error) {
    logError(`plan.read_failed student=${studentId.data}`, error);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}

export function createPlanActions({
  getStaff,
  store = dbStore,
  log = (line) => console.info(line),
  logError = defaultLogError,
  confirm = confirmPlan,
  postEvent = postChatEvent,
  push = afterPush,
}: {
  getStaff: GetStaff;
  store?: PlanStore;
  log?: (line: string) => void;
  logError?: LogError;
  confirm?: (input: ConfirmInput) => Promise<ConfirmResult>;
  postEvent?: typeof postChatEvent;
  /** 27.1: schedules the push of a row this call inserted (or its own replay's); the sender decides (notified). */
  push?: (p: StudentPush) => void;
}) {
  async function sendPlan(input: unknown): Promise<SendPlanResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = sendPlanInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const row = { ...parsed.data, staffId: staff.userId };
    let seen: SendOutcome;
    try {
      seen = await store.send(row);
    } catch (error) {
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      logError(`plan.send_failed student=${row.studentId} journey=${row.journeyId} by=${row.staffId}`, error);
      return { ok: false, code: "FAILED" };
    }
    if (seen.version !== null) {
      log(`plan.sent student=${row.studentId} journey=${row.journeyId} version=${seen.version} by=${row.staffId}`);
      // 13.3: after the one-statement write committed. The write only lands on this student's
      // active journey, so the student id is the loaded record's, not just the form's. Never throws.
      // 27.1: plan sent always pushes, for the row this statement inserted; the line is silent.
      await postEvent(row.studentId, { kind: "plan_sent", journeyId: row.journeyId, version: seen.version, actorId: staff.userId });
      if (seen.notificationId)
        push({ studentId: row.studentId, notificationId: seen.notificationId, actorId: staff.userId });
      return { ok: true, version: seen.version };
    }
    // 19.3: this staff member's identical send of expected + 1 already landed (a resend after a
    // timeout): ok, like Withdraw's retry, and re-post its line (fixed id; Stream drops it if the
    // first landed). 27.1: its stored row pushes again (the sender checks actor and notified). An
    // edited resend falls through to STALE_PLAN.
    const replayed = (row.expectedPlanVersion ?? 0) + 1;
    if (seen.planVersion === replayed && seen.planStatus === "sent" && seen.planSentBy === staff.userId && seen.planSame) {
      await postEvent(row.studentId, { kind: "plan_sent", journeyId: row.journeyId, version: replayed, actorId: staff.userId });
      if (seen.storedNotificationId)
        push({ studentId: row.studentId, notificationId: seen.storedNotificationId, actorId: staff.userId });
      return { ok: true, version: replayed };
    }
    if (!seen.journey) return { ok: false, code: "INVALID" };
    if (!seen.consultation) return { ok: false, code: "NO_CONSULTATION" };
    if (!row.replace && seen.planStatus === "confirmed") return { ok: false, code: "PLAN_CONFIRMED" };
    if (!seen.program || !seen.backups) return { ok: false, code: "PROGRAM_UNAVAILABLE" };
    if (!seen.visa) return { ok: false, code: "INVALID" };
    // Every check passed, so the version guard failed: another send got there first.
    return { ok: false, code: "STALE_PLAN" };
  }
  /** Staff Confirm for student (05.1): the same confirmation as the app, recorded as admin_confirmation. */
  async function confirmForStudent(input: unknown): Promise<ConfirmForStudentResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = confirmForStudentInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, journeyId, expectedPlanVersion } = parsed.data;
    try {
      // confirmPlan checks the journey is active and the student's, as on the Expo path.
      const result = await confirm({
        journeyId,
        expectedPlanVersion,
        studentId,
        method: "admin_confirmation",
        confirmerId: staff.userId,
      });
      if (!result.ok) return result;
      // A replay (created = false) was logged when it was made, possibly by the student.
      if (result.created)
        log(
          `plan.confirmed student=${studentId} journey=${journeyId} version=${result.planVersion} checklist=${result.checklistId} by=${staff.userId} method=admin_confirmation`,
        );
      const { checklistId, planVersion, templateRevision } = result;
      // 13.3: after the confirm transaction resolved; confirmPlan checked the journey is this
      // student's. A replay posts too: the fixed id makes it a no-op or heals an earlier failed post.
      await postEvent(studentId, { kind: "plan_confirmed", journeyId, version: planVersion, actorId: staff.userId });
      return { ok: true, checklistId, planVersion, templateRevision };
    } catch (error) {
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      logError(
        `plan.confirm_failed student=${studentId} journey=${journeyId} version=${expectedPlanVersion} by=${staff.userId}`,
        error,
      );
      return { ok: false, code: "FAILED" };
    }
  }
  /** Decline the pending change request (05.4). The plan row is untouched: the app derives the state. */
  async function declineChangeRequest(input: unknown): Promise<DeclineChangeRequestResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = declineChangeRequestInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const row = { ...parsed.data, staffId: staff.userId };
    let seen: DeclineOutcome;
    try {
      seen = await store.decline(row);
    } catch (error) {
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      logError(`plan.decline_failed student=${row.studentId} request=${row.requestId} by=${row.staffId}`, error);
      return { ok: false, code: "FAILED" };
    }
    if (seen.declined) {
      log(`plan.change_declined student=${row.studentId} request=${row.requestId} by=${row.staffId}`);
      // 19.1: after the statement committed, only when this call declined it. 27.1: the row this
      // call inserted is pushed if it is notified (the tickbox; the sender checks).
      if (seen.journeyId && !seen.loggedBy)
        await postEvent(row.studentId, {
          kind: "change_request_declined", requestId: row.requestId, journeyId: seen.journeyId, actorId: staff.userId,
        });
      if (seen.notificationId)
        push({ studentId: row.studentId, notificationId: seen.notificationId, actorId: staff.userId });
      return { ok: true };
    }
    // 19.3: this staff member's decline already committed: re-post its line; 27.1: its stored row
    // again (the sender pushes it only when notified, never by this retry's tick).
    if (seen.replay) {
      await postEvent(row.studentId, {
        kind: "change_request_declined", requestId: row.requestId, journeyId: seen.replay.journeyId, actorId: staff.userId,
      });
      push({ studentId: row.studentId, notificationId: seen.replay.notificationId, actorId: staff.userId });
    }
    return { ok: false, code: seen.status === null ? "NOT_FOUND" : "ALREADY_RESOLVED" };
  }
  /** Withdraw a replacement plan (09.0): the student's plan is the active checklist's again. */
  async function withdrawPlanReplacement(input: unknown): Promise<WithdrawPlanReplacementResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = withdrawPlanReplacementInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const row = parsed.data;
    let seen: WithdrawOutcome;
    try {
      seen = await store.withdraw({ ...row, staffId: staff.userId });
    } catch (error) {
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      logError(`plan.withdraw_failed student=${row.studentId} by=${staff.userId}`, error);
      return { ok: false, code: "FAILED" };
    }
    if (seen.version !== null) {
      log(`plan.replacement_withdrawn student=${row.studentId} version=${seen.version} by=${staff.userId}`);
      return { ok: true, version: seen.version };
    }
    // A retry after it landed: the plan is at expected + 1 because a withdrawal restored it. The
    // same version from elsewhere (the student confirmed the replacement) is stale.
    if (seen.planVersion === row.expectedPlanVersion + 1 && !seen.replacement)
      return seen.withdrawn ? { ok: true, version: seen.planVersion } : { ok: false, code: "STALE_VERSION" };
    if (!seen.replacement) return { ok: false, code: "NOT_FOUND" };
    return { ok: false, code: "STALE_VERSION" };
  }
  return { sendPlan, confirmForStudent, declineChangeRequest, withdrawPlanReplacement };
}
