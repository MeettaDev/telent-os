import "server-only";
import { z } from "zod";
import type { OfferingInput } from "@/features/universities/catalog-schemas";
import {
  oneRow,
  programSnapshot,
  storedProgram,
  type RunSql,
} from "./catalog-history";
import { Prisma } from "./generated/prisma/client";
import {
  isDeadlock,
  isForeignKeyViolation,
  isUniqueViolation,
} from "./pg-errors";
import type { Transact } from "./sql";

const sql = Prisma.sql;

// The offering save (17.3, 26.3, 26.4): one university_programs row with its departments and
// fields, in one transaction behind a lock on (university, route, degree). catalog.ts's
// createEditWriter calls saveOffering; the role check is the caller's.

/** 26.3: the university_program_departments row aliased pd is used by a student plan or an employer. */
export const pdLinkInUse = sql`(EXISTS (SELECT 1 FROM university_assignments a
      WHERE a.university_program_department_id = pd.id)
    OR EXISTS (SELECT 1 FROM employer_departments ed
      WHERE ed.university_program_department_id = pd.id))`;

/** Lowercase ASCII words joined by "-": "Yonsei University" → "yonsei-university". */
export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * A new program's id stem from its university, route and a last part (non-Latin parts drop out):
 * the degree for the offering dialog (26.4), the sheet's program name for the import.
 */
export function programIdBase(
  universityName: string,
  routeId: string,
  last: string | null,
): string {
  const base = [universityName, routeId, last ?? ""]
    .map(slug)
    .filter(Boolean)
    .join("-")
    .slice(0, 80)
    .replace(/-$/, "");
  return base || "program";
}

/** 26.4: the English degree words a built offering name uses; an unknown code shows as is. */
const DEGREE_WORDS: Record<string, string> = {
  language: "Language",
  associate: "Associate",
  bachelor: "Bachelor",
  master: "Master",
  phd: "PhD",
};
/** programs.name is varchar(120), counted in characters. */
const PROGRAM_NAME_MAX = 120;

/**
 * 26.4: an offering's programs.name: the route's display name, then " · " and the degree word
 * when set. The route part is cut (by character) so the whole fits programs.name.
 */
export function programDisplayName(
  routeName: string,
  degree: string | null,
): string {
  const suffix = degree ? ` · ${DEGREE_WORDS[degree] ?? degree}` : "";
  const room = PROGRAM_NAME_MAX - [...suffix].length;
  return [...routeName].slice(0, room).join("").trimEnd() + suffix;
}

/** The base, or base-2, base-3, … : the first one nobody has used, retired programs included. */
export function freeProgramId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

export type Saved = { id: string; version: number };
/** 26.3: the save would unlink these departments (A to Z), which a plan or an employer uses. */
type DepartmentsInUse = { departmentsInUse: string[] };
export type ProgramSaveOutcome =
  | Saved
  | DepartmentsInUse
  | "STALE_VERSION"
  | "INVALID"
  | "NOT_FOUND"
  | "DUPLICATE_OFFERING";

/** 26.4: thrown out of the transaction when the save hit an FK; the caller reads in-use links after the rollback. */
class ForeignKeyRefusal extends Error {
  constructor(readonly cause: unknown) {
    super("program save refused by a foreign key");
  }
}

/** The writer's saveProgram input: id null = a new offering. */
export type OfferingSave = {
  id: string | null;
  universityId: bigint;
  expectedVersion: number | null;
  program: OfferingInput;
  userId: number;
};

/** The save statement's answer row. */
const saveAnswer = z.object({
  id: z.string().nullable(),
  version: z.number().int().nullable(),
  /** The row's version in the statement's snapshot; null when the row does not exist. */
  current: z.number().int().nullable(),
  valid: z.boolean(),
  duplicate: z.boolean(),
  inUse: z.array(z.string()),
});

/**
 * One offering save in a fresh transaction, tried at most three times. A department or id taken by
 * a concurrent save (23505), a deadlock (40P01), or an FK refusal with no in-use link removed (a
 * department deleted or renamed meanwhile) rolled the whole transaction back; the retry links to
 * what is there now or picks the next id.
 */
export async function saveOffering(
  run: RunSql,
  transact: Transact,
  { id, universityId, expectedVersion, program: p, userId }: OfferingSave,
): Promise<ProgramSaveOutcome> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await transact((tx) =>
        saveProgramInTx(tx, { id, universityId, expectedVersion, p, userId }),
      );
    } catch (error) {
      if (error instanceof ForeignKeyRefusal) {
        // Backstop: a plan or employer link added after the statement's snapshot made the FK
        // refuse the unlink; the transaction rolled back. Read which removed links are in use.
        const departmentsInUse = oneRow(
          z.object({ inUse: z.array(z.string()) }),
          await run(
            sql`WITH ${inUseSql(id ?? "", p)} SELECT ${inUseNames} AS "inUse"`,
          ),
        ).inUse;
        if (departmentsInUse.length > 0) return { departmentsInUse };
        if (attempt < 2) continue;
        throw error.cause;
      }
      if (attempt < 2 && (isUniqueViolation(error) || isDeadlock(error)))
        continue;
      throw error;
    }
  }
}

/**
 * 26.4: the in-use part of a program save (26.3). Each listed name keeps every department this
 * offering already links under that name, any case; a name it does not link resolves to the
 * exact-case department, else the lowest id, else a new one (existing null). in_use = the
 * offering's links outside that list that a plan or an employer uses.
 */
const inUseSql = (id: string, p: OfferingInput) => sql`listed AS (
      SELECT w.name FROM unnest(${p.departments}::text[]) AS w(name)
    ), resolved AS (
      SELECT w.name, d.id AS existing FROM listed w
        JOIN departments d ON lower(d.name) = lower(w.name)
        JOIN university_program_departments x
          ON x.department_id = d.id AND x.university_program_id = ${id}
      UNION ALL
      SELECT w.name, (SELECT d.id FROM departments d WHERE lower(d.name) = lower(w.name)
          ORDER BY d.name = w.name DESC, d.id LIMIT 1)
      FROM listed w
      WHERE NOT EXISTS (SELECT 1 FROM departments d
        JOIN university_program_departments x
          ON x.department_id = d.id AND x.university_program_id = ${id}
        WHERE lower(d.name) = lower(w.name))
    ), in_use AS (
      SELECT d.name::text AS name FROM university_program_departments pd
        JOIN departments d ON d.id = pd.department_id
      WHERE pd.university_program_id = ${id}
        AND pd.department_id NOT IN (SELECT existing FROM resolved WHERE existing IS NOT NULL)
        AND ${pdLinkInUse}
    )`;
const inUseNames = sql`ARRAY(SELECT name FROM in_use ORDER BY name)`;

/**
 * 26.4: one program save inside a transaction. First a transaction lock on the target university,
 * route and degree (so two saves onto one triple run one after the other, and the second
 * statement's snapshot sees the first's row), with the university and route names; then, for a
 * create, the ids in use; then the save statement.
 */
async function saveProgramInTx(
  tx: RunSql,
  {
    id,
    universityId,
    expectedVersion,
    p,
    userId,
  }: {
    id: string | null;
    universityId: bigint;
    expectedVersion: number | null;
    p: OfferingInput;
    userId: number;
  },
): Promise<ProgramSaveOutcome> {
  const key = ["offering", universityId, p.routeId, p.degree ?? ""].join(":");
  // The route's English name, else its id (= code); the dictionary label is client-only.
  const names = oneRow(
    z.object({ name: z.string().nullable(), routeName: z.string().nullable() }),
    await tx(sql`
      SELECT (SELECT university_name::text FROM universities WHERE id = ${universityId}::bigint) AS name,
        (SELECT COALESCE(NULLIF(btrim(r.name_en), ''), r.id)::text FROM routes r
          WHERE r.id = ${p.routeId}) AS "routeName"
      FROM (SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))) AS l`),
  );
  // An unknown route falls back to its id here; the save then answers INVALID.
  const name = programDisplayName(names.routeName ?? p.routeId, p.degree);
  const row = { universityId, expectedVersion, p, userId, name };
  if (id !== null) return saveProgramRow(tx, { ...row, id, isNew: false });
  if (names.name === null) return "NOT_FOUND";
  const base = programIdBase(names.name, p.routeId, p.degree);
  const taken = z
    .array(z.object({ id: z.string() }))
    .parse(
      await tx(sql`
        SELECT id FROM programs WHERE id LIKE ${base + "%"}
        UNION SELECT id FROM university_programs WHERE id LIKE ${base + "%"}`),
    )
    .map((r) => r.id);
  return saveProgramRow(tx, {
    ...row,
    id: freeProgramId(base, taken),
    isNew: true,
  });
}

/**
 * One statement: checks the route, visa and field codes exist, inserts (programs row + offering at
 * version 1) or updates at expectedVersion, then links departments (by name, any case, creating
 * missing ones) and fields, removing the ones no longer listed, and writes one history row (17.4).
 * Nothing is written unless the offering row is saved, and it is not saved when a department to
 * unlink is used by a plan or an employer (26.3; checked in the statement, the FK as backstop,
 * thrown as ForeignKeyRefusal), or when a create or a move (route or degree changed) lands on a
 * live offering's university, route and degree (26.4, DUPLICATE_OFFERING). The programs name is
 * set on create and rewritten only on a move. A listed name keeps the department the offering
 * already links in that case, so a case-only change is not a removal. 26.5: new department and
 * link ids are random (dep-/upd- + 16 hex), never built from a name, since a department can be
 * renamed while its id stays.
 */
async function saveProgramRow(
  run: RunSql,
  {
    id,
    isNew,
    name,
    universityId,
    expectedVersion,
    p,
    userId,
  }: {
    id: string;
    isNew: boolean;
    /** The built programs.name (26.4): stored on create, and on an edit that moves. */
    name: string;
    universityId: bigint;
    expectedVersion: number | null;
    p: OfferingInput;
    userId: number;
  },
): Promise<ProgramSaveOutcome> {
  const values = sql`${p.routeId}, ${p.visaId}, ${p.degree}, ${p.topikRequirement},
    ${p.minTopik}::numeric, ${p.bankProofKrw}::bigint, ${p.tuitionKrw}::bigint,
    ${p.applicationFeeKrw}::bigint, ${p.deadline}::date, ${p.rounds}, ${p.selection},
    ${p.source}, ${p.note}, ${p.confirmed}, ${p.checkedAt}::date`;
  const columns = sql`route_id, visa_id, degree, topik_requirement, min_topik, bank_proof_krw,
    tuition_krw, application_fee_krw, application_deadline, application_rounds, selection,
    source, note, confirmed, checked_at`;
  // moved: no stored row at this id with this route and degree (true for a create). dup: a move
  // onto another live offering's university, route and degree. Both read the statement's snapshot.
  const guards = sql`moved AS (
      SELECT NOT EXISTS (SELECT 1 FROM university_programs o WHERE o.id = ${id}
        AND o.route_id = ${p.routeId} AND o.degree IS NOT DISTINCT FROM ${p.degree}::text) AS moved
    ), dup AS (
      SELECT EXISTS (SELECT 1 FROM university_programs x
        WHERE x.university_id = ${universityId}::bigint AND x.route_id = ${p.routeId}
          AND x.degree IS NOT DISTINCT FROM ${p.degree}::text AND x.retired_at IS NULL
          AND x.id <> ${id})
        AND (SELECT moved FROM moved) AS taken
    )`;
  const save = isNew
    ? sql`named AS (
        INSERT INTO programs (id, name) SELECT ${id}, ${name} FROM ok WHERE valid AND NOT (SELECT taken FROM dup) RETURNING id
      ), saved AS (
        INSERT INTO university_programs (id, university_id, program_id, ${columns},
          version, updated_by, updated_at)
        SELECT n.id, ${universityId}::bigint, n.id, ${values}, 1, ${userId}::int, now() FROM named n
        RETURNING *
      )`
    : sql`saved AS (
        UPDATE university_programs SET (${columns}) = (${values}),
          version = version + 1, updated_by = ${userId}::int, updated_at = now()
        WHERE id = ${id} AND university_id = ${universityId}::bigint
          AND version = ${expectedVersion}::int AND (SELECT valid FROM ok)
          AND NOT EXISTS (SELECT 1 FROM in_use) AND NOT (SELECT taken FROM dup)
        RETURNING *
      ), named AS (
        UPDATE programs n SET name = ${name} FROM saved s
        WHERE n.id = s.program_id AND (SELECT moved FROM moved)
        RETURNING n.name
      )`;
  // A new program has no before; an edit's before is the row in the statement's snapshot.
  const before = isNew
    ? sql`NULL::jsonb`
    : sql`(SELECT ${programSnapshot("o", storedProgram("o"))} FROM university_programs o WHERE o.id = s.id)`;
  const inUse = inUseSql(id, p);
  // After: the saved row, the name actually stored (new, renamed on a move, else the stored one),
  // the linked departments and the listed fields. CTE reads see the old snapshot, hence built here.
  const after = programSnapshot("s", {
    name: isNew
      ? sql`${name}::text`
      : sql`COALESCE((SELECT name::text FROM named), ${storedProgram("s").name})`,
    departments: sql`ARRAY(SELECT name::text FROM linked_departments ORDER BY 1)`,
    fields: sql`ARRAY(SELECT f.field::text FROM fields f
      WHERE f.field = ANY(${p.fields}::text[]) ORDER BY 1)`,
  });
  let rows: unknown[];
  try {
    rows = await run(sql`
    WITH ${guards}, ok AS (
      SELECT EXISTS (SELECT 1 FROM routes WHERE id = ${p.routeId})
        AND (${p.visaId}::text IS NULL OR EXISTS (SELECT 1 FROM visas WHERE id = ${p.visaId}))
        AND (SELECT count(*) FROM fields WHERE field = ANY(${p.fields}::text[]))
          = cardinality(${p.fields}::text[]) AS valid
    ), ${inUse}, ${save}, wanted AS (
      SELECT * FROM resolved WHERE EXISTS (SELECT 1 FROM saved)
    ), created AS (
      -- 26.5: a random id, not one from the name: a renamed department keeps the id made from its old name.
      INSERT INTO departments (id, name)
      SELECT 'dep-' || left(md5(gen_random_uuid()::text), 16), name
      FROM wanted WHERE existing IS NULL
      RETURNING id, name
    ), linked_departments AS (
      SELECT d.id, d.name FROM wanted w JOIN departments d ON d.id = w.existing
      UNION ALL SELECT id, name FROM created
    ), unlinked AS (
      DELETE FROM university_program_departments
      WHERE university_program_id IN (SELECT id FROM saved)
        AND department_id NOT IN (SELECT id FROM linked_departments)
      RETURNING department_id
    ), linked AS (
      -- 26.5: a random id; only the (offering, department) pair may already be linked.
      INSERT INTO university_program_departments (id, university_program_id, department_id)
      SELECT 'upd-' || left(md5(gen_random_uuid()::text), 16), s.id, d.id
      FROM saved s, linked_departments d
      ON CONFLICT (university_program_id, department_id) DO NOTHING
    ), unfielded AS (
      DELETE FROM university_program_fields
      WHERE university_program_id IN (SELECT id FROM saved)
        AND field_id NOT IN (SELECT id FROM fields WHERE field = ANY(${p.fields}::text[]))
    ), fielded AS (
      INSERT INTO university_program_fields (university_program_id, field_id)
      SELECT s.id, f.id FROM saved s, fields f WHERE f.field = ANY(${p.fields}::text[])
      ON CONFLICT DO NOTHING
    ), history AS (
      -- university_id comes from the program row this statement saved.
      INSERT INTO university_histories (university_id, university_program_id, before, after, changed_by)
      SELECT s.university_id, s.id, ${before}, ${after}, ${userId}::int FROM saved s
    )
    SELECT (SELECT id FROM saved) AS id, (SELECT version FROM saved) AS version,
      (SELECT valid FROM ok) AS valid, (SELECT taken FROM dup) AS duplicate,
      (SELECT version FROM university_programs
        WHERE id = ${id} AND university_id = ${universityId}::bigint) AS current,
      ${inUseNames} AS "inUse"`);
  } catch (error) {
    if (isForeignKeyViolation(error)) throw new ForeignKeyRefusal(error);
    throw error;
  }
  const row = oneRow(saveAnswer, rows);
  if (row.id !== null && row.version !== null)
    return { id: row.id, version: row.version };
  if (!row.valid) return "INVALID";
  if (!isNew && row.current === null) return "NOT_FOUND";
  if (!isNew && row.current !== expectedVersion) return "STALE_VERSION";
  if (row.duplicate) return "DUPLICATE_OFFERING";
  if (row.inUse.length > 0) return { departmentsInUse: row.inUse };
  if (row.current === null) return "NOT_FOUND";
  // A concurrent save bumped the version after this statement's snapshot.
  return "STALE_VERSION";
}
