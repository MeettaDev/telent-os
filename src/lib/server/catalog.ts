import "server-only";
import { z } from "zod";
import {
  catalogUniversityRowSchema,
  previewInputSchema,
  saveCurrencyRateInputSchema,
  saveRouteSettingsInputSchema,
  type CoverageWarning,
  type PreviewInput,
  type PreviewResult,
  type RouteSettingsInput,
  type RouteTagInput,
  type SaveCurrencyRateInput,
  type SaveCurrencyRateResult,
  type SaveRouteSettingsInput,
  type SaveRouteSettingsResult,
  type routeDraftSchema,
  type CatalogRoutePage,
  type CatalogUniversity,
  type CatalogUniversityPage,
  type CurrencyRate,
  type RouteListQuery,
  type RouteSettings,
  type UniversityFilter,
  type UniversityListQuery,
} from "@/features/universities/catalog-schemas";
import { educationOptions, goalCodes } from "@/shared/matching/answer-codes";
import { matchRoutes, type Catalog } from "@/shared/matching/matching";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";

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
const isoOrNull = z
  .date()
  .nullable()
  .transform((date) => date?.toISOString() ?? null);
const routeSettingsRow = z.object({
  id: z.string(),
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
    SELECT r.id, r.active, r.education_levels AS "educationLevels", r.min_topik::text AS "minTopik",
      r.boost_goals AS "boostGoals", r.boost_fields AS "boostFields",
      r.min_grade_hs AS "minGradeHs", r.min_grade_uni AS "minGradeUni", r.sort_order AS "sortOrder",
      COALESCE((
        SELECT json_agg(json_build_object('labelEn', t.label_en, 'labelMm', t.label_mm,
          'tone', t.tone, 'position', t.position) ORDER BY t.position, t.id)
        FROM route_tags t WHERE t.route_id = r.id
      ), '[]'::json) AS tags,
      r.version, r.updated_at AS "updatedAt", u.name::text AS "updatedByName"
    FROM routes r LEFT JOIN users u ON u.id = r.updated_by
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
      FROM university_programs p WHERE p.route_id IS NOT NULL`,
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

type SavedSettings = {
  routeId: string;
  expectedVersion: number;
  settings: RouteSettingsInput;
  tags: RouteTagInput[];
  /** From the verified session, never from input. */
  userId: number;
};

export type CatalogWriter = {
  /** All-or-nothing: settings, version bump, author and the full tag list, only at expectedVersion. */
  saveRouteSettings(
    input: SavedSettings,
  ): Promise<{ version: number } | "STALE_VERSION" | "NOT_FOUND">;
  /** Upserts MMK; returns the ISO updated_at. */
  saveCurrencyRate(perKrw: number, userId: number): Promise<string>;
};

const saveRow = z.object({
  version: z.number().int().nullable(),
  found: z.boolean(),
});

export const dbWriter: CatalogWriter = {
  async saveRouteSettings({
    routeId,
    expectedVersion,
    settings: s,
    tags,
    userId,
  }) {
    const tagRows = JSON.stringify(
      tags.map((tag, position) => ({
        label_en: tag.labelEn,
        label_mm: tag.labelMm,
        tone: tag.tone,
        position,
      })),
    );
    // The tags go in as text, cast once: a driver that sees a jsonb parameter would JSON-encode the string again.
    // One statement, so it commits or fails as a whole. A concurrent save waits on the row lock,
    // then sees the bumped version and updates nothing; the tag CTEs only run on an updated row.
    const rows = await db.$queryRaw<unknown[]>`
      WITH updated AS (
        UPDATE routes SET active = ${s.active}, education_levels = ${s.educationLevels}::text[],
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
        EXISTS (SELECT 1 FROM routes WHERE id = ${routeId}) AS found`;
    const row = saveRow.parse(z.array(z.unknown()).length(1).parse(rows)[0]);
    if (row.version !== null) return { version: row.version };
    return row.found ? "STALE_VERSION" : "NOT_FOUND";
  },
  async saveCurrencyRate(perKrw, userId) {
    const rows = await db.$queryRaw<unknown[]>`
      INSERT INTO currency_rates (currency, per_krw, updated_at, updated_by)
      VALUES ('MMK', ${perKrw}::numeric, now(), ${userId}::int)
      ON CONFLICT (currency) DO UPDATE
        SET per_krw = EXCLUDED.per_krw, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by
      RETURNING updated_at AS "updatedAt"`;
    return z
      .array(z.object({ updatedAt: z.date() }))
      .length(1)
      .parse(rows)[0]
      .updatedAt.toISOString();
  },
};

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
