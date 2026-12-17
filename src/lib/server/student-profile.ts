import "server-only";
import { z } from "zod";
import { contactSchema, saveSubmissionSchema, type SavedUniversity } from "@/shared/onboarding/submission";
import { Prisma } from "./generated/prisma/client";
import { errorCodeToken, isDeadlock, isLockTimeout } from "./pg-errors";
import { dbTransact, type RunSql } from "./sql";
import { isStudentDeactivated } from "./student-active";

// 36.6 Staff profile and onboarding (feature doc 36 "36.6"): staff edit a signed-up student's name and city,
// and write her onboarding answers and saved universities as one new snapshot, under the student's own rules
// (meetta-v3 server/profile and server/onboarding; the validation is the byte copy in src/shared/onboarding).
// Each action is one transaction under the 16.1 lock order (the student's active journeys FOR UPDATE, then
// users), with a 5 s lock wait → BUSY. The target guard (role student, signed up, not deactivated) sits in
// each write statement too. Logs carry ids only, never a name, city, phone or requestId.

const sql = Prisma.sql;
const studentId = z.number().int().positive().max(2147483647);
// onboarding_submissions.id is a Postgres bigint.
const BIGINT_MAX = BigInt("9223372036854775807");
const BIGINT_MIN = -BIGINT_MAX - BigInt(1);

const profileSchema = z.strictObject({
  studentId,
  name: z.string().trim().min(1).max(255),
  city: z.string().trim().min(1).max(120),
});
/** The two staff keys; the rest is the student's body under saveSubmissionSchema.strict() (no writtenBy). */
const staffKeys = z.object({
  studentId,
  baseSubmissionId: z
    .string()
    .refine((id) => /^-?[1-9]\d{0,18}$/.test(id) && BigInt(id) >= BIGINT_MIN && BigInt(id) <= BIGINT_MAX, "bigint")
    .nullable(),
});

export type UpdateStudentProfileInput = z.input<typeof profileSchema>;
export type SaveOnboardingForStudentInput = z.input<typeof staffKeys> & Omit<z.input<typeof saveSubmissionSchema>, "savedUniversities"> & {
  savedUniversities: SavedUniversity[];
};

type Common = "UNAUTHORIZED" | "NOT_FOUND" | "NOT_SIGNED_UP" | "STUDENT_DEACTIVATED" | "BUSY";
export type UpdateStudentProfileResult =
  | { ok: true; name: string; city: string }
  | { ok: false; code: Common | "INVALID" };
export type SaveOnboardingForStudentResult =
  | { ok: true; submissionId: string; replayed: boolean }
  | { ok: false; code: "INVALID"; issues: { path: string; code: string }[] }
  | { ok: false; code: Common | "SAVED_LIMIT" | "SAVED_DUPLICATE" | "SAVED_INVALID" | "ANSWERS_CHANGED" | "REQUEST_REUSED" };

/** The target user under the lock: null when there is no such student (any other role or id). */
export type Target = { signedUp: boolean; deactivated: boolean };
/** onboarding_submissions columns as the student's insert writes them. */
export type SubmissionValues = {
  countryCode: string | null;
  highSchoolGraduationYear: number | null;
  birthYear: number | null;
  goal: string;
  timing: string;
  contactBy: string;
  eduCode: string;
  englishLevel: string | null;
  grade: string | null;
  koreanLevel: string;
  phone: string;
  passport: string;
};
export type NewSubmission = {
  id: string;
  studentId: number;
  staffId: number;
  baseSubmissionId: string | null;
  values: SubmissionValues;
  fieldIds: string[];
  saved: SavedUniversity[];
};
/** A stored snapshot for the replay check: fields as sorted codes, saved pairs in insert order. */
export type StoredSubmission = {
  userId: number;
  writtenBy: number | null;
  values: SubmissionValues;
  fields: string[];
  saved: SavedUniversity[];
};

export type ProfileTx = {
  /** 5 s lock timeout, the student's active journeys FOR UPDATE, then the users row (FOR SHARE or FOR NO KEY UPDATE). */
  lockTarget(studentId: number, usersLock: "share" | "update"): Promise<Target | null>;
  /** The student's profile UPDATE with the whole guard in its WHERE; null when nothing matched. */
  updateProfile(studentId: number, name: string, city: string): Promise<{ name: string; city: string } | null>;
  /** meetta-v3 checkSavedUniversities: every pair has a non-retired program in an active route. */
  savedValid(pairs: SavedUniversity[]): Promise<boolean>;
  /** Catalog ids of these field codes (a missing code is missing from the result). */
  fieldIds(codes: string[]): Promise<string[]>;
  /** Her latest non-empty phone (meetta-v3 loadPhone), "" when none. */
  latestPhone(studentId: number): Promise<string>;
  /** The guarded insert (target, base still her latest, ON CONFLICT DO NOTHING); true when this statement wrote it. */
  insertSubmission(row: NewSubmission): Promise<boolean>;
  submission(id: string): Promise<StoredSubmission | null>;
};
export type ProfileStore = { transact<T>(fn: (tx: ProfileTx) => Promise<T>): Promise<T> };

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  /**
   * After commit, not awaited (a hung Stream call never holds the save): re-reads her name and upserts it to
   * Stream (chat.ts ensureStudentChannel). A rejection is logged by code only.
   */
  refreshChat: (studentId: number) => Promise<unknown>;
  store?: ProfileStore;
  log?: (line: string) => void;
};

type Refused = { ok: false; code: "STUDENT_DEACTIVATED" | "BUSY" };
async function inTx<T>(store: ProfileStore, fn: (tx: ProfileTx) => Promise<T>): Promise<T | Refused> {
  try {
    return await store.transact(fn);
  } catch (error) {
    if (isStudentDeactivated(error)) return { ok: false, code: "STUDENT_DEACTIVATED" };
    if (isLockTimeout(error) || isDeadlock(error)) return { ok: false, code: "BUSY" };
    throw error;
  }
}

const refusal = (target: Target | null) => {
  if (!target) return { ok: false as const, code: "NOT_FOUND" as const };
  if (target.deactivated) return { ok: false as const, code: "STUDENT_DEACTIVATED" as const };
  if (!target.signedUp) return { ok: false as const, code: "NOT_SIGNED_UP" as const };
  return null;
};

// --- Profile ------------------------------------------------------------------------------------

/** Name and city of a signed-up student; last write wins, as for her own edit. */
export async function updateStudentProfile(raw: unknown, deps: Deps): Promise<UpdateStudentProfileResult> {
  const { getStaff, refreshChat, store = dbProfileStore, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const { studentId: sid, name, city } = parsed.data;
  const done = await inTx(store, async (tx): Promise<UpdateStudentProfileResult> => {
    const refused = refusal(await tx.lockTarget(sid, "update"));
    if (refused) return refused;
    const row = await tx.updateProfile(sid, name, city);
    return row ? { ok: true, ...row } : { ok: false, code: "NOT_FOUND" };
  });
  if (!done.ok) return done;
  log(`update_profile_for_student student=${sid} by=${staff.userId}`);
  const chatFailed = (error: unknown) => log(`update_profile_for_student.chat_failed student=${sid} code=${errorCodeToken(error)}`);
  try {
    refreshChat(sid).catch(chatFailed);
  } catch (error) {
    chatFailed(error);
  }
  return done;
}

// --- Onboarding ---------------------------------------------------------------------------------

/** meetta-v3 server/onboarding/submission-id.ts: a stable negative id from studentId:requestId. */
export async function submissionId(userId: number, requestId: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}:${requestId}`));
  const hex = Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return String(-BigInt(`0x${hex.slice(0, 15)}`) - BigInt(1));
}

const SAVED_CODES = { saved_limit: "SAVED_LIMIT", saved_duplicate: "SAVED_DUPLICATE" } as const;
const issuesOf = (error: z.ZodError) => error.issues.map((i) => ({ path: i.path.map(String).join("."), code: i.code }));

type Parsed = z.output<typeof staffKeys> & z.output<typeof saveSubmissionSchema>;
function parseOnboarding(raw: unknown): { ok: true; data: Parsed } | Exclude<SaveOnboardingForStudentResult, { ok: true }> {
  const keys = staffKeys.safeParse(raw);
  if (!keys.success) return { ok: false, code: "INVALID", issues: issuesOf(keys.error) };
  const rest = Object.fromEntries(Object.entries(Object(raw)).filter(([key]) => key !== "studentId" && key !== "baseSubmissionId"));
  const body = saveSubmissionSchema.strict().safeParse(rest);
  if (body.success) return { ok: true, data: { ...keys.data, ...body.data } };
  // The student's handler: saved-university problems get their own codes.
  const saved = body.error.issues.find(({ path }) => path[0] === "savedUniversities");
  if (saved) return { ok: false, code: saved.message in SAVED_CODES ? SAVED_CODES[saved.message as keyof typeof SAVED_CODES] : "SAVED_INVALID" };
  return { ok: false, code: "INVALID", issues: issuesOf(body.error) };
}

/** The columns the student's createSubmissionQuery writes for this body. */
function valuesOf(input: Parsed, phone: string): SubmissionValues {
  const { answers: a, contact: c } = input;
  return {
    countryCode: input.countryCode,
    highSchoolGraduationYear: input.highSchoolGraduationYear,
    birthYear: a.birth ? Number(a.birth) : null,
    goal: a.goal,
    timing: a.when,
    contactBy: c.contactBy,
    eduCode: a.edu,
    englishLevel: a.eng || null,
    grade: a.grade || null,
    koreanLevel: a.topik,
    phone,
    passport: c.passport,
  };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const VALUE_KEYS = [
  "countryCode", "highSchoolGraduationYear", "birthYear", "goal", "timing", "contactBy",
  "eduCode", "englishLevel", "grade", "koreanLevel", "phone", "passport",
] as const satisfies readonly (keyof SubmissionValues)[];
/** A retry is a replay only for the same student, author and content; anything else reused the key. */
function isReplay(stored: StoredSubmission, row: Pick<NewSubmission, "studentId" | "staffId" | "values" | "saved">, fieldCodes: string[]) {
  return (
    stored.userId === row.studentId &&
    stored.writtenBy === row.staffId &&
    VALUE_KEYS.every((key) => stored.values[key] === row.values[key]) &&
    sameJson([...stored.fields].sort(), [...fieldCodes].sort()) &&
    sameJson(stored.saved, row.saved)
  );
}

/** One new snapshot for a signed-up student, built on the latest she had when the dialog opened. */
export async function saveOnboardingForStudent(raw: unknown, deps: Deps): Promise<SaveOnboardingForStudentResult> {
  const { getStaff, store = dbProfileStore, log = console.info } = deps;
  const staff = await getStaff();
  if (!staff) return { ok: false, code: "UNAUTHORIZED" };
  const parsed = parseOnboarding(raw);
  if (!parsed.ok) return parsed;
  const input = parsed.data;
  const id = await submissionId(input.studentId, input.requestId);
  const done = await inTx(store, async (tx): Promise<SaveOnboardingForStudentResult> => {
    // The users row FOR NO KEY UPDATE (edge-cases 1): two staff saves on one base run one after the other, and
    // the second sees the first as her latest (ANSWERS_CHANGED), also for a student with no active journey.
    const refused = refusal(await tx.lockTarget(input.studentId, "update"));
    if (refused) return refused;
    // An empty phone keeps hers (edge-cases N1): the latest non-empty phone, as her profile reads it, and only
    // when it still passes her phone rule (security 1), else "".
    const carried = async () => contactSchema.shape.phone.safeParse(await tx.latestPhone(input.studentId)).data ?? "";
    const phone = input.contact.phone || (await carried());
    const fields = input.answers.field;
    const replayOf = (stored: StoredSubmission): SaveOnboardingForStudentResult =>
      isReplay(stored, { studentId: input.studentId, staffId: staff.userId, values: valuesOf(input, phone), saved: input.savedUniversities }, fields)
        ? { ok: true, submissionId: id, replayed: true }
        : { ok: false, code: "REQUEST_REUSED" };
    // A retry first (review 4): a committed save replays even if a pair was retired since.
    const existing = await tx.submission(id);
    if (existing) return replayOf(existing);
    if (input.savedUniversities.length && !(await tx.savedValid(input.savedUniversities))) return { ok: false, code: "SAVED_INVALID" };
    const fieldIds = await tx.fieldIds(fields);
    if (fieldIds.length !== fields.length) throw new Error("Onboarding field catalog is incomplete");
    const row: NewSubmission = {
      id,
      studentId: input.studentId,
      staffId: staff.userId,
      baseSubmissionId: input.baseSubmissionId,
      values: valuesOf(input, phone),
      fieldIds,
      saved: input.savedUniversities,
    };
    if (await tx.insertSubmission(row)) return { ok: true, submissionId: id, replayed: false };
    // Not written: a concurrent ON CONFLICT left the row (a statement after it sees that commit), or the base moved.
    const stored = await tx.submission(id);
    return stored ? replayOf(stored) : { ok: false, code: "ANSWERS_CHANGED" };
  });
  if (!done.ok) return done;
  log(`save_onboarding_for_student student=${input.studentId} by=${staff.userId} ${done.replayed ? "replayed" : "submission"}=${id}`);
  return done;
}

// --- SQL ----------------------------------------------------------------------------------------

/** The target guard every write statement repeats (security B1): a signed-up, active student. */
const SIGNED_UP_STUDENT = (u: string) => {
  const t = Prisma.raw(u);
  return sql`${t}.role = 'student' AND (${t}."createdById" IS NULL OR ${t}."claimedAt" IS NOT NULL) AND ${t}."deactivatedAt" IS NULL`;
};
const pairsIn = (pairs: SavedUniversity[]) => Prisma.join(pairs.map((p) => sql`(${p.universityId}, ${p.routeId})`));

const storedRow = z.object({
  userId: z.number(),
  writtenBy: z.number().nullable(),
  countryCode: z.string().nullable(),
  highSchoolGraduationYear: z.number().nullable(),
  birthYear: z.number().nullable(),
  goal: z.string(),
  timing: z.string(),
  contactBy: z.string(),
  eduCode: z.string(),
  englishLevel: z.string().nullable(),
  grade: z.string().nullable(),
  koreanLevel: z.string(),
  phone: z.string(),
  passport: z.string(),
  fields: z.array(z.string()),
  saved: z.array(z.object({ universityId: z.string(), routeId: z.string() })),
});

export function sqlProfileTx(run: RunSql): ProfileTx {
  return {
    async lockTarget(sid, usersLock) {
      // A lock we can't get in 5 s fails the transaction (BUSY) instead of hanging.
      await run(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
      await run(sql`SELECT id FROM student_journeys WHERE student_id = ${sid}::int AND status = 'active' ORDER BY id FOR UPDATE`);
      const lock = usersLock === "update" ? sql`FOR NO KEY UPDATE` : sql`FOR SHARE`;
      const [row] = await run(sql`
        SELECT ("createdById" IS NULL OR "claimedAt" IS NOT NULL) AS "signedUp", "deactivatedAt" IS NOT NULL AS deactivated
        FROM users WHERE id = ${sid}::int AND role = 'student' ${lock}`);
      return row ? z.object({ signedUp: z.boolean(), deactivated: z.boolean() }).parse(row) : null;
    },
    async updateProfile(sid, name, city) {
      // meetta-v3 saveProfile; a non-object profile (never written by the app) starts from {}.
      const [row] = await run(sql`
        UPDATE users u SET name = ${name},
          profile = (CASE WHEN jsonb_typeof(u.profile) = 'object' THEN u.profile ELSE '{}'::jsonb END)
            || jsonb_build_object('city', ${city}::text),
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE u.id = ${sid}::int AND ${SIGNED_UP_STUDENT("u")}
        RETURNING u.name::text AS name, u.profile->>'city' AS city`);
      return row ? z.object({ name: z.string(), city: z.string() }).parse(row) : null;
    },
    async savedValid(pairs) {
      const rows = await run(sql`
        SELECT DISTINCT p.university_id, p.route_id
        FROM university_programs p JOIN routes r ON r.id = p.route_id AND r.active
        WHERE p.retired_at IS NULL AND (p.university_id::text, p.route_id) IN (${pairsIn(pairs)})`);
      return rows.length === new Set(pairs.map((pair) => pair.universityId)).size;
    },
    async fieldIds(codes) {
      const rows = await run(sql`SELECT id::text AS id FROM fields WHERE field IN (${Prisma.join(codes)})`);
      return z.array(z.object({ id: z.string() })).parse(rows).map((r) => r.id);
    },
    async latestPhone(sid) {
      const [row] = await run(sql`
        SELECT phone::text AS phone FROM onboarding_submissions WHERE user_id = ${sid}::int AND phone <> ''
        ORDER BY created_at DESC, id DESC LIMIT 1`);
      return row ? z.object({ phone: z.string() }).parse(row).phone : "";
    },
    async insertSubmission(r) {
      const [row] = await run(insertSubmissionQuery(r));
      return z.object({ inserted: z.boolean() }).parse(row).inserted;
    },
    async submission(id) {
      const [row] = await run(sql`
        SELECT s.user_id AS "userId", s.written_by AS "writtenBy", s.country_code::text AS "countryCode",
          s.high_school_graduation_year::int AS "highSchoolGraduationYear", s.birth_year::int AS "birthYear",
          s.goal::text AS goal, s.timing::text AS timing, s.contact_by::text AS "contactBy", s.edu_code::text AS "eduCode",
          s.english_level::text AS "englishLevel", s.grade::text AS grade, s.korean_level::text AS "koreanLevel",
          s.phone::text AS phone, s.passport::text AS passport,
          ARRAY(SELECT f.field::text FROM field_submissions fs JOIN fields f ON f.id = fs.field_id
            WHERE fs.submission_id = s.id ORDER BY f.field) AS fields,
          COALESCE((SELECT json_agg(json_build_object('universityId', us.university_id::text, 'routeId', us.route_id) ORDER BY us.id)
            FROM university_submissions us WHERE us.submission_id = s.id), '[]') AS saved
        FROM onboarding_submissions s WHERE s.id = ${id}::bigint`);
      if (!row) return null;
      const { userId, writtenBy, fields, saved, ...values } = storedRow.parse(row);
      return { userId, writtenBy, fields, saved, values };
    },
  };
}

/**
 * meetta-v3 createSubmissionQuery for staff: the insert selects from the target users row (signed-up active
 * student) and runs only while `baseSubmissionId` is still her latest (created_at DESC, id DESC); written_by is
 * the staff member and created_at is clock_timestamp() (edge-cases N2). Fields, saved universities and the
 * journey (created when she has none, a closed one never reopened) follow only a fresh insert.
 */
export function insertSubmissionQuery(r: NewSubmission) {
  const v = r.values;
  return sql`
    WITH inserted AS (
      INSERT INTO onboarding_submissions
        (id, user_id, birth_year, goal, timing, contact_by, edu_code, english_level, grade, korean_level, phone,
         passport, country_code, high_school_graduation_year, written_by, created_at)
      SELECT ${r.id}::bigint, u.id, ${v.birthYear}::int, ${v.goal}, ${v.timing}, ${v.contactBy}, ${v.eduCode}::edu_code,
        ${v.englishLevel}::text, ${v.grade}::text, ${v.koreanLevel}, ${v.phone}, ${v.passport}::passport, ${v.countryCode}::text,
        ${v.highSchoolGraduationYear}::int, ${r.staffId}::int, clock_timestamp()
      FROM users u
      WHERE u.id = ${r.studentId}::int AND ${SIGNED_UP_STUDENT("u")}
        AND (SELECT s.id FROM onboarding_submissions s WHERE s.user_id = u.id
          ORDER BY s.created_at DESC, s.id DESC LIMIT 1) IS NOT DISTINCT FROM ${r.baseSubmissionId}::bigint
      ON CONFLICT (id) DO NOTHING RETURNING id
    ), inserted_fields AS (
      INSERT INTO field_submissions (submission_id, field_id)
      SELECT inserted.id, selected.field_id FROM inserted
      CROSS JOIN (VALUES ${Prisma.join(r.fieldIds.map((fid) => sql`(${fid}::bigint)`))}) AS selected(field_id)
      RETURNING submission_id
    ), journey AS (
      INSERT INTO student_journeys (id, student_id)
      SELECT gen_random_uuid()::text, u.id FROM users u
      WHERE u.id = ${r.studentId}::int AND u.role = 'student' AND EXISTS (SELECT 1 FROM inserted)
        AND NOT EXISTS (SELECT 1 FROM student_journeys j WHERE j.student_id = u.id)
      ON CONFLICT (student_id) WHERE status = 'active' DO NOTHING
      RETURNING id
    )${savedUniversitiesInsert(r.saved)}
    SELECT EXISTS (SELECT 1 FROM inserted) AS inserted`;
}

// meetta-v3 savedUniversitiesInsert: a pair retired between the check and this insert is dropped silently.
function savedUniversitiesInsert(saved: SavedUniversity[]) {
  if (!saved.length) return Prisma.empty;
  return sql`, inserted_universities AS (
      INSERT INTO university_submissions (submission_id, university_id, route_id)
      SELECT inserted.id, selected.university_id, selected.route_id FROM inserted
      CROSS JOIN (VALUES ${Prisma.join(
        saved.map((pair, index) => sql`(${pair.universityId}::bigint, ${pair.routeId}::text, ${index}::int)`),
      )}) AS selected(university_id, route_id, position)
      WHERE EXISTS (
        SELECT 1 FROM university_programs p JOIN routes r ON r.id = p.route_id AND r.active
        WHERE p.university_id = selected.university_id AND p.route_id = selected.route_id AND p.retired_at IS NULL
      )
      ORDER BY selected.position
      RETURNING submission_id
    )`;
}

export const dbProfileStore: ProfileStore = {
  transact: (fn) => dbTransact((run) => fn(sqlProfileTx(run))),
};
