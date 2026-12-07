import "server-only";
import { z } from "zod";
import {
  CHAT_CONTENT_PAGE_SIZE,
  chatContentFilters,
  type ChatContentPage,
  type ChatContentResult,
} from "@/features/chat-content/lib/contract";
import { Prisma } from "./generated/prisma/client";
import { isCheckViolation, prop } from "./pg-errors";
import type { RunSql } from "./sql";

// Guides and reply templates (13.5) share one shape: bilingual jsonb text columns, version, created_*,
// updated_*, archived_*. This is the one engine for both; chat-guides.ts / chat-templates.ts pick the
// table and columns. Writes follow the SQL header contract (docs/sql/13.5-guides-templates.sql):
// every UPDATE sets updated_by = the session staff, a new updated_at and version + 1 (only at the
// expected version for edits); archive sets archived_* = updated_*; restore clears them. The table
// trigger re-checks that the writer is active staff.

type GetStaff = () => Promise<{ userId: number } | null>;
export type ContentDeps = { getStaff: GetStaff; run: RunSql };
type Bilingual = { en: string; mm?: string };

export type ContentKind<T> = {
  /** A fixed table name, never input. */
  table: "chat_guides" | "chat_reply_templates";
  /** Text columns (fixed names); the first is the one search matches (title / label). */
  columns: readonly string[];
  fields: z.ZodType<Record<string, Bilingual>>;
  /** One row as the select below returns it. */
  row: z.ZodType<T>;
};

/** Stored text read back: mm "" when absent or null. */
export const storedText = z.object({ en: z.string(), mm: z.string().nullish().transform((v) => v ?? "") });
export const itemMeta = z.object({
  id: z.string(),
  version: z.number().int(),
  archived: z.boolean(),
  editedBy: z.string(),
  editedAt: z.date().transform((d) => d.toISOString()),
});

const headers = { "Cache-Control": "no-store" };
const sql = Prisma.sql;
const uuid = z.uuid();
const idInput = z.strictObject({ id: uuid });
const listParams = z.object({
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
  q: z.string().trim().max(120).catch(""),
  filter: z.enum(chatContentFilters).catch("all"),
});
const FORBIDDEN = { ok: false, code: "FORBIDDEN" } as const;
const INVALID = { ok: false, code: "INVALID" } as const;
const NOT_FOUND = { ok: false, code: "NOT_FOUND" } as const;

/** The trigger's refusal (a writer deactivated mid-request) or a CHECK the schema let through. */
function refusal(error: unknown) {
  const cause = prop(prop(prop(error, "meta"), "driverAdapterError"), "cause");
  const text = `${String(prop(error, "message"))} ${String(prop(cause, "originalMessage"))} ${String(prop(cause, "message"))}`;
  if (text.includes("writer must be active staff")) return FORBIDDEN;
  if (isCheckViolation(error)) return INVALID;
  return null;
}

/** Stored as typed; a blank Myanmar is left out (shows English). */
const json = (text: Bilingual) => JSON.stringify(text.mm?.trim() ? { en: text.en, mm: text.mm } : { en: text.en });
const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

export function createContentService<T>(kind: ContentKind<T>, deps: ContentDeps) {
  const table = Prisma.raw(kind.table);
  const cols = kind.columns.map((c) => Prisma.raw(c));
  const searched = cols[0];
  // { id, version, ...fields }: the fields part stays strict (no unknown keys).
  const updateInput = z
    .looseObject({ id: uuid, version: z.number().int().min(1).max(2147483647) })
    .transform(({ id, version, ...rest }, ctx) => {
      const fields = kind.fields.safeParse(rest);
      if (fields.success) return { id, version, fields: fields.data };
      ctx.addIssue({ code: "custom", message: "invalid fields" });
      return z.NEVER;
    });

  /** Item columns from `c` (the table or a write's CTE) joined with the last editor. */
  const select = (from: Prisma.Sql) => sql`
    SELECT c.id::text AS id, c.version, (c.archived_at IS NOT NULL) AS archived,
      ${Prisma.join(cols.map((c) => sql`c.${c} AS ${c}`))},
      coalesce(e.name::text, '') AS "editedBy", coalesce(c.updated_at, c.created_at) AS "editedAt"
    FROM ${from} c JOIN users e ON e.id = coalesce(c.updated_by, c.created_by)`;
  const one = async (query: Prisma.Sql): Promise<T | null> => {
    const [row] = await deps.run(query);
    return row ? kind.row.parse(row) : null;
  };
  const getRow = (id: string) => one(sql`${select(table)} WHERE c.id = ${id}::uuid`);
  /** A write's CTE, then the item with its editor. */
  const written = (write: Prisma.Sql) => one(sql`WITH w AS (${write}) ${select(sql`w`)}`);
  const values = (fields: Record<string, Bilingual>) => cols.map((c, i) => sql`${c} = ${json(fields[kind.columns[i]])}::jsonb`);

  /** Active staff first, then input, then the write; trigger and CHECK refusals become codes. */
  async function write<I>(
    raw: unknown,
    schema: z.ZodType<I>,
    fn: (input: I, staffId: number) => Promise<ChatContentResult<T>>,
  ): Promise<ChatContentResult<T>> {
    const staff = await deps.getStaff();
    if (!staff) return FORBIDDEN;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return INVALID;
    try {
      return await fn(parsed.data, staff.userId);
    } catch (error) {
      const code = refusal(error);
      if (code) return code;
      throw error;
    }
  }

  /** Archive / restore: already in that state answers ok with the item (a retry), a missing id NOT_FOUND. */
  const setArchived = (archive: boolean) => (raw: unknown) =>
    write(raw, idInput, async ({ id }, staffId) => {
      const archived = archive ? sql`archived_by = ${staffId}::int, archived_at = n.at` : sql`archived_by = NULL, archived_at = NULL`;
      const item = await written(sql`
        UPDATE ${table} u SET updated_by = ${staffId}::int, updated_at = n.at, version = u.version + 1, ${archived}
        FROM (SELECT clock_timestamp() AS at) n
        WHERE u.id = ${id}::uuid AND (u.archived_at IS NULL) = ${archive}
        RETURNING u.*`);
      const result = item ?? (await getRow(id));
      return result ? { ok: true, item: result } : NOT_FOUND;
    });

  return {
    /** GET list route: 401 without active staff; page of 30, `q` on the en/mm title, active first, newest first. */
    async listResponse(search: URLSearchParams): Promise<Response> {
      if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
      const { page, q, filter } = listParams.parse({
        page: search.get("page") ?? undefined,
        q: search.get("q") ?? undefined,
        filter: search.get("filter") ?? undefined,
      });
      const pattern = `%${escapeLike(q)}%`;
      const where = sql`
        WHERE ${filter === "active" ? sql`c.archived_at IS NULL` : filter === "archived" ? sql`c.archived_at IS NOT NULL` : sql`TRUE`}
          AND ${q ? sql`(c.${searched}->>'en' ILIKE ${pattern} OR c.${searched}->>'mm' ILIKE ${pattern})` : sql`TRUE`}`;
      const rows = z.array(kind.row).parse(
        await deps.run(sql`${select(table)} ${where}
          ORDER BY (c.archived_at IS NOT NULL), c.created_at DESC, c.id
          LIMIT ${CHAT_CONTENT_PAGE_SIZE} OFFSET ${(page - 1) * CHAT_CONTENT_PAGE_SIZE}`),
      );
      const [count] = await deps.run(sql`SELECT count(*)::int AS total FROM ${table} c ${where}`);
      const body: ChatContentPage<T> = {
        rows,
        total: z.object({ total: z.number().int() }).parse(count).total,
        page,
        pageSize: CHAT_CONTENT_PAGE_SIZE,
      };
      return Response.json(body, { headers });
    },

    /** One item (archived included) for active staff; null otherwise or when missing. */
    async get(id: string): Promise<T | null> {
      if (!(await deps.getStaff()) || !uuid.safeParse(id).success) return null;
      return getRow(id);
    },

    create: (raw: unknown) =>
      write(raw, kind.fields, async (fields, staffId) => {
        const item = await written(sql`
          INSERT INTO ${table} (${Prisma.join(cols)}, created_by)
          VALUES (${Prisma.join(kind.columns.map((c) => sql`${json(fields[c])}::jsonb`))}, ${staffId}::int)
          RETURNING *`);
        if (!item) throw new Error("insert returned no row");
        return { ok: true, item };
      }),

    /** Only at the expected version: a changed row answers STALE, a missing one NOT_FOUND. */
    update: (raw: unknown) =>
      write(raw, updateInput, async ({ id, version, fields }, staffId) => {
        const item = await written(sql`
          UPDATE ${table} u SET ${Prisma.join(values(fields))},
            updated_by = ${staffId}::int, updated_at = n.at, version = u.version + 1
          FROM (SELECT clock_timestamp() AS at) n
          WHERE u.id = ${id}::uuid AND u.version = ${version}::int
          RETURNING u.*`);
        if (item) return { ok: true, item };
        return (await getRow(id)) ? { ok: false, code: "STALE" } : NOT_FOUND;
      }),

    archive: setArchived(true),
    restore: setArchived(false),
  };
}
