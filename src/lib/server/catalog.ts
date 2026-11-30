import "server-only";
import { z } from "zod";
import {
  catalogUniversityRowSchema,
  type CatalogRoutePage,
  type CatalogUniversity,
  type CatalogUniversityPage,
  type RouteListQuery,
  type UniversityFilter,
  type UniversityListQuery,
} from "@/features/universities/catalog-schemas";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";

const sql = Prisma.sql;
type Sql = Prisma.Sql;

// Read-only catalog for staff: the same universities, programs and routes mobile reads
// (meetta-v3 server/recommendations/repository.ts). Callers check the role (requireStaff).

/** Raw catalog rows; numeric, bigint and date columns come back as text. */
export type CatalogReader = {
  /** Runs the university list's page query (built by listUniversities). */
  universityRows(query: Sql): Promise<unknown[]>;
  /** Runs the university list's total and chip-count query. */
  universityCounts(query: Sql): Promise<unknown[]>;
  universities(id?: bigint): Promise<unknown[]>;
  programs(universityId?: bigint): Promise<unknown[]>;
  routes(): Promise<unknown[]>;
};

// numeric/bigint as text; null stays null (a missing amount is not 0).
const amount = z
  .string()
  .nullable()
  .transform((value) => (value === null ? null : Number(value)));
const plainDate = z.iso.date().nullable();

const universitySchema = z.object({
  id: z.string(),
  name: z.string(),
  nameKo: z.string().nullable(),
  city: z.string().nullable(),
  region: z.enum(["capital", "regional"]).nullable(),
  ownership: z.enum(["public", "private"]).nullable(),
  regionalVisa: z.boolean().nullable(),
});
const programSchema = z.object({
  id: z.string(),
  universityId: z.string(),
  routeId: z.string().nullable(),
  degree: z.string().nullable(),
  departments: z.array(z.string()),
  fields: z.array(z.string()),
  topikRequirement: z.string().nullable(),
  minTopik: amount,
  bankProofKrw: amount,
  deadline: plainDate,
  rounds: z.string().nullable(),
  confirmed: z.boolean().nullable(),
  checkedAt: plainDate,
  source: z.string().nullable(),
  note: z.string().nullable(),
});
const routeSchema = z.object({
  id: z.string(),
  active: z.boolean(),
  educationLevels: z.array(z.string()).nullable(),
  minTopik: amount,
  bankProofRegionalKrw: amount,
  bankProofCapitalKrw: amount,
  sortOrder: z.number().int().nullable(),
});

type University = z.infer<typeof universitySchema>;
type Program = z.infer<typeof programSchema>;
type Route = z.infer<typeof routeSchema>;

const countsSchema = z.object({
  all: z.number().int(),
  needsCheck: z.number().int(),
  noFields: z.number().int(),
  total: z.number().int(),
});
const universityListRowSchema = catalogUniversityRowSchema.extend({
  regionalVisa: z.boolean().nullable(),
});

const dbReader: CatalogReader = {
  universityRows: (query) => db.$queryRaw<unknown[]>(query),
  universityCounts: (query) => db.$queryRaw<unknown[]>(query),
  universities: (id) => db.$queryRaw<unknown[]>`
    SELECT u.id::text, u.university_name::text AS name, u.name_ko AS "nameKo", u.city, u.region,
      u.ownership, u.regional_visa_university AS "regionalVisa"
    FROM universities u
    WHERE ${id ?? null}::bigint IS NULL OR u.id = ${id ?? null}::bigint`,
  programs: (universityId) => db.$queryRaw<unknown[]>`
    SELECT p.id, p.university_id::text AS "universityId", p.route_id AS "routeId", p.degree,
      ARRAY(SELECT d.name::text FROM university_program_departments pd
        JOIN departments d ON d.id = pd.department_id WHERE pd.university_program_id = p.id
        ORDER BY d.name) AS departments,
      ARRAY(SELECT f.field::text FROM university_program_fields pf
        JOIN fields f ON f.id = pf.field_id WHERE pf.university_program_id = p.id
        ORDER BY f.field) AS fields,
      p.topik_requirement AS "topikRequirement", p.min_topik::text AS "minTopik",
      p.bank_proof_krw::text AS "bankProofKrw", p.application_deadline::text AS deadline,
      p.application_rounds AS rounds, p.confirmed, p.checked_at::text AS "checkedAt", p.source, p.note
    FROM university_programs p
    WHERE ${universityId ?? null}::bigint IS NULL OR p.university_id = ${universityId ?? null}::bigint`,
  routes: () => db.$queryRaw<unknown[]>`
    SELECT r.id, r.active, r.education_levels AS "educationLevels",
      r.min_topik::text AS "minTopik", r.bank_proof_regional_krw::text AS "bankProofRegionalKrw",
      r.bank_proof_capital_krw::text AS "bankProofCapitalKrw", r.sort_order AS "sortOrder"
    FROM routes r`,
};

const MAX_BIGINT = BigInt("9223372036854775807");

/** A positive Postgres bigint id, or null for anything else. */
function parseId(id: string): bigint | null {
  if (!/^[1-9]\d{0,18}$/.test(id)) return null;
  const value = BigInt(id);
  return value <= MAX_BIGINT ? value : null;
}

/** Routes by sort_order, nulls last, then id. */
function sortRoutes(routes: Route[]) {
  return [...routes].sort(
    (a, b) =>
      (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
      a.id.localeCompare(b.id),
  );
}

/** Degree A to Z, programs without one last. */
function byDegree(a: string | null, b: string | null) {
  return a === null || b === null
    ? Number(a === null) - Number(b === null)
    : a.localeCompare(b);
}

const needsCheck = (program: Program) => program.confirmed !== true;

function universityFacts(row: University) {
  return {
    id: row.id,
    name: row.name,
    nameKo: row.nameKo,
    city: row.city,
    region: row.region,
    regionalVisa: row.regionalVisa === true,
  };
}

async function readAll(reader: CatalogReader, universityId?: bigint) {
  const [universities, programs, routes] = await Promise.all([
    reader.universities(universityId),
    reader.programs(universityId),
    reader.routes(),
  ]);
  return {
    universities: z.array(universitySchema).parse(universities),
    programs: z.array(programSchema).parse(programs),
    routes: sortRoutes(z.array(routeSchema).parse(routes)),
  };
}

// One row per university with its route ids and program counts; search and filter run on it.
const universityStats = sql`
  WITH stats AS (
    SELECT u.id::text AS id, u.university_name::text AS name, u.name_ko AS "nameKo", u.city,
      u.region, u.regional_visa_university AS "regionalVisa",
      ARRAY(SELECT r.id FROM routes r WHERE EXISTS (
          SELECT 1 FROM university_programs rp WHERE rp.university_id = u.id AND rp.route_id = r.id)
        ORDER BY r.sort_order NULLS LAST, r.id) AS routes,
      (SELECT count(*)::int FROM university_programs p WHERE p.university_id = u.id) AS "programCount",
      (SELECT count(*)::int FROM university_programs p
        WHERE p.university_id = u.id AND p.confirmed IS NOT TRUE) AS "needsCheckCount",
      (SELECT count(*)::int FROM university_programs p WHERE p.university_id = u.id
        AND NOT EXISTS (SELECT 1 FROM university_program_fields pf WHERE pf.university_program_id = p.id))
        AS "noFieldsCount"
    FROM universities u
  )`;

const filters: Record<UniversityFilter, Sql> = {
  all: sql`TRUE`,
  needsCheck: sql`"needsCheckCount" > 0`,
  noFields: sql`"noFieldsCount" > 0`,
};

/** The filter, plus a case-insensitive match on English name, Korean name or city. */
function universityWhere(query: UniversityListQuery): Sql {
  const filter = filters[query.filter];
  const search = query.q.normalize("NFC").trim();
  if (!search) return filter;
  // ILIKE's escape character is a backslash; the typed text matches literally.
  const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`(${filter}) AND (name ILIKE ${pattern} OR "nameKo" ILIKE ${pattern} OR city ILIKE ${pattern})`;
}

/** One page of universities by name, the total matching the search and filter, and chip counts. */
export async function listUniversities(
  query: UniversityListQuery,
  reader: CatalogReader = dbReader,
): Promise<CatalogUniversityPage> {
  const where = universityWhere(query);
  const offset = (query.page - 1) * query.pageSize;
  const [rows, counts] = await Promise.all([
    reader.universityRows(
      sql`${universityStats} SELECT * FROM stats WHERE ${where} ORDER BY lower(name), id::bigint LIMIT ${query.pageSize} OFFSET ${offset}`,
    ),
    reader.universityCounts(
      sql`${universityStats} SELECT count(*)::int AS "all", count(*) FILTER (WHERE "needsCheckCount" > 0)::int AS "needsCheck", count(*) FILTER (WHERE "noFieldsCount" > 0)::int AS "noFields", count(*) FILTER (WHERE ${where})::int AS total FROM stats`,
    ),
  ]);
  const { total, ...chips } = countsSchema.parse(
    z.array(z.unknown()).length(1).parse(counts)[0],
  );
  return {
    rows: z
      .array(universityListRowSchema)
      .parse(rows)
      .map((row) => ({ ...row, regionalVisa: row.regionalVisa === true })),
    total,
    page: query.page,
    pageSize: query.pageSize,
    counts: chips,
  };
}

/** One university with its programs; null for a bad or unknown id. */
export async function getUniversity(
  id: string,
  reader: CatalogReader = dbReader,
): Promise<CatalogUniversity | null> {
  const universityId = parseId(id);
  if (universityId === null) return null;
  const { universities, programs, routes } = await readAll(
    reader,
    universityId,
  );
  const university = universities[0];
  if (!university) return null;

  const routeIndex = (routeId: string | null) => {
    const index = routes.findIndex((route) => route.id === routeId);
    return index === -1 ? Infinity : index;
  };
  const ordered = programs
    .filter((program) => program.universityId === university.id)
    .sort(
      (a, b) =>
        routeIndex(a.routeId) - routeIndex(b.routeId) ||
        byDegree(a.degree, b.degree) ||
        a.id.localeCompare(b.id),
    );
  return {
    ...universityFacts(university),
    ownership: university.ownership,
    programs: ordered.map((program) => ({
      id: program.id,
      routeId: program.routeId,
      degree: program.degree,
      departments: program.departments,
      fields: program.fields,
      topikRequirement: program.topikRequirement,
      minTopik: program.minTopik,
      bankProofKrw: program.bankProofKrw,
      routeBankProofKrw:
        routes.find((route) => route.id === program.routeId)
          ?.bankProofRegionalKrw ?? null,
      deadline: program.deadline,
      rounds: program.rounds,
      confirmed: program.confirmed === true,
      checkedAt: program.checkedAt,
      source: program.source,
      note: program.note,
    })),
  };
}

/** One page of routes in sort_order (nulls last) with program, university and needs-check counts. */
export async function listRoutes(
  query: RouteListQuery,
  reader: CatalogReader = dbReader,
): Promise<CatalogRoutePage> {
  const [routes, programs] = await Promise.all([
    reader.routes(),
    reader.programs(),
  ]);
  const parsedPrograms = z.array(programSchema).parse(programs);
  // shortcut: under ten routes, so all are counted and the page is sliced here, not in SQL.
  const all = sortRoutes(z.array(routeSchema).parse(routes)).map((route) => {
    const own = parsedPrograms.filter(
      (program) => program.routeId === route.id,
    );
    return {
      id: route.id,
      active: route.active,
      educationLevels: route.educationLevels ?? [],
      minTopik: route.minTopik,
      bankProofRegionalKrw: route.bankProofRegionalKrw,
      bankProofCapitalKrw: route.bankProofCapitalKrw,
      programCount: own.length,
      universityCount: new Set(own.map((program) => program.universityId)).size,
      needsCheckCount: own.filter(needsCheck).length,
    };
  });
  const start = (query.page - 1) * query.pageSize;
  return {
    rows: all.slice(start, start + query.pageSize),
    total: all.length,
    page: query.page,
    pageSize: query.pageSize,
  };
}
