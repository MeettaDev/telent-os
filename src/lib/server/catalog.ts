import "server-only";
import { z } from "zod";
import {
  catalogUniversityRowSchema,
  retireProgramInputSchema,
  saveProgramInputSchema,
  saveUniversityInputSchema,
  type RetireProgramInput,
  type RetireProgramResult,
  type SaveProgramInput,
  type SaveProgramResult,
  type SaveUniversityInput,
  type SaveUniversityResult,
  type UniversityFields,
  previewInputSchema,
  saveCurrencyRateInputSchema,
  saveRouteSettingsInputSchema,
  createRouteInputSchema,
  type CreateRouteInput,
  type CreateRouteResult,
  type RouteNames,
  type CoverageWarning,
  type PreviewInput,
  type PreviewResult,
  type SaveCurrencyRateInput,
  type SaveCurrencyRateResult,
  type SaveRouteSettingsInput,
  type SaveRouteSettingsResult,
  type routeDraftSchema,
  type CatalogProgram,
  type CatalogProgramPage,
  type CatalogRoutePage,
  type CatalogUniversity,
  type CatalogUniversityPage,
  type CatalogVerified,
  PAGE_FIELDS,
  pageFieldMap,
  pageValueSchema,
  type CurrencyRate,
  type ProgramFilter,
  type ProgramListQuery,
  type RouteListQuery,
  type RouteSettings,
  type UniversityFilter,
  type UniversityListQuery,
  visaSchema,
  programRefSchema,
} from "@/features/universities/catalog-schemas";
import { educationOptions, goalCodes } from "@/shared/matching/answer-codes";
import { matchRoutes, type Catalog } from "@/shared/matching/matching";
import {
  oneRow,
  parseId,
  programSnapshot,
  runDb,
  storedProgram,
  universitySnapshot,
  type RunSql,
} from "./catalog-history";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { isCheckViolation, isUniqueViolation } from "./pg-errors";
import {
  pdLinkInUse,
  saveOffering,
  type OfferingSave,
  type ProgramSaveOutcome,
  type Saved,
} from "./offerings";
import { dbTransact, type Transact } from "./sql";
import { CAMPUS_PHOTO_KEY_PATTERN, campusPhotoUrl } from "./content-images";
import type { PhotoUrl } from "./university-photos";

const sql = Prisma.sql;
type Sql = Prisma.Sql;

// The catalog for staff: the same universities, programs and routes mobile reads
// (meetta-v3 server/recommendations/repository.ts). Reads leave the role check to callers;
// the 17.2 writes run only through createRouteSettingsActions, which checks it first.

/** Raw catalog rows; numeric, bigint and date columns come back as text. */
export type CatalogReader = {
  /** Runs the university list's page query (built by listUniversities). */
  universityRows(query: Sql): Promise<unknown[]>;
  /** Runs the university list's total and chip-count query. */
  universityCounts(query: Sql): Promise<unknown[]>;
  universities(id?: bigint): Promise<unknown[]>;
  programs(universityId?: bigint): Promise<unknown[]>;
  routes(): Promise<unknown[]>;
  visas(): Promise<unknown[]>;
  /** Students who saved the university: one row per student and route, newest first. */
  students(universityId: bigint, limit: number): Promise<unknown[]>;
};

// numeric/bigint as text; null stays null (a missing amount is not 0).
const amount = z
  .string()
  .nullable()
  .transform((value) => (value === null ? null : Number(value)));
const plainDate = z.iso.date().nullable();
const isoOrNull = z
  .date()
  .nullable()
  .transform((date) => date?.toISOString() ?? null);
const edited = {
  version: z.number().int(),
  updatedAt: isoOrNull,
  updatedByName: z.string().nullable(),
};

const universitySchema = z.object({
  id: z.string(),
  name: z.string(),
  nameKo: z.string().nullable(),
  city: z.string().nullable(),
  region: z.enum(["capital", "regional"]).nullable(),
  ownership: z.enum(["public", "private"]).nullable(),
  regionalVisa: z.boolean().nullable(),
  ...edited,
  ...pageFieldMap(pageValueSchema),
  photoKey: z.string().nullable(),
  photoUpdatedAt: isoOrNull,
  photoUpdatedByName: z.string().nullable(),
});
const programSchema = z.object({
  id: z.string(),
  universityId: z.string(),
  name: z.string(),
  routeId: z.string().nullable(),
  visaId: z.string().nullable(),
  degree: z.string().nullable(),
  departments: z.array(z.string()),
  departmentsInUse: z.array(z.string()),
  fields: z.array(z.string()),
  topikRequirement: z.string().nullable(),
  minTopik: amount,
  bankProofKrw: amount,
  tuitionKrw: amount,
  applicationFeeKrw: amount,
  deadline: plainDate,
  rounds: z.string().nullable(),
  selection: z.string().nullable(),
  confirmed: z.boolean().nullable(),
  checkedAt: plainDate,
  source: z.string().nullable(),
  note: z.string().nullable(),
  retiredAt: isoOrNull,
  ...edited,
  length: z.string().nullable(),
  seats: z.number().int().nullable(),
  studentCount: z.number().int(),
});
const studentSchema = z.object({
  userId: z.number().int(),
  name: z.string(),
  routeId: z.string().nullable(),
  savedAt: z.date(),
});
const routeSchema = z.object({
  id: z.string(),
  /** routes.program_type text; null = no program (26.1). */
  programType: z.string().nullable(),
  /** 26.1: the route's program as SQL builds it (programOf); null = no program. */
  program: programRefSchema,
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
const universityListRowSchema = catalogUniversityRowSchema
  .omit({ photoUrl: true })
  .extend({
    regionalVisa: z.boolean().nullable(),
    photoKey: z.string().nullable(),
  });

/** The route's program from a LEFT JOIN program_types p, or NULL. */
export const programOf = sql`CASE WHEN p.id IS NULL THEN NULL
  ELSE json_build_object('id', p.id, 'nameEn', p.name_en, 'nameMm', p.name_mm) END`;

/** The university page and Programs page rows: one university's programs, or every one (no id). */
const programRowsSql = (universityId?: bigint) => sql`
  SELECT p.id, p.university_id::text AS "universityId", n.name::text AS name,
    p.route_id AS "routeId", p.visa_id AS "visaId", p.degree,
    ARRAY(SELECT d.name::text FROM university_program_departments pd
      JOIN departments d ON d.id = pd.department_id WHERE pd.university_program_id = p.id
      ORDER BY d.name) AS departments,
    -- 26.3: links a plan or an employer uses; the save refuses to remove them.
    ARRAY(SELECT d.name::text FROM university_program_departments pd
      JOIN departments d ON d.id = pd.department_id WHERE pd.university_program_id = p.id
        AND ${pdLinkInUse}
      ORDER BY d.name) AS "departmentsInUse",
    ARRAY(SELECT f.field::text FROM university_program_fields pf
      JOIN fields f ON f.id = pf.field_id WHERE pf.university_program_id = p.id
      ORDER BY f.field) AS fields,
    p.topik_requirement AS "topikRequirement", p.min_topik::text AS "minTopik",
    p.bank_proof_krw::text AS "bankProofKrw", p.tuition_krw::text AS "tuitionKrw",
    p.application_fee_krw::text AS "applicationFeeKrw", p.application_deadline::text AS deadline,
    p.application_rounds AS rounds, p.selection, p.confirmed, p.checked_at::text AS "checkedAt",
    p.source, p.note, p.retired_at AS "retiredAt",
    p.version, p.updated_at AS "updatedAt", e.name::text AS "updatedByName",
    p.length, p.seats,
    (SELECT count(DISTINCT j.student_id)::int FROM university_program_departments pd
      JOIN university_assignments a ON a.university_program_department_id = pd.id
      JOIN student_journeys j ON j.id = a.journey_id
      WHERE pd.university_program_id = p.id) AS "studentCount"
  FROM university_programs p JOIN programs n ON n.id = p.program_id
    LEFT JOIN users e ON e.id = p.updated_by
  WHERE ${universityId ?? null}::bigint IS NULL OR p.university_id = ${universityId ?? null}::bigint`;

const dbReader: CatalogReader = {
  universityRows: (query) => db.$queryRaw<unknown[]>(query),
  universityCounts: (query) => db.$queryRaw<unknown[]>(query),
  universities: (id) => db.$queryRaw<unknown[]>`
    SELECT u.id::text, u.university_name::text AS name, u.name_ko AS "nameKo", u.city, u.region,
      u.ownership, u.regional_visa_university AS "regionalVisa",
      u.version, u.updated_at AS "updatedAt", e.name::text AS "updatedByName",
      u.photo_key AS "photoKey", u.photo_updated_at AS "photoUpdatedAt",
      pe.name::text AS "photoUpdatedByName",
      ${Prisma.join(
        PAGE_FIELDS.map(({ key, column, kind }) =>
          Prisma.raw(
            `u.${column}${kind === "date" ? "::text" : ""} AS "${key}"`,
          ),
        ),
      )}
    FROM universities u LEFT JOIN users e ON e.id = u.updated_by
      LEFT JOIN users pe ON pe.id = u.photo_updated_by
    WHERE ${id ?? null}::bigint IS NULL OR u.id = ${id ?? null}::bigint`,
  programs: (universityId) =>
    db.$queryRaw<unknown[]>(programRowsSql(universityId)),
  routes: () => db.$queryRaw<unknown[]>`
    SELECT r.id, r.program_type::text AS "programType", ${programOf} AS program, r.active,
      r.education_levels AS "educationLevels",
      r.min_topik::text AS "minTopik", r.bank_proof_regional_krw::text AS "bankProofRegionalKrw",
      r.bank_proof_capital_krw::text AS "bankProofCapitalKrw", r.sort_order AS "sortOrder"
    FROM routes r LEFT JOIN program_types p ON p.id = r.program_type_id`,
  visas: () => db.$queryRaw<unknown[]>`
    SELECT id, code::text FROM visas ORDER BY code`,
  students: (universityId, limit) => db.$queryRaw<unknown[]>`
    SELECT s.user_id AS "userId", u.name::text AS name, us.route_id AS "routeId",
      max(s.created_at) AS "savedAt"
    FROM university_submissions us
      JOIN onboarding_submissions s ON s.id = us.submission_id
      JOIN users u ON u.id = s.user_id
    WHERE us.university_id = ${universityId}
    GROUP BY s.user_id, u.name, us.route_id
    ORDER BY "savedAt" DESC, s.user_id, us.route_id NULLS LAST
    LIMIT ${limit}`,
};

const STUDENT_LIMIT = 50;

/** Routes by sort_order, nulls last, then id. */
function sortRoutes(routes: Route[]) {
  return [...routes].sort(
    (a, b) =>
      (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
      a.id.localeCompare(b.id),
  );
}

/** 26.4: degrees by level; unknown codes after them (A to Z), none last. */
const DEGREE_LEVELS = ["language", "associate", "bachelor", "master", "phd"];
function byDegree(a: string | null, b: string | null) {
  const rank = (degree: string | null) => {
    if (degree === null) return DEGREE_LEVELS.length + 1;
    const level = DEGREE_LEVELS.indexOf(degree);
    return level === -1 ? DEGREE_LEVELS.length : level;
  };
  return rank(a) - rank(b) || (a ?? "").localeCompare(b ?? "");
}

const needsCheck = (program: Program) => program.confirmed !== true;
const live = (program: Program) => program.retiredAt === null;

/** The header badge from live programs (rules on catalogUniversitySchema.verified). */
function verifiedOf(programs: Program[]): CatalogVerified {
  const current = programs.filter(live);
  if (current.length === 0) return { status: "noPrograms", checkedAt: null };
  const unconfirmed = current.filter(needsCheck);
  const dates = (unconfirmed.length ? unconfirmed : current)
    .map((program) => program.checkedAt)
    .filter((date) => date !== null)
    .sort(); // "YYYY-MM-DD" sorts as text
  return unconfirmed.length
    ? { status: "needsCheck", checkedAt: dates[0] ?? null }
    : { status: "verified", checkedAt: dates.at(-1) ?? null };
}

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

// One row per university with its route ids and live (not retired) program counts; search and filter run on it.
const universityStats = sql`
  WITH stats AS (
    SELECT u.id::text AS id, u.university_name::text AS name, u.name_ko AS "nameKo", u.city,
      u.region, u.regional_visa_university AS "regionalVisa", u.photo_key AS "photoKey",
      ARRAY(SELECT r.id FROM routes r WHERE EXISTS (
          SELECT 1 FROM university_programs rp WHERE rp.university_id = u.id AND rp.route_id = r.id
            AND rp.retired_at IS NULL)
        ORDER BY r.sort_order NULLS LAST, r.id) AS routes,
      (SELECT count(*)::int FROM university_programs p
        WHERE p.university_id = u.id AND p.retired_at IS NULL) AS "programCount",
      (SELECT count(*)::int FROM university_programs p
        WHERE p.university_id = u.id AND p.retired_at IS NULL AND p.confirmed IS NOT TRUE) AS "needsCheckCount",
      (SELECT count(*)::int FROM university_programs p WHERE p.university_id = u.id
        AND p.retired_at IS NULL AND NOT EXISTS (SELECT 1 FROM university_program_fields pf WHERE pf.university_program_id = p.id))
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

/** The photo's public URL, or null logged by university id and reason only (never the key, URL or env). */
function shownPhotoUrl(universityId: string, key: string, photoUrl: PhotoUrl) {
  const url = photoUrl(key);
  if (url === null)
    console.error(
      `photo.link_failed university=${universityId} name=${CAMPUS_PHOTO_KEY_PATTERN.test(key) ? "no_public_url" : "bad_key"}`,
    );
  return url;
}

/** One page of universities by name, the total matching the search and filter, and chip counts. */
export async function listUniversities(
  query: UniversityListQuery,
  reader: CatalogReader = dbReader,
  photoUrl: PhotoUrl = campusPhotoUrl,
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
    // 30.4: the campus photo's public URL (content bucket); the key never leaves the server here.
    rows: z
      .array(universityListRowSchema)
      .parse(rows)
      .map(({ photoKey, ...row }) => ({
        ...row,
        regionalVisa: row.regionalVisa === true,
        photoUrl: photoKey === null ? null : shownPhotoUrl(row.id, photoKey, photoUrl),
      })),
    total,
    page: query.page,
    pageSize: query.pageSize,
    counts: chips,
  };
}

/** A program row as the university page and the Programs page return it. */
function catalogProgram(program: Program, routes: Route[]): CatalogProgram {
  const route = routes.find((r) => r.id === program.routeId);
  return {
    id: program.id,
    name: program.name,
    routeId: program.routeId,
    // 26.4: the route's program_types row (routes read LEFT JOINs it); null without one.
    programType: route?.program ?? null,
    visaId: program.visaId,
    degree: program.degree,
    departments: program.departments,
    departmentsInUse: program.departmentsInUse,
    fields: program.fields,
    topikRequirement: program.topikRequirement,
    minTopik: program.minTopik,
    bankProofKrw: program.bankProofKrw,
    routeBankProofKrw: route?.bankProofRegionalKrw ?? null,
    tuitionKrw: program.tuitionKrw,
    applicationFeeKrw: program.applicationFeeKrw,
    deadline: program.deadline,
    rounds: program.rounds,
    selection: program.selection,
    confirmed: program.confirmed === true,
    checkedAt: program.checkedAt,
    source: program.source,
    note: program.note,
    retiredAt: program.retiredAt,
    version: program.version,
    updatedAt: program.updatedAt,
    updatedByName: program.updatedByName,
    length: program.length,
    seats: program.seats,
    studentCount: program.studentCount,
  };
}

/** One university with all its programs, retired ones included (retiredAt set); null for a bad or unknown id. */
export async function getUniversity(
  id: string,
  reader: CatalogReader = dbReader,
  photoUrl: PhotoUrl = campusPhotoUrl,
): Promise<CatalogUniversity | null> {
  const universityId = parseId(id);
  if (universityId === null) return null;
  const [{ universities, programs, routes }, visas, saved] = await Promise.all([
    readAll(reader, universityId),
    reader.visas(),
    reader.students(universityId, STUDENT_LIMIT),
  ]);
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
    version: university.version,
    updatedAt: university.updatedAt,
    updatedByName: university.updatedByName,
    // 29.1: no URL (env unset, bad key) keeps the key (the panel's Replace and Remove send it) with url null.
    photo:
      university.photoKey === null || university.photoUpdatedAt === null
        ? null
        : {
            key: university.photoKey,
            url: shownPhotoUrl(university.id, university.photoKey, photoUrl),
            updatedAt: university.photoUpdatedAt,
            updatedByName: university.photoUpdatedByName,
          },
    ...pageFieldMap(({ key }) => university[key]),
    programs: ordered.map((program) => catalogProgram(program, routes)),
    visas: z.array(visaSchema).parse(visas),
    verified: verifiedOf(ordered),
    students: z
      .array(studentSchema)
      .parse(saved)
      .sort(
        (a, b) =>
          b.savedAt.getTime() - a.savedAt.getTime() || a.userId - b.userId,
      )
      .slice(0, STUDENT_LIMIT)
      .map(({ userId, name, routeId }) => ({
        userId,
        name,
        routeId,
        source: "saved" as const,
      })),
  };
}

/** One page of routes in sort_order (nulls last) with live program, university and needs-check counts. */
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
      (program) => live(program) && program.routeId === route.id,
    );
    return {
      id: route.id,
      active: route.active,
      program: route.program,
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

const programFilters: Record<ProgramFilter, (program: Program) => boolean> = {
  all: live,
  needsCheck: (program) => live(program) && needsCheck(program),
  noFields: (program) => live(program) && program.fields.length === 0,
  retired: (program) => !live(program),
};

/**
 * 24.1, 24.2: one page of programs across every university, by route sort order (no route last),
 * then university English name (any case), degree (none last) and id (26.4). Route and visa narrow rows and chip counts; the
 * search (university English or Korean name, or a department, any case; 26.4: not the hidden
 * program name) narrows rows only. Each row carries its route's program type (null without one).
 */
export async function listPrograms(
  query: ProgramListQuery,
  reader: CatalogReader = dbReader,
): Promise<CatalogProgramPage> {
  const { universities, programs, routes } = await readAll(reader);
  // shortcut: a few hundred programs, so all are read and filtered here, not in SQL.
  const byId = new Map(universities.map((u) => [u.id, u]));
  const routeById = new Map(routes.map((route, i) => [route.id, { route, i }]));
  const index = (routeId: string | null) =>
    routeById.get(routeId ?? "")?.i ?? Infinity;
  const lower = (text: string) => text.toLowerCase();
  // Each program with its university, under the route and visa dropdowns.
  const inDropdowns = programs.flatMap((program) => {
    const university = byId.get(program.universityId);
    return university &&
      (query.routeId === null || program.routeId === query.routeId) &&
      (query.visa === null || program.visaId === query.visa)
      ? [{ program, university }]
      : [];
  });
  const count = (filter: ProgramFilter) =>
    inDropdowns.filter(({ program }) => programFilters[filter](program)).length;

  const search = query.q.normalize("NFC").trim().toLowerCase();
  const rows = inDropdowns
    .filter(({ program }) => programFilters[query.filter](program))
    .filter(
      ({ program, university }) =>
        !search ||
        [university.name, university.nameKo, ...program.departments].some(
          (text) => text?.normalize("NFC").toLowerCase().includes(search),
        ),
    )
    .sort(
      (a, b) =>
        index(a.program.routeId) - index(b.program.routeId) ||
        lower(a.university.name).localeCompare(lower(b.university.name)) ||
        byDegree(a.program.degree, b.program.degree) ||
        a.program.id.localeCompare(b.program.id),
    );
  const start = (query.page - 1) * query.pageSize;
  return {
    rows: rows
      .slice(start, start + query.pageSize)
      .map(({ program, university }) => ({
        ...catalogProgram(program, routes),
        universityId: university.id,
        universityName: university.name,
        universityNameKo: university.nameKo,
      })),
    total: rows.length,
    page: query.page,
    pageSize: query.pageSize,
    counts: {
      all: count("all"),
      needsCheck: count("needsCheck"),
      noFields: count("noFields"),
      retired: count("retired"),
    },
  };
}

/** Every departments.name, A to Z ignoring case, for the program dialog's suggestions. */
export async function listDepartments(
  read: () => Promise<unknown[]> = () =>
    db.$queryRaw<unknown[]>`
      SELECT name::text FROM departments ORDER BY lower(name), name`,
): Promise<string[]> {
  return z
    .array(z.object({ name: z.string() }))
    .parse(await read())
    .map((row) => row.name);
}

// ---- 17.2: route matching settings, the MMK rate, and the matching catalog ----

/** Raw rows for the route settings screens and the preview. */
export type SettingsReader = {
  routeSettings(routeId: string): Promise<unknown[]>;
  currencyRate(): Promise<unknown[]>;
  matchingCatalog(): Promise<{
    routes: unknown[];
    offerings: unknown[];
    universities: unknown[];
    rates: unknown[];
  }>;
};

const tagRow = z.object({
  labelEn: z.string(),
  labelMm: z.string(),
  tone: z.enum(["green", "grey", "amber"]),
  position: z.number().int(),
});
const codes = z
  .array(z.string())
  .nullable()
  .transform((list) => list ?? []);
const routeSettingsRow = z.object({
  id: z.string(),
  nameEn: z.string().nullable(),
  nameMm: z.string().nullable(),
  programType: z.string().nullable(),
  /** 26.1: the route's program as SQL builds it (programOf); null = no program. */
  program: programRefSchema,
  degrees: z.array(z.string()),
  active: z.boolean(),
  educationLevels: codes,
  minTopik: amount,
  boostGoals: codes,
  boostFields: codes,
  minGradeHs: z.string().nullable(),
  minGradeUni: z.string().nullable(),
  sortOrder: z.number().int().nullable(),
  tags: z.array(tagRow),
  version: z.number().int(),
  updatedAt: isoOrNull,
  updatedByName: z.string().nullable(),
});
const currencyRateRow = z.object({
  perKrw: z.string().transform(Number),
  updatedAt: z.date().transform((date) => date.toISOString()),
  updatedByName: z.string().nullable(),
});

// The mobile catalog rows (meetta-v3 server/recommendations/repository.ts), parsed the same way.
const matchingRouteRow = z.object({
  id: z.string(),
  labelKey: z.string(),
  active: z.boolean(),
  educationLevels: z.array(z.string()).nullable(),
  minGradeHs: z.string().nullable(),
  minGradeUni: z.string().nullable(),
  minTopik: amount,
  boostGoals: z.array(z.string()).nullable(),
  boostFields: z.array(z.string()).nullable(),
  sortOrder: z.number().int().nullable(),
  bankProofRegionalKrw: amount,
  tags: z.array(tagRow),
});
const matchingOfferingRow = z.object({
  routeId: z.string(),
  universityId: z.string(),
  fields: z.array(z.string()),
  departments: z.array(z.string()),
});
const matchingUniversityRow = z.object({
  id: z.string(),
  name: z.string(),
  nameKo: z.string().nullable(),
  city: z.string().nullable(),
  ownership: z.enum(["public", "private"]).nullable(),
  region: z.enum(["capital", "regional"]).nullable(),
});

const settingsDbReader: SettingsReader = {
  routeSettings: (routeId) => db.$queryRaw<unknown[]>`
    SELECT r.id, r.name_en AS "nameEn", r.name_mm AS "nameMm", r.program_type AS "programType",
      ${programOf} AS program, r.degrees, r.active, r.education_levels AS "educationLevels", r.min_topik::text AS "minTopik",
      r.boost_goals AS "boostGoals", r.boost_fields AS "boostFields",
      r.min_grade_hs AS "minGradeHs", r.min_grade_uni AS "minGradeUni", r.sort_order AS "sortOrder",
      COALESCE((
        SELECT json_agg(json_build_object('labelEn', t.label_en, 'labelMm', t.label_mm,
          'tone', t.tone, 'position', t.position) ORDER BY t.position, t.id)
        FROM route_tags t WHERE t.route_id = r.id
      ), '[]'::json) AS tags,
      r.version, r.updated_at AS "updatedAt", u.name::text AS "updatedByName"
    FROM routes r LEFT JOIN users u ON u.id = r.updated_by
      LEFT JOIN program_types p ON p.id = r.program_type_id
    WHERE r.id = ${routeId}`,
  currencyRate: () => db.$queryRaw<unknown[]>`
    SELECT c.per_krw::text AS "perKrw", c.updated_at AS "updatedAt", u.name::text AS "updatedByName"
    FROM currency_rates c LEFT JOIN users u ON u.id = c.updated_by
    WHERE c.currency = 'MMK'`,
  matchingCatalog: async () => {
    // Same SQL as meetta-v3 loadCatalog, so the preview matches what students get.
    const [routes, offerings, universities, rates] = await Promise.all([
      db.$queryRaw<unknown[]>`
      SELECT r.id, r.label_key AS "labelKey", r.active, r.education_levels AS "educationLevels",
        r.min_grade_hs AS "minGradeHs", r.min_grade_uni AS "minGradeUni",
        r.min_topik::text AS "minTopik", r.boost_goals AS "boostGoals", r.boost_fields AS "boostFields",
        r.sort_order AS "sortOrder", r.bank_proof_regional_krw::text AS "bankProofRegionalKrw",
        COALESCE((
          SELECT json_agg(json_build_object('labelEn', t.label_en, 'labelMm', t.label_mm,
            'tone', t.tone, 'position', t.position))
          FROM route_tags t WHERE t.route_id = r.id
        ), '[]'::json) AS tags
      FROM routes r`,
      db.$queryRaw<unknown[]>`
      SELECT p.route_id AS "routeId", p.university_id::text AS "universityId",
        ARRAY(SELECT f.field::text FROM university_program_fields pf
          JOIN fields f ON f.id = pf.field_id WHERE pf.university_program_id = p.id) AS fields,
        ARRAY(SELECT d.name::text FROM university_program_departments pd
          JOIN departments d ON d.id = pd.department_id WHERE pd.university_program_id = p.id
          ORDER BY d.name) AS departments
      FROM university_programs p WHERE p.route_id IS NOT NULL AND p.retired_at IS NULL`,
      db.$queryRaw<unknown[]>`
      SELECT id::text, university_name::text AS name, name_ko AS "nameKo", city, ownership, region
      FROM universities`,
      db.$queryRaw<
        unknown[]
      >`SELECT per_krw::text AS rate FROM currency_rates WHERE currency = 'MMK'`,
    ]);
    return { routes, offerings, universities, rates };
  },
};

/** One route's matching settings, tags by position, version and last editor; null if unknown. */
export async function getRouteSettings(
  routeId: string,
  reader: SettingsReader = settingsDbReader,
): Promise<RouteSettings | null> {
  const row = z
    .array(routeSettingsRow)
    .max(1)
    .parse(await reader.routeSettings(routeId))[0];
  return row ?? null;
}

const routeNameRow = z.object({
  id: z.string(),
  nameEn: z.string().nullable(),
  nameMm: z.string().nullable(),
  active: z.boolean(),
});

/** 25.1: every route's stored names, inactive ones too, by sort order then id. */
export async function listRouteNames(run: RunSql = runDb): Promise<RouteNames> {
  const rows = await run(sql`
    SELECT r.id, r.name_en AS "nameEn", r.name_mm AS "nameMm", r.active
    FROM routes r ORDER BY r.sort_order NULLS LAST, r.id`);
  return { routes: z.array(routeNameRow).parse(rows) };
}

/** The MMK per 1 KRW rate with its last editor; null when none is set. */
export async function getCurrencyRate(
  reader: SettingsReader = settingsDbReader,
): Promise<CurrencyRate | null> {
  return (
    z
      .array(currencyRateRow)
      .max(1)
      .parse(await reader.currencyRate())[0] ?? null
  );
}

/** The catalog in the mobile matching shape (meetta-v3 loadCatalog). */
export async function loadMatchingCatalog(
  reader: SettingsReader = settingsDbReader,
): Promise<Catalog> {
  const { routes, offerings, universities, rates } =
    await reader.matchingCatalog();
  const rate = z
    .array(z.object({ rate: z.coerce.number().positive() }))
    .parse(rates)[0];
  return {
    routes: z.array(matchingRouteRow).parse(routes),
    offerings: z.array(matchingOfferingRow).parse(offerings),
    universities: z.array(matchingUniversityRow).parse(universities),
    mmkPerKrw: rate?.rate ?? null,
  };
}

// ---- 17.2 writes and the Server Action logic (actions.ts binds it to requireStaff and the db) ----

/** userId comes from the verified session, never from input. */
type SavedSettings = z.infer<typeof saveRouteSettingsInputSchema> & {
  userId: number;
};
type NewRoute = z.infer<typeof createRouteInputSchema> & { userId: number };

export type CatalogWriter = {
  /** All-or-nothing: names, degrees, settings (never the program, 26.1), version bump, author and the full tag list, only at expectedVersion. */
  saveRouteSettings(
    input: SavedSettings,
  ): Promise<{ version: number } | "STALE_VERSION" | "NOT_FOUND">;
  /** 25.1: one statement for the route row and its tags; always inactive at version 1. */
  createRoute(
    input: NewRoute,
  ): Promise<{ id: string; version: number } | "DUPLICATE_CODE">;
  /** Upserts MMK; returns the ISO updated_at. */
  saveCurrencyRate(perKrw: number, userId: number): Promise<string>;
};

const saveRow = z.object({
  version: z.number().int().nullable(),
  found: z.boolean(),
});

/** Tags as route_tags rows, position from the order. */
const tagRowsJson = (tags: SavedSettings["tags"]) =>
  JSON.stringify(
    tags.map((tag, position) => ({
      label_en: tag.labelEn,
      label_mm: tag.labelMm,
      tone: tag.tone,
      position,
    })),
  );

export function createSettingsWriter(run: RunSql): CatalogWriter {
  return {
    async saveRouteSettings({
      routeId,
      expectedVersion,
      nameEn,
      nameMm,
      degrees,
      settings: s,
      tags,
      userId,
    }) {
      const tagRows = tagRowsJson(tags);
      // JSON goes in as text, cast once: a driver that sees a jsonb parameter would JSON-encode the string again.
      // One statement, so it commits or fails as a whole. A concurrent save waits on the row lock,
      // then sees the bumped version and updates nothing; the tag CTEs only run on an updated row.
      // code and id never change.
      const rows = await run(sql`
      WITH updated AS (
        UPDATE routes SET name_en = ${nameEn}::text, name_mm = ${nameMm}::text,
          degrees = ${JSON.stringify(degrees)}::text::jsonb,
          active = ${s.active}, education_levels = ${s.educationLevels}::text[],
          min_topik = ${s.minTopik}::numeric, boost_goals = ${s.boostGoals}::text[],
          boost_fields = ${s.boostFields}::text[], min_grade_hs = ${s.minGradeHs}::text,
          min_grade_uni = ${s.minGradeUni}::text, sort_order = ${s.sortOrder}::int,
          version = version + 1, updated_by = ${userId}::int, updated_at = now()
        WHERE id = ${routeId} AND version = ${expectedVersion}::int
        RETURNING id, version
      ), removed AS (
        DELETE FROM route_tags WHERE route_id IN (SELECT id FROM updated)
      ), added AS (
        INSERT INTO route_tags (route_id, label_en, label_mm, tone, position)
        SELECT u.id, t.label_en, t.label_mm, t.tone, t.position
        FROM updated u, jsonb_to_recordset(${tagRows}::text::jsonb)
          AS t(label_en text, label_mm text, tone text, position int)
      )
      SELECT (SELECT version FROM updated) AS version,
        EXISTS (SELECT 1 FROM routes WHERE id = ${routeId}) AS found`);
      const row = saveRow.parse(z.array(z.unknown()).length(1).parse(rows)[0]);
      if (row.version !== null) return { version: row.version };
      return row.found ? "STALE_VERSION" : "NOT_FOUND";
    },
    async createRoute({
      code,
      nameEn,
      nameMm,
      degrees,
      settings: s,
      tags,
      userId,
    }) {
      // One statement: the tag insert runs on the inserted row, and the FK is checked at its end.
      // matching_rule is the empty default (no app code reads it); a new route starts inactive with
      // no program (both program columns NULL, routes_program_type_sync; 26.1).
      let rows: unknown[];
      try {
        rows = await run(sql`
        WITH created AS (
          INSERT INTO routes (id, code, label_key, name_en, name_mm, program_type, program_type_id, degrees,
            matching_rule, active, education_levels, min_topik, boost_goals, boost_fields,
            min_grade_hs, min_grade_uni, sort_order, version, updated_by, updated_at)
          VALUES (${code}, ${code}, ${`catalog.routes.${code}`}, ${nameEn}::text, ${nameMm}::text,
            NULL, NULL, ${JSON.stringify(degrees)}::text::jsonb,
            '{}'::jsonb, false, ${s.educationLevels}::text[], ${s.minTopik}::numeric,
            ${s.boostGoals}::text[], ${s.boostFields}::text[], ${s.minGradeHs}::text,
            ${s.minGradeUni}::text,
            COALESCE(${s.sortOrder}::int, (SELECT COALESCE(max(sort_order), 0) + 1 FROM routes)),
            1, ${userId}::int, now())
          RETURNING id, version
        ), added AS (
          INSERT INTO route_tags (route_id, label_en, label_mm, tone, position)
          SELECT c.id, t.label_en, t.label_mm, t.tone, t.position
          FROM created c, jsonb_to_recordset(${tagRowsJson(tags)}::text::jsonb)
            AS t(label_en text, label_mm text, tone text, position int)
        )
        SELECT id, version FROM created`);
      } catch (error) {
        // route_pkey or route_code_key: the code is taken (caught here, so a race cannot slip past).
        if (isUniqueViolation(error)) return "DUPLICATE_CODE";
        throw error;
      }
      return oneRow(
        z.object({ id: z.string(), version: z.number().int() }),
        rows,
      );
    },
    async saveCurrencyRate(perKrw, userId) {
      const rows = await run(sql`
      INSERT INTO currency_rates (currency, per_krw, updated_at, updated_by)
      VALUES ('MMK', ${perKrw}::numeric, now(), ${userId}::int)
      ON CONFLICT (currency) DO UPDATE
        SET per_krw = EXCLUDED.per_krw, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by
      RETURNING updated_at AS "updatedAt"`);
      return z
        .array(z.object({ updatedAt: z.date() }))
        .length(1)
        .parse(rows)[0]
        .updatedAt.toISOString();
    },
  };
}

export const dbWriter: CatalogWriter = createSettingsWriter(runDb);

/** The catalog with one route's unsaved settings and tags swapped in; null for an unknown route. */
function applyDraft(
  catalog: Catalog,
  draft: z.infer<typeof routeDraftSchema>,
): Catalog | null {
  if (!catalog.routes.some((route) => route.id === draft.routeId)) return null;
  return {
    ...catalog,
    routes: catalog.routes.map((route) =>
      route.id === draft.routeId
        ? {
            ...route,
            ...draft.settings,
            tags: draft.tags.map((tag, position) => ({ ...tag, position })),
          }
        : route,
    ),
  };
}

/** Every offered education level that gets zero routes with any field and grade "Not sure". */
export function coverageWarnings(catalog: Catalog): CoverageWarning[] {
  // Goals only rank and TOPIK only adds pills, so neither changes which routes match.
  return educationOptions
    .filter(
      (edu) =>
        matchRoutes(
          { edu, topik: "0", goal: goalCodes[0], field: ["any"], grade: "unk" },
          catalog,
        ).length === 0,
    )
    .map((edu) => ({ edu }));
}

type ActionDeps = {
  /** Redirects (throws) for signed-out and non-staff callers. */
  requireStaff: () => Promise<{ userId: number }>;
  loadCatalog: () => Promise<Catalog>;
  writer: CatalogWriter;
  log: (line: string) => void;
};

/** The 17.2 Server Actions' logic, with collaborators passed in so tests can bind them. */
export function createRouteSettingsActions(deps: ActionDeps) {
  return {
    async saveRouteSettings(
      input: SaveRouteSettingsInput,
    ): Promise<SaveRouteSettingsResult> {
      const { userId } = await deps.requireStaff();
      const parsed = saveRouteSettingsInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const saved = await deps.writer.saveRouteSettings({
        ...parsed.data,
        userId,
      });
      if (typeof saved === "string") return { ok: false, error: saved };
      // shortcut: last editor only, no history; durable audit table comes with feature 15
      deps.log(
        `catalog.route_settings_save actor=${userId} route=${parsed.data.routeId} version=${saved.version}`,
      );
      // Checked on the settings just saved (draft applied, so a concurrent save elsewhere still counts).
      const catalog = applyDraft(await deps.loadCatalog(), parsed.data);
      return {
        ok: true,
        version: saved.version,
        warnings: catalog ? coverageWarnings(catalog) : [],
      };
    },

    /** 25.1 Add route: always inactive; DUPLICATE_CODE when the code (or id) is taken. */
    async createRoute(input: CreateRouteInput): Promise<CreateRouteResult> {
      const { userId } = await deps.requireStaff();
      const parsed = createRouteInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const created = await deps.writer.createRoute({ ...parsed.data, userId });
      if (typeof created === "string") return { ok: false, error: created };
      // shortcut: last editor only, no history, as the 17.2 save
      deps.log(`catalog.route_create actor=${userId} route=${created.id}`);
      return { ok: true, ...created };
    },

    /** Throws on invalid answers or an unknown draft route: only a tampered client sends those. */
    async previewRecommendations(input: PreviewInput): Promise<PreviewResult> {
      await deps.requireStaff();
      const { answers, draft } = previewInputSchema.parse(input);
      const live = await deps.loadCatalog();
      const catalog = draft ? applyDraft(live, draft) : live;
      if (!catalog) throw new Error("Unknown route in preview draft");
      return {
        routes: matchRoutes(answers, catalog),
        warnings: coverageWarnings(catalog),
      };
    },

    async saveCurrencyRate(
      input: SaveCurrencyRateInput,
    ): Promise<SaveCurrencyRateResult> {
      const { userId } = await deps.requireStaff();
      const parsed = saveCurrencyRateInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const updatedAt = await deps.writer.saveCurrencyRate(
        parsed.data.perKrw,
        userId,
      );
      // shortcut: last editor only, no history; durable audit table comes with feature 15
      deps.log(
        `catalog.currency_rate_save actor=${userId} per_krw=${parsed.data.perKrw}`,
      );
      return { ok: true, updatedAt };
    },
  };
}

export type RouteSettingsActions = ReturnType<
  typeof createRouteSettingsActions
>;

// ---- 17.3: university and program editing ----

export type CatalogEditWriter = {
  /**
   * id null: insert at version 1. Else update at expectedVersion. Names compared case-insensitively.
   * INVALID when a universities CHECK (https link, closes ≥ opens) rejects the row.
   */
  saveUniversity(input: {
    id: bigint | null;
    expectedVersion: number | null;
    fields: UniversityFields;
    userId: number;
  }): Promise<
    Saved | "STALE_VERSION" | "DUPLICATE_NAME" | "NOT_FOUND" | "INVALID"
  >;
  /**
   * id null: a new program (new id, programs row, version 1). Else update at expectedVersion.
   * INVALID when the route, visa or a field code is not in the database. Departments and fields
   * are replaced in the same statement. 26.3: when the save would unlink a department that a
   * student plan or an employer uses, nothing is written and the names come back.
   * 26.4: the server names the offering (route · degree) on create, and on an edit that changes
   * the route or degree; DUPLICATE_OFFERING when a create, or an edit that moves, lands on a live
   * offering's university, route and degree. One transaction, behind a lock on that triple.
   */
  saveProgram(input: OfferingSave): Promise<ProgramSaveOutcome>;
  /** Sets (retired; keeps the first retirement) or clears retired_at and retired_by together, bumping the version. */
  setProgramRetired(input: {
    id: string;
    expectedVersion: number;
    retired: boolean;
    userId: number;
  }): Promise<{ version: number } | "STALE_VERSION" | "NOT_FOUND">;
};

const editRow = z.object({
  id: z.string().nullable(),
  version: z.number().int().nullable(),
  /** The row's version in the statement's snapshot; null when the row does not exist. */
  current: z.number().int().nullable(),
});
/** The 17.3 edit writer on any SQL runner (the database, or a local Postgres in a check). */
export function createEditWriter(
  run: RunSql,
  transact: Transact = (fn) => fn(run),
): CatalogEditWriter {
  return {
    async saveUniversity({ id, expectedVersion, fields: f, userId }) {
      // shortcut: two concurrent adds differing only in case can both pass; add a lower() unique index if that ever happens
      const duplicate = sql`SELECT EXISTS (SELECT 1 FROM universities
        WHERE lower(university_name) = lower(${f.name}) AND id IS DISTINCT FROM ${id}::bigint) AS taken`;
      const pageValues = PAGE_FIELDS.map(({ key, kind }) =>
        kind === "date" ? sql`${f[key]}::date` : sql`${f[key]}::text`,
      );
      const save =
        id === null
          ? sql`INSERT INTO universities (university_name, name_ko, city, region, ownership,
              regional_visa_university, ${Prisma.raw(PAGE_FIELDS.map(({ column }) => column).join(", "))},
              version, updated_by, updated_at)
            SELECT ${f.name}, ${f.nameKo}, ${f.city}, ${f.region}, ${f.ownership}, ${f.regionalVisa},
              ${Prisma.join(pageValues)}, 1, ${userId}::int, now()
            WHERE NOT (SELECT taken FROM dup)
            RETURNING *`
          : sql`UPDATE universities SET university_name = ${f.name}, name_ko = ${f.nameKo},
              city = ${f.city}, region = ${f.region}, ownership = ${f.ownership},
              regional_visa_university = ${f.regionalVisa},
              ${Prisma.join(PAGE_FIELDS.map(({ column }, i) => sql`${Prisma.raw(column)} = ${pageValues[i]}`))},
              version = version + 1, updated_by = ${userId}::int, updated_at = now()
            WHERE id = ${id}::bigint AND version = ${expectedVersion}::int AND NOT (SELECT taken FROM dup)
            RETURNING *`;
      // The old row comes from the statement's snapshot, so it is the row as it was.
      const before =
        id === null
          ? sql`NULL::jsonb`
          : sql`(SELECT ${universitySnapshot("o")} FROM universities o WHERE o.id = s.id)`;
      let rows: unknown[];
      try {
        rows = await run(sql`
          WITH dup AS (${duplicate}), saved AS (${save}), history AS (
            INSERT INTO university_histories (university_id, before, after, changed_by)
            SELECT s.id, ${before}, ${universitySnapshot("s")}, ${userId}::int FROM saved s
          )
          SELECT (SELECT id::text FROM saved) AS id, (SELECT version FROM saved) AS version,
            (SELECT taken FROM dup) AS duplicate,
            (SELECT version FROM universities WHERE id = ${id}::bigint) AS current`);
      } catch (error) {
        // The exact-case unique index caught a name added since the check.
        if (isUniqueViolation(error)) return "DUPLICATE_NAME";
        // Backstop for the link and window CHECKs; zod rejects these first.
        if (isCheckViolation(error)) return "INVALID";
        throw error;
      }
      const row = oneRow(editRow.extend({ duplicate: z.boolean() }), rows);
      if (row.id !== null && row.version !== null)
        return { id: row.id, version: row.version };
      if (id !== null && row.current === null) return "NOT_FOUND";
      if (id !== null && row.current !== expectedVersion)
        return "STALE_VERSION";
      if (row.duplicate) return "DUPLICATE_NAME";
      // A concurrent save bumped the version after this statement's snapshot.
      return "STALE_VERSION";
    },

    saveProgram: (input) => saveOffering(run, transact, input),

    async setProgramRetired({ id, expectedVersion, retired, userId }) {
      const rows = await run(sql`
        WITH saved AS (
          UPDATE university_programs
          SET retired_at = CASE WHEN ${retired} THEN COALESCE(retired_at, now()) END,
            retired_by = CASE WHEN ${retired} THEN COALESCE(retired_by, ${userId}::int) END,
            version = version + 1, updated_by = ${userId}::int, updated_at = now()
          WHERE id = ${id} AND version = ${expectedVersion}::int
          RETURNING *
        ), history AS (
          INSERT INTO university_histories (university_id, university_program_id, before, after, changed_by)
          SELECT s.university_id, s.id,
            (SELECT ${programSnapshot("o", storedProgram("o"))} FROM university_programs o WHERE o.id = s.id),
            ${programSnapshot("s", storedProgram("s"))}, ${userId}::int
          FROM saved s
        )
        SELECT (SELECT version FROM saved) AS version,
          EXISTS (SELECT 1 FROM university_programs WHERE id = ${id}) AS found`);
      const row = oneRow(saveRow, rows);
      if (row.version !== null) return { version: row.version };
      return row.found ? "STALE_VERSION" : "NOT_FOUND";
    },
  };
}

export const dbEditWriter: CatalogEditWriter = createEditWriter(
  runDb,
  dbTransact,
);

/** A positive bigint id from validated text. */
const toBigInt = (id: string) => BigInt(id);

/** The 17.3 Server Actions' logic; actions.ts binds requireStaff, dbEditWriter and the log. */
export function createCatalogEditActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  writer: CatalogEditWriter;
  log: (line: string) => void;
}) {
  async function setRetired(
    input: RetireProgramInput,
    retired: boolean,
  ): Promise<RetireProgramResult> {
    const { userId } = await deps.requireStaff();
    const parsed = retireProgramInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "INVALID" };
    const saved = await deps.writer.setProgramRetired({
      ...parsed.data,
      retired,
      userId,
    });
    if (typeof saved === "string") return { ok: false, error: saved };
    // The writer stored the history row (17.4); this line is the operational log.
    deps.log(
      `catalog.program_${retired ? "retire" : "restore"} actor=${userId} program=${parsed.data.id} version=${saved.version}`,
    );
    return { ok: true, version: saved.version };
  }

  return {
    async saveUniversity(
      input: SaveUniversityInput,
    ): Promise<SaveUniversityResult> {
      const { userId } = await deps.requireStaff();
      const parsed = saveUniversityInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const data = parsed.data;
      const saved = await deps.writer.saveUniversity({
        id: data.id === undefined ? null : toBigInt(data.id),
        expectedVersion: data.id === undefined ? null : data.expectedVersion,
        fields: data.fields,
        userId,
      });
      if (typeof saved === "string") return { ok: false, error: saved };
      // The writer stored the history row (17.4); this line is the operational log.
      deps.log(
        `catalog.university_save actor=${userId} university=${saved.id} version=${saved.version}`,
      );
      return { ok: true, ...saved };
    },

    async saveProgram(input: SaveProgramInput): Promise<SaveProgramResult> {
      const { userId } = await deps.requireStaff();
      const parsed = saveProgramInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const data = parsed.data;
      const saved = await deps.writer.saveProgram({
        id: data.id ?? null,
        universityId: toBigInt(data.universityId),
        expectedVersion: data.id === undefined ? null : data.expectedVersion,
        program: data.program,
        userId,
      });
      if (typeof saved === "string") return { ok: false, error: saved };
      if ("departmentsInUse" in saved)
        return {
          ok: false,
          error: "DEPARTMENT_IN_USE",
          departments: saved.departmentsInUse,
        };
      // The writer stored the history row (17.4); this line is the operational log.
      deps.log(
        `catalog.program_save actor=${userId} program=${saved.id} version=${saved.version}`,
      );
      return { ok: true, ...saved };
    },

    retireProgram: (input: RetireProgramInput) => setRetired(input, true),
    restoreProgram: (input: RetireProgramInput) => setRetired(input, false),
  };
}

export type CatalogEditActions = ReturnType<typeof createCatalogEditActions>;
