import "server-only";
import { z } from "zod";
import {
  createStudentInputSchema,
  updateUnclaimedStudentInputSchema,
  type CreateStudentResult,
  type UpdateUnclaimedStudentResult,
} from "@/features/students/types/create";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation } from "./pg-errors";
import { like } from "./students";

// Add student and edit an unclaimed student (feature doc 02.2). Any staff member may do both.

type GetStaff = () => Promise<{ userId: number } | null>;

export type NewStudent = {
  name: string;
  email: string;
  createdById: number;
  ownerId: number | null;
  contactChannel: string | null;
  customAction: string | null;
  nextCheck: string | null;
  nextActor: "meetta" | "noOne";
};

export type IntakeStore = {
  /**
   * Inserts the user and its active journey atomically; throws on a taken email. Returns the user
   * id, or null when the owner is not staff (checked in the same statement).
   */
  create(row: NewStudent): Promise<number | null>;
  /** `signedUp` is false only for an unclaimed staff-created row. */
  findByEmail(email: string): Promise<{ id: number; role: string; signedUp: boolean } | null>;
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
    // One statement, so the owner check, the user and its journey commit together or not at all.
    const [row] = await client.$queryRaw<{ id: number }[]>`
      WITH u AS (
        INSERT INTO users (name, email, "emailVerified", role, "createdById")
        SELECT ${s.name}, ${s.email}, false, 'student', ${s.createdById}
        WHERE ${s.ownerId}::int IS NULL OR EXISTS (
          SELECT 1 FROM users WHERE id = ${s.ownerId}::int AND role IN ('admin', 'super_admin'))
        RETURNING id)
      INSERT INTO student_journeys
        (id, student_id, owner_id, custom_action, next_check, contact_channel, next_actor)
      SELECT gen_random_uuid()::text, u.id, ${s.ownerId}, ${s.customAction}, ${s.nextCheck}::date,
        ${s.contactChannel}, ${s.nextActor}::next_actor
      FROM u
      RETURNING student_id AS id`;
    return row?.id ?? null;
  },
  async findByEmail(email) {
    const [row] = await client.$queryRaw<{ id: number; role: string; signedUp: boolean }[]>`
      SELECT id, role::text, ("createdById" IS NULL OR "claimedAt" IS NOT NULL) AS "signedUp"
      FROM users WHERE email = ${email}`;
    return row ?? null;
  },
  async updateUnclaimed({ studentId, name, email }) {
    const rows = await client.$queryRaw<unknown[]>`
      UPDATE users SET name = ${name}, email = ${email}, "updatedAt" = now()
      WHERE id = ${studentId} AND role = 'student'
        AND "createdById" IS NOT NULL AND "claimedAt" IS NULL
      RETURNING id`;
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
      WHERE role IN ('admin', 'super_admin') ${q ? Prisma.sql`AND name ILIKE ${like(q)}` : Prisma.empty}
      ORDER BY name, id LIMIT 10`;
  },
});
const dbStore = sqlStore(db);

export function createIntakeActions({
  getStaff,
  store = dbStore,
  log = (line) => console.info(line),
}: {
  getStaff: GetStaff;
  store?: IntakeStore;
  log?: (line: string) => void;
}) {
  async function createStudent(input: unknown): Promise<CreateStudentResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = createStudentInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { name, email, ownerId, contactChannel, customAction, nextCheck } = parsed.data;
    try {
      const studentId = await store.create({
        name,
        email,
        createdById: staff.userId,
        ownerId: ownerId ?? null,
        contactChannel: contactChannel ?? null,
        customAction,
        nextCheck: nextCheck ?? null,
        nextActor: ownerId != null ? "meetta" : "noOne",
      });
      if (studentId === null) return { ok: false, code: "INVALID" };
      return { ok: true, studentId };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await store.findByEmail(email);
      // Only a student's id is ever returned; a staff email stays anonymous.
      if (existing?.role === "student")
        return { ok: false, code: "STUDENT_EXISTS", studentId: existing.id, signedUp: existing.signedUp };
      return { ok: false, code: "EMAIL_IN_USE" };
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

  return { createStudent, updateUnclaimedStudent };
}

const headers = { "Cache-Control": "no-store" };
// Postgres rejects NUL; no control character belongs in a name search.
const optionsQuery = z.object({
  q: z.string().trim().max(100).refine((q) => !/[\u0000-\u001f\u007f]/.test(q)).default(""),
});
const optionRows = z.array(z.object({ id: z.number().int(), name: z.string() }));

/** GET /api/staff-options?q= → [{ id, name }]: up to 10 staff by name, for the owner picker. */
export async function staffOptionsResponse(
  params: URLSearchParams,
  { getStaff, store = dbStore }: { getStaff: GetStaff; store?: IntakeStore },
): Promise<Response> {
  if (!(await getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const query = optionsQuery.safeParse({ q: params.get("q") ?? undefined });
  if (!query.success) return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(optionRows.parse(await store.staffOptions(query.data.q)), { headers });
}
