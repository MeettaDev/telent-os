import "server-only";
import { z } from "zod";
import {
  APP_SIGNUP,
  cameInByChannels,
  createStudentInputSchema,
  recordContactInputSchema,
  updateIntakeInputSchema,
  updateUnclaimedStudentInputSchema,
  type CreateStudentResult,
  type DuplicateMatch,
  type RecordContactResult,
  type UpdateIntakeResult,
  type UpdateUnclaimedStudentResult,
} from "@/features/students/types/create";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation } from "./pg-errors";
import { guardedWrite, refusingDeactivated } from "./student-active";
import { like } from "./students";

// Add student and edit an unclaimed student (02.2); duplicate check, intake edit and contact
// history (02.6). Any staff member may do all of them.

type GetStaff = () => Promise<{ userId: number } | null>;

type CreateInput = z.output<typeof createStudentInputSchema>;
export type NewStudent = Pick<
  CreateInput,
  "name" | "email" | "phone" | "contactChannel" | "contactPerson" | "cameInBy" | "heardFrom"
> & {
  createdById: number;
  ownerId: number | null;
  /** The first contact-history entry's note: the "Not <name>: <reason>" override, else null. */
  firstNote: string | null;
  nextActor: "meetta" | "noOne";
};
export type IntakeRow = z.output<typeof updateIntakeInputSchema>;
export type ContactRow = z.output<typeof recordContactInputSchema> & { recordedBy: number };

export type IntakeStore = {
  /**
   * Inserts the user, its active journey and the first contact entry atomically; throws on a taken
   * email. Returns the user id, or null when the owner is deactivated or not staff (same statement).
   */
  create(row: NewStudent): Promise<number | null>;
  /**
   * Any user with this email. `signedUp` is false only for an unclaimed staff-created row; `match`
   * is null unless the user is a student.
   */
  matchByEmail(email: string): Promise<{ role: string; signedUp: boolean; match: DuplicateMatch | null } | null>;
  /** The oldest `role = 'student'` user whose name matches, ignoring case and repeated spaces. */
  matchByName(name: string): Promise<DuplicateMatch | null>;
  /**
   * Conditional update of the active journey at `expectedRevision`; false when nothing matched.
   * This and the two writes below throw StudentDeactivatedError for a deactivated student (16.1).
   */
  updateIntake(row: IntakeRow): Promise<boolean>;
  /** The active journey's current revision when it belongs to the student, else null. */
  journeyRevision(journeyId: string, studentId: number): Promise<{ revision: number } | null>;
  /**
   * Appends a contact entry for a `role = 'student'` user; a repeated requestId inserts nothing.
   * The student's name, or null when there is no such student.
   */
  recordContact(row: ContactRow): Promise<{ name: string; inserted: boolean } | null>;
  /** Updates only an unclaimed staff-created student; false when no row matched. Throws on a taken email. */
  updateUnclaimed(row: { studentId: number; name: string; email: string }): Promise<boolean>;
  /** A student row; `claimed` once it is theirs (claimed, or self-signed-up). */
  findStudent(studentId: number): Promise<{ claimed: boolean } | null>;
  staffOptions(q: string): Promise<unknown[]>;
};

/**
 * The SQL store on a client. Unit tests use a fake store; to prove the SQL by hand, run it on a
 * `db.$transaction` client against Neon and throw at the end so everything rolls back.
 */
export const sqlStore = (client: Pick<typeof db, "$queryRaw">): IntakeStore => ({
  async create(s) {
    // One statement, so the owner check, the user, its journey, its owner history row and the first
    // contact entry commit together or not at all. FOR SHARE: a racing deactivation waits for this insert, then clears
    // the new owner_id; or it commits first and the re-checked owner fails here.
    const [row] = await client.$queryRaw<{ id: number }[]>`
      WITH u AS (
        INSERT INTO users (name, email, "emailVerified", role, "createdById")
        SELECT ${s.name}, ${s.email}, false, 'student', ${s.createdById}
        WHERE ${s.ownerId}::int IS NULL OR EXISTS (
          SELECT 1 FROM users WHERE id = ${s.ownerId}::int AND role IN ('admin', 'super_admin')
            AND "deactivatedAt" IS NULL FOR SHARE)
        RETURNING id),
      j AS (
        INSERT INTO student_journeys (id, student_id, owner_id, next_actor,
          phone, contact_channel, contact_person, came_in_by, heard_from)
        SELECT gen_random_uuid()::text, u.id, ${s.ownerId}, ${s.nextActor}::next_actor,
          ${s.phone}, ${s.contactChannel}, ${s.contactPerson}, ${s.cameInBy}, ${s.heardFrom}
        FROM u
        RETURNING id, student_id, owner_id),
      -- 15.3: the picked owner's history row, by the creator.
      h AS (
        INSERT INTO student_owner_changes (journey_id, from_owner_id, to_owner_id, reason, changed_by)
        SELECT j.id, NULL, j.owner_id, 'intake', ${s.createdById}::int FROM j WHERE j.owner_id IS NOT NULL)
      INSERT INTO student_contacts (student_id, channel, note, recorded_by, request_id)
      SELECT j.student_id, ${s.cameInBy}, ${s.firstNote}, ${s.createdById}, gen_random_uuid() FROM j
      RETURNING student_id AS id`;
    return row?.id ?? null;
  },
  async matchByEmail(email) {
    const [row] = await client.$queryRaw<unknown[]>`
      ${matchSelect} WHERE u.email = ${email}`;
    if (!row) return null;
    const { role, signedUp } = matchFlags.parse(row);
    // Role first: a staff row is never parsed as a match, so it can only become EMAIL_IN_USE.
    return { role, signedUp, match: role === "student" ? matchShape.parse(row) : null };
  },
  async matchByName(name) {
    // The [[:space:]] class keeps a backslash out of the template literal.
    const [row] = await client.$queryRaw<unknown[]>`
      ${matchSelect}
      WHERE u.role = 'student'
        AND lower(regexp_replace(btrim(u.name), '[[:space:]]+', ' ', 'g'))
          = lower(regexp_replace(btrim(${name}), '[[:space:]]+', ' ', 'g'))
      ORDER BY u.id LIMIT 1`;
    return row ? matchShape.parse(row) : null;
  },
  async updateIntake(r) {
    // 16.1: behind the student's journey lock and the deactivated check (throws StudentDeactivatedError).
    const rows = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<unknown[]>`
      UPDATE student_journeys SET phone = ${r.phone}, contact_channel = ${r.contactChannel},
        contact_person = ${r.contactPerson}, came_in_by = ${r.cameInBy}, heard_from = ${r.heardFrom},
        revision = revision + 1
      WHERE id = ${r.journeyId} AND student_id = ${r.studentId} AND status = 'active'
        AND revision = ${r.expectedRevision}
      RETURNING id`);
    return rows.length > 0;
  },
  async journeyRevision(journeyId, studentId) {
    const [row] = await client.$queryRaw<{ revision: number }[]>`
      SELECT revision FROM student_journeys
      WHERE id = ${journeyId} AND student_id = ${studentId} AND status = 'active'`;
    return row ?? null;
  },
  async recordContact(r) {
    // The role guard sits in the insert itself, so a staff id never gets a row.
    const [row] = await guardedWrite(client, r.studentId, (c) => c.$queryRaw<{ name: string; inserted: boolean }[]>`
      WITH s AS (SELECT id, name::text FROM users WHERE id = ${r.studentId} AND role = 'student'),
      ins AS (
        INSERT INTO student_contacts (student_id, channel, note, recorded_by, request_id)
        SELECT s.id, ${r.channel}, ${r.note}, ${r.recordedBy}, ${r.requestId}::uuid FROM s
        ON CONFLICT (student_id, request_id) DO NOTHING
        RETURNING id)
      SELECT s.name, EXISTS (SELECT 1 FROM ins) AS inserted FROM s`);
    return row ?? null;
  },
  async updateUnclaimed({ studentId, name, email }) {
    const rows = await guardedWrite(client, studentId, (c) => c.$queryRaw<unknown[]>`
      UPDATE users SET name = ${name}, email = ${email}, "updatedAt" = now()
      WHERE id = ${studentId} AND role = 'student'
        AND "createdById" IS NOT NULL AND "claimedAt" IS NULL
      RETURNING id`, { usersLock: "update" });
    return rows.length > 0;
  },
  async findStudent(studentId) {
    const [row] = await client.$queryRaw<{ claimed: boolean }[]>`
      SELECT ("claimedAt" IS NOT NULL OR "createdById" IS NULL) AS claimed
      FROM users WHERE id = ${studentId} AND role = 'student'`;
    return row ?? null;
  },
  async staffOptions(q) {
    return client.$queryRaw<unknown[]>`
      SELECT id, name::text FROM users
      WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ${q ? Prisma.sql`AND name ILIKE ${like(q)}` : Prisma.empty}
      ORDER BY name, id LIMIT 10`;
  },
});
const dbStore = sqlStore(db);

/**
 * What a duplicate check may show of an existing user (no email, no note). Phone: the active
 * journey's, else the latest onboarding answer.
 */
const matchSelect = Prisma.sql`
  SELECT u.id, u.name::text, u.role::text,
    (u."createdById" IS NULL OR u."claimedAt" IS NOT NULL) AS "signedUp",
    CASE WHEN u."createdById" IS NULL THEN u."createdAt"
      ELSE COALESCE(fc.recorded_at, u."createdAt") END AS "firstContactAt",
    -- Same rule as the detail page: a self-signed-up student came in by the app.
    CASE WHEN u."createdById" IS NULL THEN ${APP_SIGNUP} ELSE fc.channel END AS channel,
    COALESCE(j.phone, NULLIF(btrim(s.phone), '')) AS phone
  FROM users u
    LEFT JOIN LATERAL (SELECT recorded_at, channel FROM student_contacts WHERE student_id = u.id
      ORDER BY recorded_at, id LIMIT 1) fc ON true
    LEFT JOIN LATERAL (SELECT phone FROM student_journeys WHERE student_id = u.id AND status = 'active'
      ORDER BY created_at DESC LIMIT 1) j ON true
    LEFT JOIN LATERAL (SELECT phone FROM onboarding_submissions WHERE user_id = u.id
      ORDER BY created_at DESC, id DESC LIMIT 1) s ON true`;
const matchFlags = z.object({ role: z.string(), signedUp: z.boolean() });
// z.object drops the other columns (role, signedUp).
const matchShape = z.object({
  id: z.number().int(),
  name: z.string(),
  firstContactAt: z.coerce.date().transform((at) => at.toISOString()),
  channel: z.enum([...cameInByChannels, APP_SIGNUP]).nullable(),
  phone: z.string().nullable(),
});

export function createIntakeActions({
  getStaff,
  store = dbStore,
  studentCreated,
  log = (line) => console.info(line),
}: {
  getStaff: GetStaff;
  store?: IntakeStore;
  /** 13.1: ensures the new student's Stream channel. Must not fail the action. */
  studentCreated: (studentId: number) => Promise<void>;
  log?: (line: string) => void;
}) {
  async function createStudent(input: unknown): Promise<CreateStudentResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = createStudentInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { ownerId, overrideReason, name, email, phone, contactChannel, contactPerson, cameInBy, heardFrom } =
      parsed.data;
    const fields = { name, email, phone, contactChannel, contactPerson, cameInBy, heardFrom };

    const emailTaken = async (): Promise<CreateStudentResult | null> => {
      const existing = await store.matchByEmail(fields.email);
      if (!existing) return null;
      // Only a student's id and match are ever returned; a staff email stays anonymous.
      if (existing.role !== "student" || !existing.match) return { ok: false, code: "EMAIL_IN_USE" };
      const { match } = existing;
      return { ok: false, code: "STUDENT_EXISTS", studentId: match.id, signedUp: existing.signedUp, match };
    };
    // A Gmail can't be shared: no override saves past it.
    const taken = await emailTaken();
    if (taken) return taken;
    // shortcut: two staff adding the same name at once can both pass; an advisory lock on the
    // normalized name would close it if that ever happens.
    const match = await store.matchByName(fields.name);
    if (match && !overrideReason) return { ok: false, code: "NAME_MATCH", match };

    try {
      const studentId = await store.create({
        ...fields,
        createdById: staff.userId,
        ownerId: ownerId ?? null,
        // The name comes from the server's own lookup, never the client.
        firstNote: match && overrideReason ? `Not ${match.name}: ${overrideReason}`.slice(0, 1000) : null,
        nextActor: ownerId != null ? "meetta" : "noOne",
      });
      // Only the owner check can stop the insert (a null owner always passes).
      if (studentId === null) return { ok: false, code: "OWNER_UNAVAILABLE" };
      // After the row committed, so staff can write before the student first signs in. A
      // Stream failure is logged; the next token call or `npm run chat:backfill` repairs it.
      try {
        await studentCreated(studentId);
      } catch {
        log(`student.create_chat_failed student=${studentId}`);
      }
      return { ok: true, studentId };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Taken between the check and the insert (or a retry after a lost response).
      return (await emailTaken()) ?? { ok: false, code: "EMAIL_IN_USE" };
    }
  }

  async function updateUnclaimedStudent(input: unknown): Promise<UpdateUnclaimedStudentResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = updateUnclaimedStudentInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, name, email } = parsed.data;
    try {
      if (await store.updateUnclaimed({ studentId, name, email })) {
        // No email: the Gmail decides who can claim the row.
        log(`student.unclaimed_updated student=${studentId} by=${staff.userId}`);
        return { ok: true };
      }
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, code: "EMAIL_IN_USE" };
      throw error;
    }
    const student = await store.findStudent(studentId);
    return student ? { ok: false, code: "CLAIMED" } : { ok: false, code: "NOT_FOUND" };
  }

  async function updateIntake(input: unknown): Promise<UpdateIntakeResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = updateIntakeInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, journeyId } = parsed.data;
    if (await store.updateIntake(parsed.data)) {
      // No phone in the log.
      log(`student.intake_updated student=${studentId} journey=${journeyId} by=${staff.userId}`);
      return { ok: true };
    }
    // Nothing matched: either no such active journey for this student, or a newer revision.
    const current = await store.journeyRevision(journeyId, studentId);
    return current ? { ok: false, code: "STALE" } : { ok: false, code: "NOT_FOUND" };
  }

  async function recordContact(input: unknown): Promise<RecordContactResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = recordContactInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId } = parsed.data;
    const saved = await store.recordContact({ ...parsed.data, recordedBy: staff.userId });
    if (!saved) return { ok: false, code: "NOT_FOUND" };
    // No note, no phone in the log; a retried request logs nothing new.
    if (saved.inserted) log(`student.contact_recorded student=${studentId} by=${staff.userId}`);
    return { ok: true, studentName: saved.name };
  }

  // 16.1: a store write on a deactivated student throws; each answers STUDENT_DEACTIVATED.
  return {
    createStudent,
    updateUnclaimedStudent: refusingDeactivated(updateUnclaimedStudent),
    updateIntake: refusingDeactivated(updateIntake),
    recordContact: refusingDeactivated(recordContact),
  };
}

const headers = { "Cache-Control": "no-store" };
// Postgres rejects NUL; no control character belongs in a name search.
const optionsQuery = z.object({
  q: z.string().trim().max(100).refine((q) => !/[\u0000-\u001f\u007f]/.test(q)).default(""),
});
const optionRows = z.array(z.object({ id: z.number().int(), name: z.string() }));

/** GET /api/staff-options?q= → [{ id, name }]: up to 10 active staff by name, for the owner picker. */
export async function staffOptionsResponse(
  params: URLSearchParams,
  { getStaff, store = dbStore }: { getStaff: GetStaff; store?: IntakeStore },
): Promise<Response> {
  if (!(await getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const query = optionsQuery.safeParse({ q: params.get("q") ?? undefined });
  if (!query.success) return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(optionRows.parse(await store.staffOptions(query.data.q)), { headers });
}
