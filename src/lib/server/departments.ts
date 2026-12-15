import "server-only";
import { z } from "zod";
import {
  DEPARTMENT_ID_PATTERN,
  createDepartmentInputSchema,
  deleteDepartmentInputSchema,
  linkDepartmentInputSchema,
  unlinkDepartmentInputSchema,
  renameDepartmentInputSchema,
  type CreateDepartmentInput,
  type CreateDepartmentResult,
  type DeleteDepartmentInput,
  type DeleteDepartmentResult,
  type DepartmentPageQuery,
  type DepartmentRef,
  type LinkDepartmentInput,
  type LinkDepartmentResult,
  type UnlinkDepartmentInput,
  type UnlinkDepartmentResult,
  type RenameDepartmentInput,
  type RenameDepartmentResult,
} from "@/features/universities/catalog-schemas";
import { isForeignKeyViolation, pdLinkInUse, programOf } from "./catalog";
import { oneRow, programSnapshot, storedProgram } from "./catalog-history";
import { Prisma } from "./generated/prisma/client";
import { isDeadlock, isUniqueViolation } from "./pg-errors";
import { runDb, type RunSql } from "./sql";

const sql = Prisma.sql;

// 26.5 Departments page. departments is (id, name UNIQUE) with no version: rename and delete
// compare on the name the client saw. Reads leave the role check to the route handlers.

const departmentRow = z.object({
  id: z.string(),
  name: z.string(),
  /** Distinct universities over every offering link, retired offerings included. */
  universityCount: z.number().int(),
  /** Distinct routes over the same links. */
  routeCount: z.number().int(),
  /** Links a student plan (university_assignments) or an employer uses. */
  inUseCount: z.number().int(),
  /** Offering links (university_program_departments); delete only at 0. */
  linkCount: z.number().int(),
});
const departmentLink = z.object({
  offeringId: z.string(),
  universityId: z.string(),
  universityName: z.string(),
  routeId: z.string().nullable(),
  /** The route's English name, else its code; null with no route. */
  routeName: z.string().nullable(),
  /** The offering's degree code (university_programs.degree); null when none. */
  degree: z.string().nullable(),
  /** The route's program type; null when it has none. */
  programType: z
    .object({
      id: z.string(),
      nameEn: z.string(),
      nameMm: z.string().nullable(),
    })
    .nullable(),
  /** university_programs.version: link and unlink send it back. */
  version: z.number().int(),
  retired: z.boolean(),
  /** A student plan or an employer uses this link. */
  inUse: z.boolean(),
});
const departmentRef = z.object({ id: z.string(), name: z.string() });

export type DepartmentListRow = z.infer<typeof departmentRow>;
export type DepartmentListPage = {
  rows: DepartmentListRow[];
  total: number;
  page: number;
  pageSize: number;
};
export type DepartmentDetail = {
  department: DepartmentRef;
  links: z.infer<typeof departmentLink>[];
};

/** A case-insensitive name match on departments d, or TRUE with no search. */
function nameWhere(q: string) {
  const search = q.normalize("NFC").trim();
  if (!search) return sql`TRUE`;
  // ILIKE's escape character is a backslash; the typed text matches literally.
  return sql`d.name ILIKE ${`%${search.replace(/[\\%_]/g, "\\$&")}%`}`;
}

/** One page of departments A to Z (ignoring case), with link counts, and the total matching the search. */
export async function listDepartmentPage(
  query: DepartmentPageQuery,
  run: RunSql = runDb,
): Promise<DepartmentListPage> {
  const where = nameWhere(query.q);
  const [rows, total] = await Promise.all([
    run(sql`
      SELECT d.id, d.name::text AS name,
        count(DISTINCT o.university_id)::int AS "universityCount",
        count(DISTINCT o.route_id)::int AS "routeCount",
        count(pd.id) FILTER (WHERE ${pdLinkInUse})::int AS "inUseCount",
        count(pd.id)::int AS "linkCount"
      FROM departments d
        LEFT JOIN university_program_departments pd ON pd.department_id = d.id
        LEFT JOIN university_programs o ON o.id = pd.university_program_id
      WHERE ${where}
      GROUP BY d.id, d.name
      ORDER BY lower(d.name), d.name
      LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`),
    run(sql`SELECT count(*)::int AS total FROM departments d WHERE ${where}`),
  ]);
  return {
    rows: z.array(departmentRow).parse(rows),
    total: oneRow(z.object({ total: z.number().int() }), total).total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/** One department and every offering that links it (retired ones too); null for a bad or unknown id. */
export async function getDepartment(
  id: string,
  run: RunSql = runDb,
): Promise<DepartmentDetail | null> {
  if (!DEPARTMENT_ID_PATTERN.test(id)) return null;
  const [department, links] = await Promise.all([
    run(sql`SELECT id, name::text AS name FROM departments WHERE id = ${id}`),
    run(sql`
      SELECT o.id AS "offeringId", o.university_id::text AS "universityId",
        u.university_name::text AS "universityName", o.route_id AS "routeId",
        COALESCE(r.name_en, r.code::text) AS "routeName", o.degree::text AS degree,
        ${programOf} AS "programType", o.version,
        o.retired_at IS NOT NULL AS retired, ${pdLinkInUse} AS "inUse"
      FROM university_program_departments pd
        JOIN university_programs o ON o.id = pd.university_program_id
        JOIN universities u ON u.id = o.university_id
        LEFT JOIN routes r ON r.id = o.route_id
        LEFT JOIN program_types p ON p.id = r.program_type_id
      WHERE pd.department_id = ${id}
      ORDER BY lower(u.university_name), u.id, r.sort_order NULLS LAST, o.route_id, o.degree, o.id`),
  ]);
  const row = z.array(departmentRef).max(1).parse(department)[0];
  if (!row) return null;
  return { department: row, links: z.array(departmentLink).parse(links) };
}

/** Most departments one offering may link (the offering dialog's limit). */
export const MAX_OFFERING_DEPARTMENTS = 20;

const departmentOffering = z.object({
  offeringId: z.string(),
  routeId: z.string().nullable(),
  routeName: z.string().nullable(),
  degree: z.string().nullable(),
  programType: departmentLink.shape.programType,
  version: z.number().int(),
  /** Departments the offering links now (at most MAX_OFFERING_DEPARTMENTS). */
  departmentCount: z.number().int(),
  /** This department is linked to the offering. */
  linked: z.boolean(),
});
export type DepartmentOfferings = {
  offerings: z.infer<typeof departmentOffering>[];
};

/**
 * The link picker: one university's live offerings, each with whether this department is linked;
 * null for a bad or unknown department or an unknown university.
 */
export async function listDepartmentOfferings(
  departmentId: string,
  universityId: bigint,
  run: RunSql = runDb,
): Promise<DepartmentOfferings | null> {
  if (!DEPARTMENT_ID_PATTERN.test(departmentId)) return null;
  const [found, offerings] = await Promise.all([
    run(sql`
      SELECT EXISTS (SELECT 1 FROM departments WHERE id = ${departmentId}) AS department,
        EXISTS (SELECT 1 FROM universities WHERE id = ${universityId}::bigint) AS university`),
    run(sql`
      SELECT o.id AS "offeringId", o.route_id AS "routeId",
        COALESCE(r.name_en, r.code::text) AS "routeName", o.degree::text AS degree,
        ${programOf} AS "programType", o.version,
        (SELECT count(*)::int FROM university_program_departments x
          WHERE x.university_program_id = o.id) AS "departmentCount",
        EXISTS (SELECT 1 FROM university_program_departments x
          WHERE x.university_program_id = o.id AND x.department_id = ${departmentId}) AS linked
      FROM university_programs o
        LEFT JOIN routes r ON r.id = o.route_id
        LEFT JOIN program_types p ON p.id = r.program_type_id
      WHERE o.university_id = ${universityId}::bigint AND o.retired_at IS NULL
      ORDER BY r.sort_order NULLS LAST, o.route_id, o.degree, o.id`),
  ]);
  const exists = oneRow(
    z.object({ department: z.boolean(), university: z.boolean() }),
    found,
  );
  if (!exists.department || !exists.university) return null;
  return { offerings: z.array(departmentOffering).parse(offerings) };
}

type Stale = { stale: DepartmentRef };
type LinkInput = {
  departmentId: string;
  expectedName: string;
  offeringId: string;
  expectedVersion: number;
  /** From the verified session. */
  userId: number;
};
type UnlinkInput = Omit<LinkInput, "expectedName">;

export type DepartmentWriter = {
  /** A new department with a random id; DUPLICATE_NAME when any department has the name in any case. */
  create(input: { name: string }): Promise<DepartmentRef | "DUPLICATE_NAME">;
  /** Only while the name is still expectedName; another department's name (any case) is refused. */
  rename(input: {
    id: string;
    expectedName: string;
    name: string;
    /** From the verified session: the editor of every offering the rename touches. */
    userId: number;
  }): Promise<DepartmentRef | Stale | "DUPLICATE_NAME" | "NOT_FOUND">;
  /** Only at expectedName and with no offering links, in one statement. */
  remove(input: {
    id: string;
    expectedName: string;
  }): Promise<"DELETED" | Stale | "IN_USE" | "NOT_FOUND">;
  /**
   * Links the department to a live offering at expectedVersion, while its name is expectedName and
   * the offering links fewer than MAX_OFFERING_DEPARTMENTS; bumps the offering's version and writes
   * its history row, in one statement. A retired offering is INVALID.
   */
  link(
    input: LinkInput,
  ): Promise<
    | { version: number }
    | "STALE"
    | "NOT_FOUND"
    | "ALREADY_LINKED"
    | "LIMIT"
    | "INVALID"
  >;
  /** Removes the link at expectedVersion unless a plan or an employer uses it; version and history as link. */
  unlink(
    input: UnlinkInput,
  ): Promise<{ version: number } | "STALE" | "NOT_FOUND" | "IN_USE">;
};

const versionRow = z.object({ version: z.number().int() });
const linkNow = z.object({
  offeringVersion: z.number().int().nullable(),
  retired: z.boolean().nullable(),
  departmentName: z.string().nullable(),
  linked: z.boolean(),
  count: z.number().int(),
});
const unlinkNow = z.object({
  offeringVersion: z.number().int().nullable(),
  departmentFound: z.boolean(),
  linked: z.boolean(),
  inUse: z.boolean(),
});

/**
 * The offering's history row (17.4), as a dialog save writes it: before = the row in the statement's
 * snapshot, after = the saved row s with `departments` as the new list. Built inside the statement.
 */
const offeringHistory = (userId: number, departments: Prisma.Sql) => sql`
  INSERT INTO university_histories (university_id, university_program_id, before, after, changed_by)
  SELECT s.university_id, s.id,
    (SELECT ${programSnapshot("o", storedProgram("o"))} FROM university_programs o WHERE o.id = s.id),
    ${programSnapshot("s", { ...storedProgram("s"), departments })}, ${userId}::int
  FROM saved s`;

const renameNow = z.object({
  current: z.string().nullable(),
  duplicate: z.boolean(),
});
const removeNow = z.object({
  current: z.string().nullable(),
  linked: z.boolean(),
});

export function createDepartmentWriter(run: RunSql): DepartmentWriter {
  return {
    async create({ name }) {
      let rows: unknown[];
      try {
        // Not the sha256-of-name id saveProgram uses: after a rename that id may be taken.
        rows = await run(sql`
          INSERT INTO departments (id, name)
          SELECT 'dep-' || left(md5(gen_random_uuid()::text), 16), ${name}::text
          WHERE NOT EXISTS (SELECT 1 FROM departments WHERE lower(name) = lower(${name}::text))
          RETURNING id, name::text AS name`);
      } catch (error) {
        // Two adds racing for one exact name: the unique index refuses the second.
        if (isUniqueViolation(error)) return "DUPLICATE_NAME";
        throw error;
      }
      return z.array(departmentRef).max(1).parse(rows)[0] ?? "DUPLICATE_NAME";
    },

    async rename({ id, expectedName, name, userId }) {
      // The rename locks the department, then its offerings; an offering save locks them the other
      // way round, so Postgres may pick this statement as a deadlock victim (rolled back whole).
      const statement = sql`
          WITH saved AS (
            UPDATE departments SET name = ${name}::text
            WHERE id = ${id} AND name = ${expectedName}::text
              AND NOT EXISTS (SELECT 1 FROM departments
                WHERE lower(name) = lower(${name}::text) AND id <> ${id})
            RETURNING id, name::text AS name
          ), bumped AS (
            -- An open offering dialog holding the old name then saves STALE_VERSION.
            UPDATE university_programs o SET version = o.version + 1, updated_by = ${userId}::int, updated_at = now()
            WHERE EXISTS (SELECT 1 FROM saved) AND ${name}::text <> ${expectedName}::text
              AND o.id IN (SELECT pd.university_program_id FROM university_program_departments pd
                WHERE pd.department_id = ${id})
          )
          SELECT id, name FROM saved`;
      let rows: unknown[] | undefined;
      for (let attempt = 0; rows === undefined; attempt++) {
        try {
          rows = await run(statement);
        } catch (error) {
          if (isUniqueViolation(error)) return "DUPLICATE_NAME";
          if (attempt < 2 && isDeadlock(error)) continue;
          throw error;
        }
      }
      const saved = z.array(departmentRef).max(1).parse(rows)[0];
      if (saved) return saved;
      // Nothing written: a fresh read says why.
      const now = oneRow(
        renameNow,
        await run(sql`
          SELECT (SELECT name::text FROM departments WHERE id = ${id}) AS current,
            EXISTS (SELECT 1 FROM departments
              WHERE lower(name) = lower(${name}::text) AND id <> ${id}) AS duplicate`),
      );
      if (now.current === null) return "NOT_FOUND";
      if (now.current === expectedName && now.duplicate)
        return "DUPLICATE_NAME";
      return { stale: { id, name: now.current } };
    },

    async remove({ id, expectedName }) {
      let rows: unknown[];
      try {
        rows = await run(sql`
          DELETE FROM departments d WHERE d.id = ${id} AND d.name = ${expectedName}::text
            AND NOT EXISTS (SELECT 1 FROM university_program_departments pd WHERE pd.department_id = d.id)
          RETURNING d.id`);
      } catch (error) {
        // A link added after this statement's snapshot: the FK refuses the delete.
        if (isForeignKeyViolation(error)) return "IN_USE";
        throw error;
      }
      if (rows.length > 0) return "DELETED";
      const now = oneRow(
        removeNow,
        await run(sql`
          SELECT (SELECT name::text FROM departments WHERE id = ${id}) AS current,
            EXISTS (SELECT 1 FROM university_program_departments WHERE department_id = ${id}) AS linked`),
      );
      if (now.current === null) return "NOT_FOUND";
      // Links first: a stale page that missed a link learns why it cannot delete.
      if (now.linked) return "IN_USE";
      return { stale: { id, name: now.current } };
    },

    async link({
      departmentId,
      expectedName,
      offeringId,
      expectedVersion,
      userId,
    }) {
      // The offering's row lock orders this against any other save of it: a concurrent save that
      // bumped the version leaves this UPDATE with no row, so only one of them passes.
      let rows: unknown[];
      try {
        rows = await run(sql`
          WITH dep AS (
            SELECT id, name FROM departments WHERE id = ${departmentId} AND name = ${expectedName}::text
          ), existing_links AS (
            SELECT count(*) AS n, bool_or(department_id = ${departmentId}) AS linked
            FROM university_program_departments WHERE university_program_id = ${offeringId}
          ), saved AS (
            UPDATE university_programs SET version = version + 1, updated_by = ${userId}::int, updated_at = now()
            WHERE id = ${offeringId} AND version = ${expectedVersion}::int AND retired_at IS NULL
              AND EXISTS (SELECT 1 FROM dep)
              AND NOT COALESCE((SELECT linked FROM existing_links), false)
              AND (SELECT n FROM existing_links) < ${MAX_OFFERING_DEPARTMENTS}
            RETURNING *
          ), linked AS (
            -- A random id: one built from the name could be taken after a rename.
            INSERT INTO university_program_departments (id, university_program_id, department_id)
            SELECT 'upd-' || left(md5(gen_random_uuid()::text), 16), s.id, d.id FROM saved s, dep d
          ), history AS (${offeringHistory(
            userId,
            sql`ARRAY(SELECT x FROM unnest(${storedProgram("s").departments}
              || ARRAY(SELECT name::text FROM dep)) AS x ORDER BY 1)`,
          )})
          SELECT version FROM saved`);
      } catch (error) {
        // Linked by a statement this one's snapshot missed: the unique pair refuses.
        if (isUniqueViolation(error)) return "ALREADY_LINKED";
        // The department or offering was deleted meanwhile.
        if (isForeignKeyViolation(error)) return "NOT_FOUND";
        throw error;
      }
      const saved = z.array(versionRow).max(1).parse(rows)[0];
      if (saved) return saved;
      const now = oneRow(
        linkNow,
        await run(sql`
          SELECT (SELECT version FROM university_programs WHERE id = ${offeringId}) AS "offeringVersion",
            (SELECT retired_at IS NOT NULL FROM university_programs WHERE id = ${offeringId}) AS retired,
            (SELECT name::text FROM departments WHERE id = ${departmentId}) AS "departmentName",
            EXISTS (SELECT 1 FROM university_program_departments
              WHERE university_program_id = ${offeringId} AND department_id = ${departmentId}) AS linked,
            (SELECT count(*)::int FROM university_program_departments
              WHERE university_program_id = ${offeringId}) AS count`),
      );
      if (now.offeringVersion === null || now.departmentName === null)
        return "NOT_FOUND";
      if (
        now.offeringVersion !== expectedVersion ||
        now.departmentName !== expectedName
      )
        return "STALE";
      if (now.retired) return "INVALID";
      if (now.linked) return "ALREADY_LINKED";
      if (now.count >= MAX_OFFERING_DEPARTMENTS) return "LIMIT";
      return "STALE";
    },

    async unlink({ departmentId, offeringId, expectedVersion, userId }) {
      let rows: unknown[];
      try {
        rows = await run(sql`
          WITH link AS (
            SELECT pd.id, ${pdLinkInUse} AS in_use FROM university_program_departments pd
            WHERE pd.university_program_id = ${offeringId} AND pd.department_id = ${departmentId}
          ), saved AS (
            UPDATE university_programs SET version = version + 1, updated_by = ${userId}::int, updated_at = now()
            WHERE id = ${offeringId} AND version = ${expectedVersion}::int
              AND EXISTS (SELECT 1 FROM link) AND NOT EXISTS (SELECT 1 FROM link WHERE in_use)
            RETURNING *
          ), unlinked AS (
            DELETE FROM university_program_departments
            WHERE id IN (SELECT id FROM link) AND EXISTS (SELECT 1 FROM saved)
          ), history AS (${offeringHistory(
            userId,
            sql`ARRAY(SELECT d.name::text FROM university_program_departments pd
              JOIN departments d ON d.id = pd.department_id
              WHERE pd.university_program_id = s.id AND pd.department_id <> ${departmentId}
              ORDER BY 1)`,
          )})
          SELECT version FROM saved`);
      } catch (error) {
        // A plan or employer took the link after this statement's snapshot: the FK refuses.
        if (isForeignKeyViolation(error)) return "IN_USE";
        throw error;
      }
      const saved = z.array(versionRow).max(1).parse(rows)[0];
      if (saved) return saved;
      const now = oneRow(
        unlinkNow,
        await run(sql`
          SELECT (SELECT version FROM university_programs WHERE id = ${offeringId}) AS "offeringVersion",
            EXISTS (SELECT 1 FROM departments WHERE id = ${departmentId}) AS "departmentFound",
            EXISTS (SELECT 1 FROM university_program_departments pd
              WHERE pd.university_program_id = ${offeringId} AND pd.department_id = ${departmentId}) AS linked,
            EXISTS (SELECT 1 FROM university_program_departments pd
              WHERE pd.university_program_id = ${offeringId} AND pd.department_id = ${departmentId}
                AND ${pdLinkInUse}) AS "inUse"`),
      );
      if (now.offeringVersion === null || !now.departmentFound)
        return "NOT_FOUND";
      if (now.offeringVersion !== expectedVersion) return "STALE";
      if (!now.linked) return "NOT_FOUND";
      if (now.inUse) return "IN_USE";
      return "STALE";
    },
  };
}

export const dbDepartmentWriter: DepartmentWriter =
  createDepartmentWriter(runDb);

/** The 26.5 Server Actions' logic; src/features/departments/actions.ts binds requireStaff, the writer and the log. */
export function createDepartmentActions(deps: {
  /** Redirects (throws) for signed-out and non-staff callers. */
  requireStaff: () => Promise<{ userId: number }>;
  writer: DepartmentWriter;
  log: (line: string) => void;
}) {
  return {
    async createDepartment(
      input: CreateDepartmentInput,
    ): Promise<CreateDepartmentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = createDepartmentInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const created = await deps.writer.create(parsed.data);
      if (typeof created === "string") return { ok: false, code: created };
      // shortcut: no history table for departments; the log names actor and id only.
      deps.log(
        `catalog.department_create actor=${userId} department=${created.id}`,
      );
      return { ok: true, department: created };
    },

    async renameDepartment(
      input: RenameDepartmentInput,
    ): Promise<RenameDepartmentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = renameDepartmentInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const saved = await deps.writer.rename({ ...parsed.data, userId });
      if (typeof saved === "string") return { ok: false, code: saved };
      if ("stale" in saved)
        return { ok: false, code: "STALE", current: saved.stale };
      deps.log(
        `catalog.department_rename actor=${userId} department=${saved.id}`,
      );
      return { ok: true, department: saved };
    },

    async deleteDepartment(
      input: DeleteDepartmentInput,
    ): Promise<DeleteDepartmentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = deleteDepartmentInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const result = await deps.writer.remove(parsed.data);
      if (typeof result === "object")
        return { ok: false, code: "STALE", current: result.stale };
      if (result !== "DELETED") return { ok: false, code: result };
      deps.log(
        `catalog.department_delete actor=${userId} department=${parsed.data.id}`,
      );
      return { ok: true };
    },

    async linkDepartment(
      input: LinkDepartmentInput,
    ): Promise<LinkDepartmentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = linkDepartmentInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const result = await deps.writer.link({ ...parsed.data, userId });
      if (typeof result === "string") return { ok: false, code: result };
      deps.log(
        `catalog.department_link actor=${userId} department=${parsed.data.departmentId} offering=${parsed.data.offeringId} version=${result.version}`,
      );
      return { ok: true, version: result.version };
    },

    async unlinkDepartment(
      input: UnlinkDepartmentInput,
    ): Promise<UnlinkDepartmentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = unlinkDepartmentInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const result = await deps.writer.unlink({ ...parsed.data, userId });
      if (typeof result === "string") return { ok: false, code: result };
      deps.log(
        `catalog.department_unlink actor=${userId} department=${parsed.data.departmentId} offering=${parsed.data.offeringId} version=${result.version}`,
      );
      return { ok: true, version: result.version };
    },
  };
}

export type DepartmentActions = ReturnType<typeof createDepartmentActions>;
