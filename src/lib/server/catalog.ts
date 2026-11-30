import "server-only";
import { z } from "zod";
import { db } from "./db";
import type {
  CatalogRoute,
  CatalogUniversity,
  CatalogUniversityRow,
} from "@/features/universities/catalog-schemas";

// Read-only catalog for staff: the same universities, programs and routes mobile reads
// (meetta-v3 server/recommendations/repository.ts). Callers check the role (requireStaff).

/** Raw catalog rows; numeric, bigint and date columns come back as text. */
export type CatalogReader = {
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

const dbReader: CatalogReader = {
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

function byName(a: { name: string }, b: { name: string }) {
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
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

/** Every university with its route badges and program counts, ordered by name. */
export async function listUniversities(
  reader: CatalogReader = dbReader,
): Promise<CatalogUniversityRow[]> {
  const { universities, programs, routes } = await readAll(reader);
  return universities
    .map((university) => {
      const own = programs.filter(
        (program) => program.universityId === university.id,
      );
      return {
        ...universityFacts(university),
        routes: routes
          .filter((route) =>
            own.some((program) => program.routeId === route.id),
          )
          .map((route) => route.id),
        programCount: own.length,
        needsCheckCount: own.filter(needsCheck).length,
        noFieldsCount: own.filter((program) => program.fields.length === 0)
          .length,
      };
    })
    .sort(byName);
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

/** Every route in sort_order (nulls last) with program, university and needs-check counts. */
export async function listRoutes(
  reader: CatalogReader = dbReader,
): Promise<CatalogRoute[]> {
  const [routes, programs] = await Promise.all([
    reader.routes(),
    reader.programs(),
  ]);
  const parsedPrograms = z.array(programSchema).parse(programs);
  return sortRoutes(z.array(routeSchema).parse(routes)).map((route) => {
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
}
