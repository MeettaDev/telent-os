import "server-only";
import { z } from "zod";
import {
  retireTopikSessionInputSchema,
  topikSessionFormSchema,
  topikSessionRowSchema,
  updateTopikSessionInputSchema,
  type TopikActionResult,
  type TopikSessionFields,
  type TopikSessionForm,
  type TopikSessionIdInput,
  type TopikSessionRow,
  type UpdateTopikSessionInput,
} from "@/features/topik-calendar/schema";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation, prop } from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { staffJson } from "./staff-json";

// TOPIK calendar (09.1, feature doc 09 "09.1 TOPIK calendar page"): staff add, edit, retire and
// restore topik_sessions. Every staff member edits (area 17 rule). No delete exists (09.0 trigger).

const sql = Prisma.sql;

/** lock_not_available (55P03), from a plain driver or the Prisma adapter cause. */
const isLockTimeout = (error: unknown) =>
  prop(error, "code") === "55P03" ||
  prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalCode") === "55P03";

type UpdateCode = "ok" | "NOT_FOUND" | "STALE_VERSION" | "DUPLICATE_TEST_DATE" | "DATES_LOCKED";

export type TopikSessionStore = {
  list(includeRetired: boolean): Promise<TopikSessionRow[]>;
  create(fields: TopikSessionFields, userId: number): Promise<{ id: string } | "DUPLICATE_TEST_DATE">;
  update(input: {
    id: string;
    expectedVersion: number;
    fields: TopikSessionFields;
    userId: number;
  }): Promise<UpdateCode>;
  /** A retired session stays retired: "ok" without a write. */
  retire(id: string, userId: number): Promise<"ok" | "NOT_FOUND">;
  /** An active session stays active: "ok" without a write. */
  restore(id: string, userId: number): Promise<"ok" | "NOT_FOUND" | "DUPLICATE_TEST_DATE">;
};

// --- SQL ----------------------------------------------------------------------------------------

const TODAY = sql`(now() AT TIME ZONE 'Asia/Yangon')::date`;
const date = (column: string) => sql`to_char(${Prisma.raw(column)}, 'YYYY-MM-DD')`;
/** Any topik_registration ever named this session (`s`). */
const everChosen = sql`EXISTS (SELECT 1 FROM step_records r
  WHERE r.kind = 'topik_registration' AND r.details->>'sessionId' = s.id::text)`;

/**
 * The list: picked-by counts active journeys whose latest topik_registration names the session and
 * has no later topik_retake (the current cycle, same rule as mobile GET /api/topik). Upcoming first
 * (test date ascending), then past (descending).
 */
export const listSql = (includeRetired: boolean) => sql`
  WITH latest_registration AS (
    SELECT DISTINCT ON (r.journey_id) r.journey_id, r.details->>'sessionId' AS session_id,
      r.recorded_at, r.id
    FROM step_records r JOIN student_journeys j ON j.id = r.journey_id AND j.status = 'active'
    WHERE r.kind = 'topik_registration'
    ORDER BY r.journey_id, r.recorded_at DESC, r.id DESC
  ),
  picked AS (
    SELECT l.session_id, count(*)::int AS n FROM latest_registration l
    WHERE NOT EXISTS (
      SELECT 1 FROM step_records x
      WHERE x.journey_id = l.journey_id AND x.kind = 'topik_retake' AND x.recorded_at > l.recorded_at)
    GROUP BY l.session_id
  )
  SELECT s.id::text, s.label,
    ${date("s.registration_closes_on")} AS "registrationClosesOn",
    ${date("s.test_date")} AS "testDate",
    ${date("s.score_release_on")} AS "scoreReleaseOn",
    s.version,
    CASE WHEN s.retired_at IS NOT NULL THEN 'retired'
      WHEN s.test_date < ${TODAY} THEN 'past' ELSE 'upcoming' END AS status,
    COALESCE(p.n, 0) AS "pickedBy",
    ${everChosen} AS "datesLocked"
  FROM topik_sessions s LEFT JOIN picked p ON p.session_id = s.id::text
  ${includeRetired ? sql`` : sql`WHERE s.retired_at IS NULL`}
  ORDER BY s.test_date < ${TODAY},
    CASE WHEN s.test_date >= ${TODAY} THEN s.test_date END ASC,
    s.test_date DESC, s.created_at, s.id`;

/** The same SQL as the pool store, on the given seams (the DB test passes its rolled-back ones). */
export function sqlTopikSessionStore(run: RunSql, transact: Transact): TopikSessionStore {
  const exists = async (id: string) =>
    (await run(sql`SELECT 1 FROM topik_sessions WHERE id = ${id}::uuid`)).length > 0;

  return {
    async list(includeRetired) {
      return z.array(topikSessionRowSchema).parse(await run(listSql(includeRetired)));
    },

    async create(f, userId) {
      try {
        const [row] = await run(sql`
          INSERT INTO topik_sessions (label, registration_closes_on, test_date, score_release_on, created_by)
          VALUES (${f.label}, ${f.registrationClosesOn}::date, ${f.testDate}::date, ${f.scoreReleaseOn}::date,
            ${userId}::int)
          RETURNING id::text`);
        return z.object({ id: z.string() }).parse(row);
      } catch (error) {
        if (isUniqueViolation(error)) return "DUPLICATE_TEST_DATE";
        throw error;
      }
    },

    async update({ id, expectedVersion, fields: f, userId }) {
      try {
        return await transact(async (tx) => {
          // The lock first: a student's registration send holds this row FOR SHARE (09.0), so a
          // pick and an edit never both win.
          await tx(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
          const [row] = await tx(sql`SELECT version FROM topik_sessions WHERE id = ${id}::uuid FOR UPDATE`);
          if (!row) return "NOT_FOUND";
          const { version } = z.object({ version: z.number().int() }).parse(row);
          // Its own statement after the lock: at READ COMMITTED it sees a registration committed by
          // the send we waited on (one statement would read step_records from before the wait).
          const [chosen] = await tx(sql`SELECT ${everChosen} AS chosen FROM topik_sessions s WHERE s.id = ${id}::uuid`);
          if (z.object({ chosen: z.boolean() }).parse(chosen).chosen) return "DATES_LOCKED";
          if (version !== expectedVersion) return "STALE_VERSION";
          await tx(sql`
            UPDATE topik_sessions SET label = ${f.label},
              registration_closes_on = ${f.registrationClosesOn}::date, test_date = ${f.testDate}::date,
              score_release_on = ${f.scoreReleaseOn}::date, version = version + 1,
              updated_by = ${userId}::int, updated_at = now()
            WHERE id = ${id}::uuid RETURNING id`);
          return "ok";
        });
      } catch (error) {
        if (isUniqueViolation(error)) return "DUPLICATE_TEST_DATE";
        // lock_timeout ran out behind another writer: the row is changing, so reload and retry.
        if (isLockTimeout(error)) return "STALE_VERSION";
        throw error;
      }
    },

    async retire(id, userId) {
      const changed = await run(sql`
        UPDATE topik_sessions SET retired_at = now(), retired_by = ${userId}::int, version = version + 1
        WHERE id = ${id}::uuid AND retired_at IS NULL RETURNING id`);
      if (changed.length > 0) return "ok";
      return (await exists(id)) ? "ok" : "NOT_FOUND";
    },

    async restore(id, userId) {
      try {
        const changed = await run(sql`
          UPDATE topik_sessions SET retired_at = NULL, retired_by = NULL, version = version + 1,
            updated_by = ${userId}::int, updated_at = now()
          WHERE id = ${id}::uuid AND retired_at IS NOT NULL RETURNING id`);
        if (changed.length > 0) return "ok";
      } catch (error) {
        if (isUniqueViolation(error)) return "DUPLICATE_TEST_DATE";
        throw error;
      }
      return (await exists(id)) ? "ok" : "NOT_FOUND";
    },
  };
}

export const dbTopikSessionStore = sqlTopikSessionStore(runDb, dbTransact);

// --- route ----------------------------------------------------------------------------------------

/** GET /api/topik-sessions[?retired=1]: staff only (401 JSON), no-store, `{ rows }`. */
export function topikSessionsResponse(
  params: URLSearchParams,
  deps: {
    getStaff: () => Promise<{ userId: number } | null>;
    list: (includeRetired: boolean) => Promise<TopikSessionRow[]>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, async () => ({ rows: await deps.list(params.get("retired") === "1") }));
}

// --- actions --------------------------------------------------------------------------------------

export function createTopikSessionActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: TopikSessionStore;
  log: (line: string) => void;
}) {
  const result = (code: UpdateCode): TopikActionResult =>
    code === "ok" ? { ok: true } : { ok: false, error: code };

  async function setRetired(input: TopikSessionIdInput, retired: boolean): Promise<TopikActionResult> {
    const { userId } = await deps.requireStaff();
    const parsed = retireTopikSessionInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "INVALID" };
    const { id } = parsed.data;
    const code = retired ? await deps.store.retire(id, userId) : await deps.store.restore(id, userId);
    if (code === "ok") deps.log(`topik_session.${retired ? "retire" : "restore"} actor=${userId} session=${id}`);
    return result(code);
  }

  return {
    async createTopikSession(input: TopikSessionForm): Promise<TopikActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = topikSessionFormSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const saved = await deps.store.create(parsed.data, userId);
      if (typeof saved === "string") return { ok: false, error: saved };
      deps.log(`topik_session.create actor=${userId} session=${saved.id}`);
      return { ok: true };
    },

    async updateTopikSession(input: UpdateTopikSessionInput): Promise<TopikActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = updateTopikSessionInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const code = await deps.store.update({ ...parsed.data, userId });
      if (code === "ok") deps.log(`topik_session.update actor=${userId} session=${parsed.data.id}`);
      return result(code);
    },

    retireTopikSession: (input: TopikSessionIdInput) => setRetired(input, true),
    restoreTopikSession: (input: TopikSessionIdInput) => setRetired(input, false),
  };
}

export type TopikSessionActions = ReturnType<typeof createTopikSessionActions>;
