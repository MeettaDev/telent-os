import "server-only";
import { z } from "zod";
import {
  createProgramTypeInputSchema,
  deleteProgramTypeInputSchema,
  saveProgramTypeInputSchema,
  setRouteProgramInputSchema,
  PROGRAM_TYPE_CODE_PATTERN,
  type CreateProgramTypeInput,
  type CreateProgramTypeResult,
  type DeleteProgramTypeInput,
  type DeleteProgramTypeResult,
  type ProgramRef,
  type SaveProgramTypeInput,
  type SaveProgramTypeResult,
  type SetRouteProgramInput,
  type SetRouteProgramResult,
} from "@/features/universities/catalog-schemas";
import { oneRow, runDb, type RunSql } from "./catalog-history";
import { Prisma } from "./generated/prisma/client";
import {
  isCheckViolation,
  isForeignKeyViolation,
  isUniqueViolation,
  prop,
} from "./pg-errors";

const sql = Prisma.sql;

// 26.1: program types (the Programs page) and the route's program. Reads leave the role check to
// the route handlers; writes run only through createProgramTypeActions, which checks it first.

const isoOrNull = z
  .date()
  .nullable()
  .transform((date) => date?.toISOString() ?? null);
const saveRow = z.object({
  version: z.number().int().nullable(),
  found: z.boolean(),
});

const programTypeRow = z.object({
  id: z.string(),
  code: z.string(),
  nameEn: z.string(),
  nameMm: z.string().nullable(),
  active: z.boolean(),
  sortOrder: z.number().int().nullable(),
  version: z.number().int(),
  routeCount: z.number().int(),
  updatedAt: isoOrNull,
  updatedByName: z.string().nullable(),
});
const programRouteRow = z.object({
  id: z.string(),
  code: z.string(),
  nameEn: z.string().nullable(),
  nameMm: z.string().nullable(),
  active: z.boolean(),
});
const programCandidateRow = programRouteRow.extend({
  programTypeId: z.string().nullable(),
  programName: z.string().nullable(),
});

export type ProgramTypeList = { rows: z.infer<typeof programTypeRow>[] };
export type ProgramTypeDetail = {
  program: z.infer<typeof programTypeRow>;
  routes: z.infer<typeof programRouteRow>[];
  candidates: z.infer<typeof programCandidateRow>[];
};

/** The editor's name only: staff ids and emails never leave the server. */
const programTypeSelect = sql`
  SELECT p.id, p.code, p.name_en AS "nameEn", p.name_mm AS "nameMm", p.active,
    p.sort_order AS "sortOrder", p.version,
    (SELECT count(*)::int FROM routes r WHERE r.program_type_id = p.id) AS "routeCount",
    p.updated_at AS "updatedAt", u.name::text AS "updatedByName"
  FROM program_types p LEFT JOIN users u ON u.id = p.updated_by`;

/** Every program type, inactive ones too, by sort order (nulls last), then English name. No paging: a handful of rows. */
export async function listProgramTypes(
  run: RunSql = runDb,
): Promise<ProgramTypeList> {
  const rows = await run(
    sql`${programTypeSelect} ORDER BY p.sort_order NULLS LAST, lower(p.name_en), p.id`,
  );
  return { rows: z.array(programTypeRow).parse(rows) };
}

/** One program, its routes, and every route not in it (unconnected first); null for an unknown id. */
export async function getProgramType(
  id: string,
  run: RunSql = runDb,
): Promise<ProgramTypeDetail | null> {
  if (!PROGRAM_TYPE_CODE_PATTERN.test(id)) return null;
  const [program, routes, candidates] = await Promise.all([
    run(sql`${programTypeSelect} WHERE p.id = ${id}`),
    run(sql`
      SELECT r.id, r.code::text, r.name_en AS "nameEn", r.name_mm AS "nameMm", r.active
      FROM routes r WHERE r.program_type_id = ${id}
      ORDER BY r.sort_order NULLS LAST, r.id`),
    run(sql`
      SELECT r.id, r.code::text, r.name_en AS "nameEn", r.name_mm AS "nameMm", r.active,
        r.program_type_id AS "programTypeId", p.name_en AS "programName"
      FROM routes r LEFT JOIN program_types p ON p.id = r.program_type_id
      WHERE r.program_type_id IS DISTINCT FROM ${id}
      ORDER BY r.program_type_id IS NOT NULL, r.sort_order NULLS LAST, r.id`),
  ]);
  const row = z.array(programTypeRow).max(1).parse(program)[0];
  if (!row) return null;
  return {
    program: row,
    routes: z.array(programRouteRow).parse(routes),
    candidates: z.array(programCandidateRow).parse(candidates),
  };
}

/** userId comes from the verified session, never from input. */
type Actor = { userId: number };
type NewProgramType = z.infer<typeof createProgramTypeInputSchema> & Actor;
type SavedProgramType = z.infer<typeof saveProgramTypeInputSchema> & Actor;
type RouteProgramMove = z.infer<typeof setRouteProgramInputSchema> & Actor;

export type ProgramTypeWriter = {
  /** id = code, active, version 1; sortOrder null = after the last program. */
  create(
    input: NewProgramType,
  ): Promise<
    | { id: string; version: number }
    | "DUPLICATE_CODE"
    | "DUPLICATE_NAME"
    | "INVALID"
  >;
  /** Names, sort order and active at version; bumps it. */
  save(
    input: SavedProgramType,
  ): Promise<
    | { version: number }
    | "STALE_VERSION"
    | "NOT_FOUND"
    | "DUPLICATE_NAME"
    | "INVALID"
  >;
  /** Deletes only at version and with no routes, in one statement. */
  remove(input: {
    id: string;
    version: number;
  }): Promise<"DELETED" | "HAS_ROUTES" | "STALE_VERSION" | "NOT_FOUND">;
  /**
   * Compare-and-set of the route's program (both columns), only while it is still expectedFrom and
   * the target exists and is active. Sets the route's editor and time; never its version (the
   * settings save no longer writes the program, so the two cannot overwrite each other).
   */
  setRouteProgram(
    input: RouteProgramMove,
  ): Promise<
    | { program: ProgramRef | null }
    | { changed: ProgramRef | null }
    | "PROGRAM_INACTIVE"
    | "NOT_FOUND"
  >;
};

/**
 * Which unique key a 23505 hit: the English name (program_types_name_en_lower_key) or the code
 * (pkey, code key, program_types_code_lower_key). The Neon adapter reports the key's columns
 * ("lower(name_en)"), a plain driver the constraint name, Prisma P2002 the target.
 */
function duplicateOf(error: unknown): "DUPLICATE_CODE" | "DUPLICATE_NAME" {
  const cause = prop(prop(prop(error, "meta"), "driverAdapterError"), "cause");
  const constraint = prop(cause, "constraint");
  const named = [
    prop(error, "constraint"),
    prop(cause, "constraint"),
    prop(constraint, "index"),
    prop(constraint, "fields"),
    prop(prop(error, "meta"), "target"),
  ].flat();
  return named.some(
    (name) => typeof name === "string" && name.includes("name_en"),
  )
    ? "DUPLICATE_NAME"
    : "DUPLICATE_CODE";
}

const nameRow = z.object({ id: z.string(), nameEn: z.string().nullable() });
const routeNowRow = z.object({
  found: z.boolean(),
  currentId: z.string().nullable(),
  currentName: z.string().nullable(),
  /** The target's active flag; null when the target is unknown (or no target). */
  targetActive: z.boolean().nullable(),
});
const deleteRow = z.object({
  deleted: z.boolean(),
  current: z.number().int().nullable(),
  hasRoutes: z.boolean(),
});

export function createProgramTypeWriter(run: RunSql): ProgramTypeWriter {
  return {
    async create({ code, nameEn, nameMm, sortOrder, userId }) {
      let rows: unknown[];
      try {
        rows = await run(sql`
          INSERT INTO program_types (id, code, name_en, name_mm, active, sort_order, version, updated_by, updated_at)
          VALUES (${code}, ${code}, ${nameEn}::text, ${nameMm}::text, true,
            COALESCE(${sortOrder}::int, (SELECT COALESCE(max(sort_order), 0) + 1 FROM program_types)),
            1, ${userId}::int, now())
          RETURNING id, version`);
      } catch (error) {
        // Caught here, so two adds racing for one code or name cannot slip past.
        if (isUniqueViolation(error)) return duplicateOf(error);
        // Backstop for the program_types CHECKs; zod refuses these first.
        if (isCheckViolation(error)) return "INVALID";
        throw error;
      }
      return oneRow(
        z.object({ id: z.string(), version: z.number().int() }),
        rows,
      );
    },

    async save({ id, version, nameEn, nameMm, sortOrder, active, userId }) {
      let rows: unknown[];
      try {
        // A concurrent save waits on the row lock, then sees the bumped version and updates nothing.
        rows = await run(sql`
          WITH saved AS (
            UPDATE program_types SET name_en = ${nameEn}::text, name_mm = ${nameMm}::text, sort_order = ${sortOrder}::int,
              active = ${active}, version = version + 1, updated_by = ${userId}::int, updated_at = now()
            WHERE id = ${id} AND version = ${version}::int
            RETURNING version
          )
          SELECT (SELECT version FROM saved) AS version,
            EXISTS (SELECT 1 FROM program_types WHERE id = ${id}) AS found`);
      } catch (error) {
        // Only the English name can collide: the code never changes.
        if (isUniqueViolation(error)) return "DUPLICATE_NAME";
        if (isCheckViolation(error)) return "INVALID";
        throw error;
      }
      const row = oneRow(saveRow, rows);
      if (row.version !== null) return { version: row.version };
      return row.found ? "STALE_VERSION" : "NOT_FOUND";
    },

    async remove({ id, version }) {
      let rows: unknown[];
      try {
        rows = await run(sql`
          WITH deleted AS (
            DELETE FROM program_types p WHERE p.id = ${id} AND p.version = ${version}::int
              AND NOT EXISTS (SELECT 1 FROM routes r WHERE r.program_type_id = p.id)
            RETURNING p.id
          )
          SELECT EXISTS (SELECT 1 FROM deleted) AS deleted,
            (SELECT version FROM program_types WHERE id = ${id}) AS current,
            EXISTS (SELECT 1 FROM routes WHERE program_type_id = ${id}) AS "hasRoutes"`);
      } catch (error) {
        // A route connected after this statement's snapshot: the FK refuses the delete.
        if (isForeignKeyViolation(error)) return "HAS_ROUTES";
        throw error;
      }
      const row = oneRow(deleteRow, rows);
      if (row.deleted) return "DELETED";
      if (row.current === null) return "NOT_FOUND";
      // Routes first: a stale modal that missed a connect learns why it cannot delete.
      if (row.hasRoutes) return "HAS_ROUTES";
      return "STALE_VERSION";
    },

    async setRouteProgram({ routeId, expectedFrom, to, userId }) {
      let rows: unknown[];
      try {
        // program_type text = the program's code = its id (program_types_id_is_code), so both
        // columns take `to`; routes_program_type_sync refuses any other pair.
        rows = await run(sql`
          UPDATE routes SET program_type_id = ${to}::text, program_type = ${to}::text,
            updated_by = ${userId}::int, updated_at = now()
          WHERE id = ${routeId} AND program_type_id IS NOT DISTINCT FROM ${expectedFrom}::text
            AND (${to}::text IS NULL OR EXISTS (SELECT 1 FROM program_types WHERE id = ${to}::text AND active))
          RETURNING id, (SELECT name_en FROM program_types WHERE id = ${to}::text) AS "nameEn"`);
      } catch (error) {
        // The target was deleted after the check.
        if (isForeignKeyViolation(error)) return "NOT_FOUND";
        throw error;
      }
      const updated = z.array(nameRow).max(1).parse(rows)[0];
      if (updated) {
        return {
          program:
            to === null || updated.nameEn === null
              ? null
              : { id: to, nameEn: updated.nameEn },
        };
      }
      // Nothing written: read where the route is now (a fresh snapshot) to say why.
      const now = oneRow(
        routeNowRow,
        await run(sql`
          SELECT EXISTS (SELECT 1 FROM routes WHERE id = ${routeId}) AS found,
            (SELECT r.program_type_id FROM routes r WHERE r.id = ${routeId}) AS "currentId",
            (SELECT p.name_en FROM routes r LEFT JOIN program_types p ON p.id = r.program_type_id
              WHERE r.id = ${routeId}) AS "currentName",
            (SELECT active FROM program_types WHERE id = ${to}::text) AS "targetActive"`),
      );
      if (!now.found) return "NOT_FOUND";
      const current =
        now.currentId === null
          ? null
          : { id: now.currentId, nameEn: now.currentName ?? now.currentId };
      if (now.currentId !== expectedFrom) return { changed: current };
      if (to !== null && now.targetActive === null) return "NOT_FOUND";
      if (now.targetActive === false) return "PROGRAM_INACTIVE";
      // Moved and moved back meanwhile: the client refetches.
      return { changed: current };
    },
  };
}

export const dbProgramTypeWriter: ProgramTypeWriter =
  createProgramTypeWriter(runDb);

const logId = (id: string | null) => id ?? "none";

/** The 26.1 Server Actions' logic; actions.ts binds requireStaff, dbProgramTypeWriter and the log. */
export function createProgramTypeActions(deps: {
  /** Redirects (throws) for signed-out and non-staff callers. */
  requireStaff: () => Promise<{ userId: number }>;
  writer: ProgramTypeWriter;
  log: (line: string) => void;
}) {
  return {
    async createProgramType(
      input: CreateProgramTypeInput,
    ): Promise<CreateProgramTypeResult> {
      const { userId } = await deps.requireStaff();
      const parsed = createProgramTypeInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const created = await deps.writer.create({ ...parsed.data, userId });
      if (typeof created === "string") return { ok: false, code: created };
      // shortcut: last editor only, no history, as routes (17.2)
      deps.log(
        `catalog.program_type_create actor=${userId} program=${created.id}`,
      );
      return { ok: true, ...created };
    },

    async saveProgramType(
      input: SaveProgramTypeInput,
    ): Promise<SaveProgramTypeResult> {
      const { userId } = await deps.requireStaff();
      const parsed = saveProgramTypeInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const saved = await deps.writer.save({ ...parsed.data, userId });
      if (typeof saved === "string") return { ok: false, code: saved };
      deps.log(
        `catalog.program_type_save actor=${userId} program=${parsed.data.id} version=${saved.version}`,
      );
      return { ok: true, version: saved.version };
    },

    async deleteProgramType(
      input: DeleteProgramTypeInput,
    ): Promise<DeleteProgramTypeResult> {
      const { userId } = await deps.requireStaff();
      const parsed = deleteProgramTypeInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const result = await deps.writer.remove(parsed.data);
      if (result !== "DELETED") return { ok: false, code: result };
      deps.log(
        `catalog.program_type_delete actor=${userId} program=${parsed.data.id}`,
      );
      return { ok: true };
    },

    async setRouteProgram(
      input: SetRouteProgramInput,
    ): Promise<SetRouteProgramResult> {
      const { userId } = await deps.requireStaff();
      const parsed = setRouteProgramInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const { routeId, expectedFrom, to } = parsed.data;
      const result = await deps.writer.setRouteProgram({
        ...parsed.data,
        userId,
      });
      if (typeof result === "string") return { ok: false, code: result };
      if ("changed" in result)
        return { ok: false, code: "ROUTE_CHANGED", current: result.changed };
      deps.log(
        `catalog.route_program_set actor=${userId} route=${routeId} from=${logId(expectedFrom)} to=${logId(to)}`,
      );
      return { ok: true, program: result.program };
    },
  };
}

export type ProgramTypeActions = ReturnType<typeof createProgramTypeActions>;
