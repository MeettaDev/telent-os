import "server-only";
import { z } from "zod";
import {
  EMPLOYER_FIELD_KEYS,
  employerInputSchema,
  employerListQuerySchema,
  employerRowSchema,
  employerUpdateInputSchema,
  employerVersionInputSchema,
  type DepartmentOptions,
  type EmployerActionResult,
  type EmployerDetail,
  type EmployerFieldKey,
  type EmployerInput,
  type EmployerListQuery,
  type EmployerUpdateInput,
  type EmployerValues,
  type EmployerVersionInput,
  type EmployersList,
} from "@/features/employers/schemas";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation, prop } from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { staffJson } from "./staff-json";

// 21.1 employers (docs/features/21-employers.md). The writer trigger in Neon backs every rule
// here: writers are active staff, each update bumps version by one and names its editor, no delete.

const sql = Prisma.sql;
type Sql = Prisma.Sql;

// ---------------------------------------------------------------- reads

/** Company name or any job title, case-insensitive; the typed text matches literally. */
function employerWhere(query: EmployerListQuery): Sql {
  const retired = sql`(e.retired_at IS NOT NULL) = ${query.retired}`;
  const search = query.q.normalize("NFC").trim();
  if (!search) return retired;
  // ILIKE's escape character is a backslash.
  const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`${retired} AND (e.company_name ILIKE ${pattern}
    OR EXISTS (SELECT 1 FROM unnest(e.jobs) AS j(title) WHERE j.title ILIKE ${pattern}))`;
}

const hasRoute = (routes: Sql) =>
  sql`EXISTS (SELECT 1 FROM employer_routes r WHERE r.employer_id = e.id AND r.route_id IN (${routes}))`;
const routeFilters: Record<EmployerListQuery["route"], Sql> = {
  all: sql`TRUE`,
  e7m: hasRoute(sql`'e7m'`),
  root: hasRoute(sql`'root'`),
  care: hasRoute(sql`'care', 'care_ba'`),
};

const countsRow = z.object({
  all: z.number().int(),
  e7m: z.number().int(),
  root: z.number().int(),
  caregiver: z.number().int(),
  total: z.number().int(),
});

const rowColumns = sql`e.id::text AS id, e.company_name::text AS "companyName", e.field::text AS field,
  e.region::text AS region, e.jobs,
  ARRAY(SELECT r.route_id FROM employer_routes r WHERE r.employer_id = e.id
    ORDER BY array_position(ARRAY['e7m', 'root', 'care', 'care_ba'], r.route_id)) AS routes,
  e.partner_status::text AS "partnerStatus",
  json_build_object('id', c.id, 'name', c.name, 'deactivated', c."deactivatedAt" IS NOT NULL) AS "checkedBy",
  e.checked_on::text AS "checkedOn", e.retired_at IS NOT NULL AS retired, e.version,
  e.show_on_website AS "showOnWebsite", e.website_line AS "websiteLine"`;

/** One page by company name, the total for the route chip, and chip counts (search and retired, not route). */
export async function listEmployers(
  query: EmployerListQuery,
  run: RunSql = runDb,
): Promise<EmployersList> {
  const where = employerWhere(query);
  const routeFilter = routeFilters[query.route];
  const [counts] = z
    .array(countsRow)
    .length(1)
    .parse(
      await run(sql`SELECT count(*)::int AS "all",
        count(*) FILTER (WHERE ${routeFilters.e7m})::int AS e7m,
        count(*) FILTER (WHERE ${routeFilters.root})::int AS root,
        count(*) FILTER (WHERE ${routeFilters.care})::int AS caregiver,
        count(*) FILTER (WHERE ${routeFilter})::int AS total
      FROM employers e WHERE ${where}`),
    );
  const { total, ...chips } = counts;
  // A page past the end shows the last page.
  const page = Math.min(
    query.page,
    Math.max(1, Math.ceil(total / query.pageSize)),
  );
  const rows =
    total === 0
      ? []
      : await run(sql`SELECT ${rowColumns}
          FROM employers e JOIN users c ON c.id = e.checked_by
          WHERE ${where} AND ${routeFilter}
          ORDER BY lower(e.company_name), e.id
          LIMIT ${query.pageSize} OFFSET ${(page - 1) * query.pageSize}`);
  return {
    rows: z.array(employerRowSchema).parse(rows),
    total,
    page,
    pageSize: query.pageSize,
    counts: chips,
  };
}

/** A positive bigint id from text, or null. */
function parseId(id: string): bigint | null {
  const parsed = employerVersionInputSchema.shape.id.safeParse(id);
  return parsed.success ? BigInt(parsed.data) : null;
}

const detailRow = employerRowSchema.extend({
  departments: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      retired: z.boolean(),
      routeId: z.string().nullable(),
    }),
  ),
  createdBy: z.object({ name: z.string() }),
  createdAt: z.date().transform((date) => date.toISOString()),
});

const offeringLabel = sql`u.university_name || ' · ' || d.name`;
const offeringJoins = sql`JOIN university_programs up ON up.id = pd.university_program_id
  JOIN universities u ON u.id = up.university_id
  JOIN departments d ON d.id = pd.department_id`;

/** One employer, retired included, with its linked departments; null for a bad or unknown id. */
export async function getEmployer(
  id: string,
  run: RunSql = runDb,
): Promise<EmployerDetail | null> {
  const employerId = parseId(id);
  if (employerId === null) return null;
  const rows = z
    .array(detailRow)
    .max(1)
    .parse(
      await run(sql`SELECT ${rowColumns},
        COALESCE((SELECT json_agg(json_build_object('id', pd.id, 'label', ${offeringLabel},
            'retired', up.retired_at IS NOT NULL, 'routeId', up.route_id) ORDER BY lower(u.university_name), lower(d.name), pd.id)
          FROM employer_departments ed
          JOIN university_program_departments pd ON pd.id = ed.university_program_department_id
          ${offeringJoins}
          WHERE ed.employer_id = e.id), '[]'::json) AS departments,
        json_build_object('name', cr.name) AS "createdBy", e.created_at AS "createdAt"
      FROM employers e JOIN users c ON c.id = e.checked_by JOIN users cr ON cr.id = e.created_by
      WHERE e.id = ${employerId}::bigint`),
    );
  return rows[0] ? { employer: rows[0] } : null;
}

/** Every offering of a live program, "University · Department", for the picker. */
export async function listDepartmentOptions(
  run: RunSql = runDb,
): Promise<DepartmentOptions> {
  const options = z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        routeId: z.string().nullable(),
      }),
    )
    .parse(
      await run(sql`SELECT pd.id, ${offeringLabel} AS label, up.route_id AS "routeId"
        FROM university_program_departments pd ${offeringJoins}
        WHERE up.retired_at IS NULL
        ORDER BY lower(u.university_name), lower(d.name), pd.id`),
    );
  return { options };
}

// Route handlers: any staff member; 401 JSON (not a redirect) without a session.
type GetStaff = () => Promise<{ userId: number } | null>;

/** GET /api/employers?q&route&retired&page&pageSize: bad values fall back to the defaults. */
export function employersResponse(
  params: URLSearchParams,
  deps: {
    getStaff: GetStaff;
    list: (query: EmployerListQuery) => Promise<unknown>;
  },
) {
  return staffJson(deps.getStaff, () =>
    deps.list(employerListQuerySchema.parse(Object.fromEntries(params))),
  );
}

/** GET /api/employers/[employerId]: 404 for a bad or unknown id. */
export function employerResponse(
  id: string,
  deps: { getStaff: GetStaff; get: (id: string) => Promise<unknown> },
) {
  return staffJson(deps.getStaff, () => deps.get(id));
}

/** GET /api/employers/departments. */
export function departmentOptionsResponse(deps: {
  getStaff: GetStaff;
  list: () => Promise<unknown>;
}) {
  return staffJson(deps.getStaff, deps.list);
}

// ---------------------------------------------------------------- writes

type Saved = { id: string; version: number };
type WriteError =
  | "INVALID"
  | "DUPLICATE_NAME"
  | "STALE_VERSION"
  | "RETIRED"
  | "NOT_FOUND"
  | "INACTIVE_CHECKER"
  | "WEBSITE_LINE_REQUIRED"
  | "WEBSITE_LINE_CHARACTERS";
export type EmployerWriter = {
  create(input: {
    values: EmployerValues;
    userId: number;
  }): Promise<Saved | WriteError>;
  update(input: {
    id: bigint;
    version: number;
    values: EmployerValues;
    userId: number;
  }): Promise<Saved | WriteError>;
  setRetired(input: {
    id: bigint;
    version: number;
    retired: boolean;
    userId: number;
  }): Promise<Saved | WriteError>;
};

/** SQLSTATE from a plain driver error or the Prisma driver adapter's cause. */
const adapterCause = (error: unknown) =>
  prop(prop(prop(error, "meta"), "driverAdapterError"), "cause");
const pgCode = (error: unknown) =>
  prop(adapterCause(error), "originalCode") ?? prop(error, "code");
/**
 * The constraint name a plain driver reports, if it is a plain name. The Neon adapter drops the
 * field for a CHECK (23514), so the name is read from Postgres's fixed message for it, which
 * holds only the table and constraint names (the failing row is in `detail`, never read).
 */
const pgConstraint = (error: unknown) => {
  const name =
    prop(error, "constraint") ??
    prop(adapterCause(error), "constraint") ??
    checkName(prop(adapterCause(error), "message"));
  return typeof name === "string" && /^\w+$/.test(name) ? name : "-";
};
const checkName = (message: unknown) =>
  typeof message === "string"
    ? /^new row for relation "\w+" violates check constraint "(\w+)"$/.exec(
        message,
      )?.[1]
    : undefined;

/** 37.1 website CHECKs that have a field to point at (zod catches them first; these are the backstop). */
const websiteChecks = new Map<string, WriteError>([
  ["employers_website_ready", "WEBSITE_LINE_REQUIRED"],
  ["employers_website_line_chars", "WEBSITE_LINE_CHARACTERS"],
  // A retired row is never ticked: the save raced a retire.
  ["employers_website_active", "RETIRED"],
]);

/** Maps refusals the database makes to codes; database text never reaches the browser. */
async function mapped(
  save: () => Promise<Saved | WriteError>,
  log: (line: string) => void,
) {
  try {
    return await save();
  } catch (error) {
    // employers_company_name_key, the only unique key a save can hit (links are de-duplicated).
    if (isUniqueViolation(error)) return "DUPLICATE_NAME";
    // A route or offering gone (23503), a CHECK (23514) or the writer trigger (P0001).
    const code = pgCode(error);
    if (code === "23503" || code === "23514" || code === "P0001") {
      // Code and constraint only: the message can carry user data.
      const constraint = pgConstraint(error);
      log(`employers.refused code=${code} constraint=${constraint}`);
      return (code === "23514" && websiteChecks.get(constraint)) || "INVALID";
    }
    throw error;
  }
}

const savedRow = z
  .array(z.object({ id: z.string(), version: z.number().int() }))
  .max(1);
const lockedRow = z
  .array(
    z.object({
      version: z.number().int(),
      retired: z.boolean(),
      checkedBy: z.number().int(),
      departmentIds: z.array(z.string()),
    }),
  )
  .max(1);

/** FOR SHARE: a racing deactivation waits for this save, or commits first and this check fails. */
async function activeChecker(run: RunSql, userId: number) {
  const rows = await run(sql`SELECT true AS ok FROM users
    WHERE id = ${userId}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL
    FOR SHARE`);
  return rows.length === 1;
}

/** Every id is an offering of a live program; FOR SHARE OF up holds the program until commit. */
async function liveOfferings(run: RunSql, ids: string[]) {
  if (ids.length === 0) return true;
  const rows = await run(sql`SELECT pd.id FROM university_program_departments pd
    JOIN university_programs up ON up.id = pd.university_program_id
    WHERE pd.id = ANY(${ids}::text[]) AND up.retired_at IS NULL
    FOR SHARE OF up`);
  return rows.length === ids.length;
}

async function insertLinks(run: RunSql, id: string, v: EmployerValues) {
  await run(sql`INSERT INTO employer_routes (employer_id, route_id)
    SELECT ${id}::bigint, route FROM unnest(${v.routes}::text[]) AS route
    ON CONFLICT DO NOTHING`);
  if (v.departmentIds.length > 0)
    await run(sql`INSERT INTO employer_departments (employer_id, university_program_department_id)
      SELECT ${id}::bigint, dep FROM unnest(${v.departmentIds}::text[]) AS dep
      ON CONFLICT DO NOTHING`);
}

/** The row as it is now, locked for this transaction. */
async function lock(run: RunSql, id: bigint) {
  return lockedRow.parse(
    await run(sql`SELECT version, retired_at IS NOT NULL AS retired, checked_by AS "checkedBy",
        ARRAY(SELECT university_program_department_id FROM employer_departments
          WHERE employer_id = e.id) AS "departmentIds"
      FROM employers e WHERE id = ${id}::bigint FOR UPDATE`),
  )[0];
}

/** The 21.1 writer on a transaction runner (the database, or a rolled-back one in a probe). */
export function createEmployerWriter(
  transact: Transact,
  log: (line: string) => void = (line) => console.warn(line),
): EmployerWriter {
  return {
    create: ({ values: v, userId }) =>
      mapped(
        () =>
          transact(async (run) => {
            if (!(await activeChecker(run, v.checkedBy)))
              return "INACTIVE_CHECKER";
            if (!(await liveOfferings(run, v.departmentIds))) return "INVALID";
            const [saved] = savedRow.parse(
              await run(sql`INSERT INTO employers (company_name, field, region, jobs, partner_status,
                checked_by, checked_on, created_by, show_on_website, website_line)
              VALUES (${v.companyName}, ${v.field}, ${v.region}, ${v.jobs}::text[], ${v.partnerStatus},
                ${v.checkedBy}::int, ${v.checkedOn}::date, ${userId}::int,
                ${v.showOnWebsite}, ${v.websiteLine})
              RETURNING id::text AS id, version`),
            );
            await insertLinks(run, saved.id, v);
            return saved;
          }),
        log,
      ),

    update: ({ id, version, values: v, userId }) =>
      mapped(
        () =>
          transact(async (run) => {
            const row = await lock(run, id);
            if (!row) return "NOT_FOUND";
            if (row.retired) return "RETIRED";
            if (row.version !== version) return "STALE_VERSION";
            // An unchanged checker is kept even if deactivated since.
            if (
              row.checkedBy !== v.checkedBy &&
              !(await activeChecker(run, v.checkedBy))
            )
              return "INACTIVE_CHECKER";
            // A kept link may belong to a program retired since; a new one must be live.
            const added = v.departmentIds.filter(
              (dep) => !row.departmentIds.includes(dep),
            );
            if (!(await liveOfferings(run, added))) return "INVALID";
            const [saved] = savedRow.parse(
              await run(sql`UPDATE employers SET company_name = ${v.companyName}, field = ${v.field},
                region = ${v.region}, jobs = ${v.jobs}::text[], partner_status = ${v.partnerStatus},
                checked_by = ${v.checkedBy}::int, checked_on = ${v.checkedOn}::date,
                show_on_website = ${v.showOnWebsite}, website_line = ${v.websiteLine},
                version = version + 1, updated_by = ${userId}::int, updated_at = now()
              WHERE id = ${id}::bigint AND version = ${version}::int AND retired_at IS NULL
              RETURNING id::text AS id, version`),
            );
            // Links change only when the version-checked update matched.
            // Backstop only: the row is locked FOR UPDATE and its version checked above.
            if (!saved) return "STALE_VERSION";
            await run(sql`DELETE FROM employer_routes
            WHERE employer_id = ${id}::bigint AND route_id <> ALL(${v.routes}::text[])`);
            await run(sql`DELETE FROM employer_departments
            WHERE employer_id = ${id}::bigint
              AND university_program_department_id <> ALL(${v.departmentIds}::text[])`);
            await insertLinks(run, saved.id, v);
            return saved;
          }),
        log,
      ),

    setRetired: ({ id, version, retired, userId }) =>
      mapped(
        () =>
          transact(async (run) => {
            const row = await lock(run, id);
            if (!row) return "NOT_FOUND";
            // A double tap or two staff: already in that state is ok, no bump.
            if (row.retired === retired)
              return { id: id.toString(), version: row.version };
            if (row.version !== version) return "STALE_VERSION";
            const [saved] = savedRow.parse(
              await run(sql`UPDATE employers SET
                retired_at = CASE WHEN ${retired} THEN now() END,
                retired_by = CASE WHEN ${retired} THEN ${userId}::int END,
                -- 37.1: retiring unticks (CHECK employers_website_active) and keeps the line;
                -- a restored employer stays unticked until staff tick it again.
                show_on_website = false,
                version = version + 1, updated_by = ${userId}::int, updated_at = now()
              WHERE id = ${id}::bigint AND version = ${version}::int
              RETURNING id::text AS id, version`),
            );
            // Backstop only: the row is locked FOR UPDATE and its version checked above.
            return saved ?? "STALE_VERSION";
          }),
        log,
      ),
  };
}

export const dbEmployerWriter = createEmployerWriter(dbTransact);

// ---------------------------------------------------------------- actions

/** The first employers.errors key per field. */
function fieldErrors(
  error: z.ZodError,
): Partial<Record<EmployerFieldKey, string>> {
  const out: Partial<Record<EmployerFieldKey, string>> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && EMPLOYER_FIELD_KEYS.includes(key))
      out[key as EmployerFieldKey] ??= issue.message;
  }
  return out;
}

function result(saved: Saved | WriteError): EmployerActionResult {
  if (typeof saved !== "string") return { ok: true, ...saved };
  if (saved === "DUPLICATE_NAME")
    return {
      ok: false,
      code: saved,
      fieldErrors: { companyName: "DUPLICATE_NAME" },
    };
  if (saved === "WEBSITE_LINE_REQUIRED" || saved === "WEBSITE_LINE_CHARACTERS")
    return {
      ok: false,
      code: "INVALID",
      fieldErrors: {
        websiteLine:
          saved === "WEBSITE_LINE_REQUIRED"
            ? "websiteLineRequired"
            : "websiteCharacters",
      },
    };
  if (saved === "INACTIVE_CHECKER")
    return {
      ok: false,
      code: saved,
      fieldErrors: { checkedBy: "inactiveChecker" },
    };
  return { ok: false, code: saved };
}

/** The 21.1 Server Actions' logic; actions.ts binds requireStaff, dbEmployerWriter and the log. */
export function createEmployerActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  writer: EmployerWriter;
  log: (line: string) => void;
}) {
  /** `website` (create and update) is the consent trace: the tick, never the company or line text. */
  const logged = (
    action: string,
    userId: number,
    out: EmployerActionResult,
    website?: boolean,
  ) => {
    const site =
      website === undefined ? "" : ` website=${website ? "on" : "off"}`;
    if (out.ok)
      deps.log(
        `employers.${action} actor=${userId} employer=${out.id} version=${out.version}${site}`,
      );
    return out;
  };

  async function setRetired(input: EmployerVersionInput, retired: boolean) {
    const { userId } = await deps.requireStaff();
    const parsed = employerVersionInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" } as const;
    const saved = await deps.writer.setRetired({
      id: BigInt(parsed.data.id),
      version: parsed.data.version,
      retired,
      userId,
    });
    // Retire unticks and restore leaves it unticked, so both trace website=off.
    return logged(retired ? "retire" : "restore", userId, result(saved), false);
  }

  return {
    async createEmployer(input: EmployerInput): Promise<EmployerActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = employerInputSchema.safeParse(input);
      if (!parsed.success)
        return {
          ok: false,
          code: "INVALID",
          fieldErrors: fieldErrors(parsed.error),
        };
      const saved = await deps.writer.create({ values: parsed.data, userId });
      return logged("create", userId, result(saved), parsed.data.showOnWebsite);
    },

    async updateEmployer(
      input: EmployerUpdateInput,
    ): Promise<EmployerActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = employerUpdateInputSchema.safeParse(input);
      if (!parsed.success)
        return {
          ok: false,
          code: "INVALID",
          fieldErrors: fieldErrors(parsed.error),
        };
      const { id, version, ...values } = parsed.data;
      const saved = await deps.writer.update({
        id: BigInt(id),
        version,
        values,
        userId,
      });
      return logged("update", userId, result(saved), values.showOnWebsite);
    },

    retireEmployer: (
      input: EmployerVersionInput,
    ): Promise<EmployerActionResult> => setRetired(input, true),
    restoreEmployer: (
      input: EmployerVersionInput,
    ): Promise<EmployerActionResult> => setRetired(input, false),
  };
}
