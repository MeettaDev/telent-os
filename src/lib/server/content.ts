import "server-only";
import { z } from "zod";
import { deadlineStatus } from "@/features/content/deadline-status";
import { consentOk, needsSource, publishProblems } from "@/features/content/publish-rules";
import {
  CHECKLIST_KEYS,
  CONTENT_CATEGORIES,
  CONTENT_CTAS,
  CONTENT_EVENT_ACTIONS,
  CONTENT_GOALS,
  CONTENT_KINDS,
  CONTENT_LANGUAGES,
  CONTENT_PAGE_SIZE,
  CONTENT_STATUSES,
  contentFieldsSchema,
  contentIdSchema,
  pathsProblems,
  contentListQuerySchema,
  contentVersionInputSchema,
  createContentInputSchema,
  publishContentInputSchema,
  requestChangesInputSchema,
  saveContentInputSchema,
  sendToReviewInputSchema,
  type ContentChecklist,
  type ContentFieldKey,
  type ContentFields,
  type ContentListQuery,
  type ContentVersionInput,
  type CreateContentInput,
  type PublishContentInput,
  type RequestChangesInput,
  type SaveContentInput,
  type SendToReviewInput,
} from "@/features/content/schemas";
import { tiptapProblem } from "@/features/content/tiptap-schema";
import type {
  ContentCreateResult,
  ContentDeleteResult,
  ContentDetail,
  ContentEventAction,
  ContentFailure,
  ContentFieldErrors,
  ContentList,
  ContentListItem,
  ContentOptions,
  ContentTrust,
  ContentWriteResult,
} from "@/features/content/types";
import { yangonToday } from "@/shared/checklist/status";
import { Prisma } from "./generated/prisma/client";
import {
  errorCodeToken,
  isCheckViolation,
  isDeadlock,
  isForeignKeyViolation,
  isLockTimeout,
  isRaised,
  prop,
} from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { staffJson } from "./staff-json";

// 30.1 and 30.2 content (docs/features/30-content.md; SQL meetta-v3/docs/sql/30.1-content.sql). Any active staff member
// reads and writes; actors come from the session only. Every write locks the item FOR UPDATE, compares its version
// (else STALE), bumps it by one, replaces routes in the same transaction and writes the matching history row with
// the new version. The triggers in Neon back every rule here. Logs: ids, action and error code only.

const sql = Prisma.sql;
type Sql = Prisma.Sql;

const iso = z.date().transform((d) => d.toISOString());
const dateText = z.string().nullable();

// ---------------------------------------------------------------- reads

function searchWhere(q: string): Sql {
  if (!q) return sql`TRUE`;
  // ILIKE's escape character is a backslash; the typed text matches literally.
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`(c.title ILIKE ${pattern} OR u.university_name ILIKE ${pattern}
    OR EXISTS (SELECT 1 FROM content_item_routes cr JOIN routes r ON r.id = cr.route_id
      WHERE cr.content_id = c.id AND coalesce(r.name_en, r.code) ILIKE ${pattern}))`;
}

const kindWhere = (kind: ContentListQuery["kind"]): Sql => (kind === "all" ? sql`TRUE` : sql`c.kind = ${kind}`);
const statusWhere = (status: ContentListQuery["status"]): Sql =>
  status === "all" ? sql`TRUE` : sql`c.status = ${status}`;

const countsRow = z.object({
  all: z.number().int(),
  video: z.number().int(),
  short: z.number().int(),
  post: z.number().int(),
  inReview: z.number().int(),
  total: z.number().int(),
});

const listRow = z.object({
  id: z.string(),
  kind: z.enum(CONTENT_KINDS),
  status: z.enum(CONTENT_STATUSES),
  language: z.enum(CONTENT_LANGUAGES),
  category: z.enum(CONTENT_CATEGORIES),
  title: z.string(),
  updatedAt: iso,
  updatedByName: z.string(),
  featured: z.boolean(),
  routes: z.array(z.string()),
  goals: z.array(z.enum(CONTENT_GOALS)),
  universityName: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  applicationsOpenOn: dateText,
  deadlineOn: dateText,
  studentShown: z.string().nullable(),
  consentSignedOn: dateText,
  version: z.number().int(),
});

/** The list's Trust column: the first that applies. */
function trustOf(row: z.output<typeof listRow>, today: string): ContentTrust {
  if (needsSource(row) && row.sourceUrl === null) return { kind: "source_missing" };
  if (row.studentShown !== null && consentOk(row)) return { kind: "consent" };
  if (row.deadlineOn === null) return null;
  return deadlineStatus(row, today) === "closed" ? { kind: "closed" } : { kind: "deadline", date: row.deadlineOn };
}

/** One page of 20, newest update first; counts follow the search only; total follows the search, kind and status. */
/** Read options: the runner (a rolled-back one in a probe), the public image base, and today in Yangon. */
type ReadOptions = { run?: RunSql; imageBase?: string | null; today?: string };

export async function listContent(
  query: ContentListQuery,
  { run = runDb, today = yangonToday() }: ReadOptions = {},
): Promise<ContentList> {
  const where = searchWhere(query.q);
  const kind = sql`${kindWhere(query.kind)} AND ${statusWhere(query.status)}`;
  const [counts] = z
    .array(countsRow)
    .length(1)
    .parse(
      await run(sql`SELECT count(*)::int AS "all",
        count(*) FILTER (WHERE c.kind = 'video')::int AS video,
        count(*) FILTER (WHERE c.kind = 'short')::int AS short,
        count(*) FILTER (WHERE c.kind = 'post')::int AS post,
        count(*) FILTER (WHERE c.status = 'in_review')::int AS "inReview",
        count(*) FILTER (WHERE ${kind})::int AS total
      FROM content_items c LEFT JOIN universities u ON u.id = c.university_id
      WHERE ${where}`),
    );
  const { total, ...chips } = counts;
  const pageSize = CONTENT_PAGE_SIZE;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / pageSize)));
  const rows =
    total === 0
      ? []
      : z.array(listRow).parse(
          await run(sql`SELECT c.id::text AS id, c.kind, c.status, c.language, c.category, c.title,
              c.updated_at AS "updatedAt", e.name::text AS "updatedByName",
              coalesce(c.featured_until >= ${today}::date, false) AS featured,
              ARRAY(SELECT coalesce(r.name_en, r.code) FROM content_item_routes cr JOIN routes r ON r.id = cr.route_id
                WHERE cr.content_id = c.id ORDER BY 1) AS routes,
              c.show_for_goals AS goals, u.university_name::text AS "universityName", c.source_url AS "sourceUrl",
              c.applications_open_on::text AS "applicationsOpenOn", c.deadline_on::text AS "deadlineOn",
              c.student_shown AS "studentShown", c.consent_signed_on::text AS "consentSignedOn",
              c.version
            FROM content_items c JOIN users e ON e.id = c.updated_by
              LEFT JOIN universities u ON u.id = c.university_id
            WHERE ${where} AND ${kind}
            ORDER BY c.updated_at DESC, c.id DESC
            LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`),
        );
  const items: ContentListItem[] = rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status,
    language: row.language,
    category: row.category,
    title: row.title,
    updatedAt: row.updatedAt,
    updatedByName: row.updatedByName,
    featured: row.featured,
    routes: row.routes,
    goals: row.goals,
    universityName: row.universityName,
    trust: trustOf(row, today),
    version: row.version,
  }));
  return { total, page, pageSize, counts: chips, items };
}

const detailRow = z.object({
  id: z.string(),
  version: z.number().int(),
  kind: z.enum(CONTENT_KINDS),
  status: z.enum(CONTENT_STATUSES),
  language: z.enum(CONTENT_LANGUAGES),
  category: z.enum(CONTENT_CATEGORIES),
  title: z.string(),
  summary: z.string().nullable(),
  coverKey: z.string().nullable(),
  videoUrl: z.string().nullable(),
  videoMinutes: z.number().int().nullable(),
  body: z.unknown(),
  universityId: z.string().nullable(),
  routeIds: z.array(z.string()),
  showForGoals: z.array(z.enum(CONTENT_GOALS)),
  cta: z.enum(CONTENT_CTAS).nullable(),
  featuredUntil: dateText,
  sourceUrl: z.string().nullable(),
  applicationsOpenOn: dateText,
  deadlineOn: dateText,
  studentShown: z.string().nullable(),
  consentSignedOn: dateText,
  showInPaths: z.boolean(),
  pathBefore: z.string().nullable(),
  pathAfter: z.string().nullable(),
  createdAt: iso,
  createdByName: z.string(),
  updatedAt: iso,
  updatedByName: z.string(),
  publishedAt: iso.nullable(),
  publishedByName: z.string().nullable(),
  everPublished: z.boolean(),
});

const checklistShape = z.object(
  Object.fromEntries(CHECKLIST_KEYS.map((key) => [key, z.literal(true)])) as Record<
    (typeof CHECKLIST_KEYS)[number],
    z.ZodLiteral<true>
  >,
);
const eventRow = z.object({
  id: z.string(),
  actorId: z.number().int(),
  action: z.enum(CONTENT_EVENT_ACTIONS),
  actorName: z.string(),
  version: z.number().int(),
  comment: z.string().nullable(),
  checklist: checklistShape.nullable(),
  createdAt: iso,
});

/** One item with its history (newest first); null for a bad or unknown id. */
export async function getContent(
  id: string,
  { run = runDb, imageBase = null, today = yangonToday() }: ReadOptions = {},
): Promise<ContentDetail | null> {
  if (!contentIdSchema.safeParse(id).success) return null;
  const [row] = z
    .array(detailRow)
    .max(1)
    .parse(
      await run(sql`SELECT c.id::text AS id, c.version, c.kind, c.status, c.language, c.category, c.title, c.summary,
          c.cover_key AS "coverKey", c.video_url AS "videoUrl", c.video_minutes::int AS "videoMinutes", c.body,
          c.university_id::text AS "universityId",
          ARRAY(SELECT cr.route_id FROM content_item_routes cr WHERE cr.content_id = c.id ORDER BY 1) AS "routeIds",
          c.show_for_goals AS "showForGoals", c.cta, c.featured_until::text AS "featuredUntil",
          c.source_url AS "sourceUrl", c.applications_open_on::text AS "applicationsOpenOn",
          c.deadline_on::text AS "deadlineOn", c.student_shown AS "studentShown",
          c.consent_signed_on::text AS "consentSignedOn",
          c.show_in_paths AS "showInPaths", c.path_before AS "pathBefore", c.path_after AS "pathAfter",
          c.created_at AS "createdAt", cu.name::text AS "createdByName",
          c.updated_at AS "updatedAt", uu.name::text AS "updatedByName",
          c.published_at AS "publishedAt", pu.name::text AS "publishedByName",
          c.published_at IS NOT NULL AS "everPublished"
        FROM content_items c JOIN users cu ON cu.id = c.created_by JOIN users uu ON uu.id = c.updated_by
          LEFT JOIN users pu ON pu.id = c.published_by
        WHERE c.id = ${id}::bigint`),
    );
  if (!row) return null;
  const history = z.array(eventRow).parse(
    await run(sql`SELECT e.id::text AS id, e.action, e.actor_id AS "actorId", a.name::text AS "actorName", e.version,
        e.comment, e.checklist,
        e.created_at AS "createdAt"
      FROM content_item_events e JOIN users a ON a.id = e.actor_id
      WHERE e.content_id = ${id}::bigint ORDER BY e.id DESC`),
  );
  // 30.2: who sent the item to review, and the editor's note until the next save bumps the version.
  const sent = row.status === "in_review" ? history.find((e) => e.action === "sent_to_review") : undefined;
  const asked = history.find((e) => e.action === "changes_requested");
  const note = asked && asked.version === row.version && asked.comment !== null ? asked : undefined;
  return {
    item: {
      ...row,
      coverUrl: row.coverKey && imageBase ? `${imageBase}/${row.coverKey}` : null,
      deadlineStatus: deadlineStatus(row, today),
      canDelete: row.status === "draft" && !row.everPublished,
    },
    history: history.map((e) => ({
      id: e.id,
      action: e.action,
      actorName: e.actorName,
      version: e.version,
      comment: e.comment,
      checklist: e.checklist,
      createdAt: e.createdAt,
    })),
    review: sent ? { sentBy: { id: sent.actorId, name: sent.actorName }, sentAt: sent.createdAt } : null,
    changesNote: note
      ? { comment: note.comment ?? "", by: { id: note.actorId, name: note.actorName }, at: note.createdAt }
      : null,
  };
}

/** Active routes plus the item's linked ones (inactive marked), and every university, by name. */
export async function listContentOptions(itemId: string | null, run: RunSql = runDb): Promise<ContentOptions> {
  const item = itemId && contentIdSchema.safeParse(itemId).success ? itemId : null;
  const routes = z.array(z.object({ id: z.string(), name: z.string(), active: z.boolean() })).parse(
    await run(sql`SELECT r.id, coalesce(r.name_en, r.code)::text AS name, r.active FROM routes r
      WHERE r.active OR r.id IN (SELECT route_id FROM content_item_routes WHERE content_id = ${item}::bigint)
      ORDER BY lower(coalesce(r.name_en, r.code)), r.id`),
  );
  const universities = z.array(z.object({ id: z.string(), name: z.string() })).parse(
    await run(sql`SELECT id::text AS id, university_name::text AS name FROM universities
      ORDER BY lower(university_name), id`),
  );
  return { routes, universities };
}

// Route handlers: any staff member; 401 JSON (not a redirect) without one, before any read.
type GetStaff = () => Promise<{ userId: number } | null>;

/** GET /api/content?page&q&kind&status: bad values fall back to the defaults. */
export function contentListResponse(
  params: URLSearchParams,
  deps: { getStaff: GetStaff; list: (query: ContentListQuery) => Promise<unknown> },
) {
  return staffJson(deps.getStaff, () => deps.list(contentListQuerySchema.parse(Object.fromEntries(params))));
}

/** GET /api/content/[id]: 404 for a bad or unknown id. */
export function contentItemResponse(id: string, deps: { getStaff: GetStaff; get: (id: string) => Promise<unknown> }) {
  return staffJson(deps.getStaff, () => deps.get(id));
}

/** GET /api/content/options?item=<id>. */
export function contentOptionsResponse(
  params: URLSearchParams,
  deps: { getStaff: GetStaff; options: (itemId: string | null) => Promise<unknown> },
) {
  return staffJson(deps.getStaff, () => deps.options(params.get("item")));
}

// ---------------------------------------------------------------- writes

const fail = (error: ContentFailure["error"], fields?: ContentFieldErrors): ContentFailure =>
  fields ? { ok: false, error, fields } : { ok: false, error };

const lockedRow = z.object({
  version: z.number().int(),
  status: z.enum(CONTENT_STATUSES),
  everPublished: z.boolean(),
  createdBy: z.number().int(),
  kind: z.enum(CONTENT_KINDS),
  category: z.enum(CONTENT_CATEGORIES),
  coverKey: z.string().nullable(),
  cta: z.enum(CONTENT_CTAS).nullable(),
  videoUrl: z.string().nullable(),
  body: z.unknown().transform((v) => v ?? null),
  sourceUrl: z.string().nullable(),
  applicationsOpenOn: dateText,
  deadlineOn: dateText,
  studentShown: z.string().nullable(),
  consentSignedOn: dateText,
});
type Locked = z.output<typeof lockedRow>;

async function lock(run: RunSql, id: string): Promise<Locked | undefined> {
  return z
    .array(lockedRow)
    .max(1)
    .parse(
      await run(sql`SELECT c.version, c.status, c.published_at IS NOT NULL AS "everPublished", c.created_by AS "createdBy",
          c.kind, c.category, c.cover_key AS "coverKey", c.cta, c.video_url AS "videoUrl", c.body,
          c.source_url AS "sourceUrl", c.applications_open_on::text AS "applicationsOpenOn",
          c.deadline_on::text AS "deadlineOn", c.student_shown AS "studentShown",
          c.consent_signed_on::text AS "consentSignedOn"
        FROM content_items c WHERE c.id = ${id}::bigint FOR UPDATE`),
    )[0];
}

/** New links must be active routes; FOR SHARE holds them until commit. Kept links may be inactive. */
async function newRoutesActive(run: RunSql, ids: string[]) {
  if (ids.length === 0) return true;
  const rows = await run(sql`SELECT id FROM routes WHERE id = ANY(${ids}::text[]) AND active FOR SHARE`);
  return rows.length === ids.length;
}

async function linkedRoutes(run: RunSql, id: string) {
  return z
    .array(z.object({ route_id: z.string() }))
    .parse(await run(sql`SELECT route_id FROM content_item_routes WHERE content_id = ${id}::bigint`))
    .map((r) => r.route_id);
}

async function replaceRoutes(run: RunSql, id: string, ids: string[]) {
  await run(sql`DELETE FROM content_item_routes WHERE content_id = ${id}::bigint AND route_id <> ALL(${ids}::text[])`);
  if (ids.length > 0)
    await run(sql`INSERT INTO content_item_routes (content_id, route_id)
      SELECT ${id}::bigint, route FROM unnest(${ids}::text[]) AS route ON CONFLICT DO NOTHING`);
}

async function event(
  run: RunSql,
  input: {
    id: string;
    action: ContentEventAction;
    userId: number;
    version: number;
    checklist?: ContentChecklist;
    comment?: string;
  },
) {
  const checklist = input.checklist ? JSON.stringify(input.checklist) : null;
  await run(sql`INSERT INTO content_item_events (content_id, action, actor_id, version, checklist, comment)
    VALUES (${input.id}::bigint, ${input.action}::text, ${input.userId}::int, ${input.version}::int,
      ${checklist}::jsonb, ${input.comment ?? null}::text)`);
}

/** The content columns as SET assignments (identical list for save and publish). */
const setFields = (v: ContentFields) => sql`kind = ${v.kind}, language = ${v.language}, category = ${v.category},
  title = ${v.title}, summary = ${v.summary}::text, cover_key = ${v.coverKey}::text, video_url = ${v.videoUrl}::text,
  video_minutes = ${v.videoMinutes}::smallint, body = ${v.body === null ? null : JSON.stringify(v.body)}::jsonb,
  university_id = ${v.universityId}::bigint, show_for_goals = ${v.showForGoals}::text[], cta = ${v.cta}::text,
  featured_until = ${v.featuredUntil}::date, source_url = ${v.sourceUrl}::text,
  applications_open_on = ${v.applicationsOpenOn}::date, deadline_on = ${v.deadlineOn}::date,
  student_shown = ${v.studentShown}::text, consent_signed_on = ${v.consentSignedOn}::date,
  show_in_paths = ${v.showInPaths}::boolean, path_before = ${v.pathBefore}::text, path_after = ${v.pathAfter}::text`;

const bumped = z.array(z.object({ version: z.number().int() })).max(1);

/** Once ever published, an item can't switch to or from a post (checked before the publish rules). */
const kindLocked = (row: Locked, v: ContentFields | null) =>
  v !== null && row.everPublished && (row.kind === "post") !== (v.kind === "post")
    ? fail("INVALID", { kind: "kindLocked" })
    : null;

/** A 23503 on content_items.university_id: the plain driver's constraint name or the Neon adapter's column. */
function universityGone(error: unknown) {
  const cause = prop(prop(prop(error, "meta"), "driverAdapterError"), "cause");
  const constraint = prop(cause, "constraint");
  const named = [prop(error, "constraint"), prop(constraint, "index"), prop(constraint, "fields")].flat();
  return named.some((name) => typeof name === "string" && name.includes("university_id"));
}

/** 31.1: the CHECK a 23514 names: the plain driver's constraint, else the adapter's message (read for the name only;
 * the message itself never leaves this function). */
function checkName(error: unknown): string | null {
  const plain = prop(error, "constraint");
  if (typeof plain === "string") return plain;
  const message = prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalMessage");
  return typeof message === "string" ? (/check constraint "(\w+)"/.exec(message)?.[1] ?? null) : null;
}

/** 31.1 Paths CHECKs as field errors (zod refuses these first; this is the backstop). content_paths_ready flags only
 * what the submitted values miss; without values (publish from review) it stays plain INVALID. Names are compared,
 * never used as lookup keys. */
function pathsCheckErrors(error: unknown, values: ContentFields | null): ContentFieldErrors | undefined {
  const name = checkName(error);
  if (name === "content_path_lines") return { pathBefore: "invalid", pathAfter: "invalid" };
  if (name !== "content_paths_ready" || values === null) return undefined;
  const problems = pathsProblems(values);
  return Object.keys(problems).length > 0 ? problems : undefined;
}

/** Thrown (not returned) so the transaction rolls back work already done; mapped answers STALE. */
class StaleWrite extends Error {}

/** Saves values onto a locked item (route checks); returns the new version or a failure. Routes are replaced
 * before the UPDATE: the routes guard trigger refuses route changes once the status is in_review (30.2). */
async function writeFields(
  run: RunSql,
  input: { id: string; version: number; values: ContentFields; userId: number; status: Sql },
): Promise<number | ContentFailure> {
  const { id, values: v } = input;
  const linked = await linkedRoutes(run, id);
  if (!(await newRoutesActive(run, v.routeIds.filter((r) => !linked.includes(r)))))
    return fail("INVALID", { routeIds: "routeInactive" });
  await replaceRoutes(run, id, v.routeIds);
  const [saved] = bumped.parse(
    await run(sql`UPDATE content_items SET ${setFields(v)}, status = ${input.status},
        version = version + 1, updated_by = ${input.userId}::int
      WHERE id = ${id}::bigint AND version = ${input.version}::int RETURNING version`),
  );
  // Backstop only: the row is locked FOR UPDATE and its version checked. Thrown so the route change rolls back.
  if (!saved) throw new StaleWrite();
  return saved.version;
}

const ok = (id: string, version: number): ContentWriteResult => ({ ok: true, id, version });

export type ContentWriter = {
  create(input: { createKey: string; values: ContentFields; userId: number }): Promise<ContentCreateResult>;
  save(input: { id: string; version: number; values: ContentFields; userId: number }): Promise<ContentWriteResult>;
  publish(input: {
    id: string;
    version: number;
    values: ContentFields | null;
    checklist: ContentChecklist;
    userId: number;
  }): Promise<ContentWriteResult>;
  sendToReview(input: { id: string; version: number; values: ContentFields; userId: number }): Promise<ContentWriteResult>;
  requestChanges(input: { id: string; version: number; comment: string; userId: number }): Promise<ContentWriteResult>;
  archive(input: { id: string; version: number; userId: number }): Promise<ContentWriteResult>;
  restore(input: { id: string; version: number; userId: number }): Promise<ContentWriteResult>;
  remove(input: { id: string; version: number }): Promise<ContentDeleteResult>;
};

/** The 30.1 writer on a transaction runner (the database, or a rolled-back one in a probe). */
export function createContentWriter(
  transact: Transact,
  log: (line: string) => void = (line) => console.warn(line),
): ContentWriter {
  /** Database refusals as codes; database text never reaches the browser or the log. */
  async function mapped<T extends { ok: boolean }>(
    work: () => Promise<T | ContentFailure>,
    values: ContentFields | null = null,
  ) {
    try {
      return await work();
    } catch (error) {
      if (error instanceof StaleWrite) return fail("STALE");
      const code = errorCodeToken(error);
      // A university or route gone, or a CHECK: the input no longer fits. (No unique key can be hit: create_key and
      // route links are ON CONFLICT DO NOTHING.)
      if (isForeignKeyViolation(error) || isCheckViolation(error)) {
        log(`content.refused code=${code}`);
        if (universityGone(error)) return fail("INVALID", { universityId: "invalid" });
        const paths = isCheckViolation(error) ? pathsCheckErrors(error, values) : undefined;
        return paths ? fail("INVALID", paths) : fail("INVALID");
      }
      // A trigger refusal (the state moved), a lock wait or a deadlock: nothing committed.
      if (isRaised(error) || isLockTimeout(error) || isDeadlock(error)) {
        log(`content.conflict code=${code}`);
        return fail("STALE");
      }
      throw error;
    }
  }

  /** Lock, existence and version: the shared opening of every write. */
  async function opened(run: RunSql, id: string, version: number): Promise<Locked | ContentFailure> {
    const row = await lock(run, id);
    if (!row) return fail("NOT_FOUND");
    if (row.version !== version) return fail("STALE");
    return row;
  }
  const isFailure = (v: unknown): v is ContentFailure => Reflect.get(Object(v), "ok") === false;

  async function move(
    input: { id: string; version: number; userId: number },
    from: Locked["status"],
    to: Sql,
    action: "archived" | "restored" | "changes_requested",
    comment?: string,
  ) {
    return mapped(() =>
      transact(async (run) => {
        const row = await opened(run, input.id, input.version);
        if (isFailure(row)) return row;
        if (row.status !== from) return fail("INVALID");
        const [saved] = bumped.parse(
          await run(sql`UPDATE content_items SET status = ${to}, version = version + 1, updated_by = ${input.userId}::int
            WHERE id = ${input.id}::bigint AND version = ${input.version}::int RETURNING version`),
        );
        if (!saved) return fail("STALE");
        await event(run, { id: input.id, action, userId: input.userId, version: saved.version, comment });
        return ok(input.id, saved.version);
      }),
    );
  }

  return {
    create: ({ createKey, values: v, userId }) =>
      mapped(() =>
        transact(async (run) => {
          if (!(await newRoutesActive(run, v.routeIds))) return fail("INVALID", { routeIds: "routeInactive" });
          const [inserted] = z
            .array(z.object({ id: z.string(), version: z.number().int() }))
            .max(1)
            .parse(
              await run(sql`INSERT INTO content_items (create_key, kind, language, category, title, summary, cover_key,
                  video_url, video_minutes, body, university_id, show_for_goals, cta, featured_until, source_url,
                  applications_open_on, deadline_on, student_shown, consent_signed_on, show_in_paths, path_before,
                  path_after, created_by, updated_by)
                VALUES (${createKey}::uuid, ${v.kind}, ${v.language}, ${v.category}, ${v.title}, ${v.summary}::text,
                  ${v.coverKey}::text, ${v.videoUrl}::text, ${v.videoMinutes}::smallint,
                  ${v.body === null ? null : JSON.stringify(v.body)}::jsonb, ${v.universityId}::bigint,
                  ${v.showForGoals}::text[], ${v.cta}::text, ${v.featuredUntil}::date, ${v.sourceUrl}::text,
                  ${v.applicationsOpenOn}::date, ${v.deadlineOn}::date, ${v.studentShown}::text,
                  ${v.consentSignedOn}::date, ${v.showInPaths}::boolean, ${v.pathBefore}::text, ${v.pathAfter}::text,
                  ${userId}::int, ${userId}::int)
                ON CONFLICT (create_key) DO NOTHING
                RETURNING id::text AS id, version`),
            );
          if (!inserted) {
            // A double click or retry: my item comes back as it is now; anyone else's key is refused.
            const [existing] = z
              .array(z.object({ id: z.string(), version: z.number().int(), createdBy: z.number().int() }))
              .max(1)
              .parse(
                await run(sql`SELECT id::text AS id, version, created_by AS "createdBy" FROM content_items
                  WHERE create_key = ${createKey}::uuid`),
              );
            return existing && existing.createdBy === userId
              ? { ok: true, id: existing.id, version: existing.version, created: false }
              : fail("INVALID");
          }
          await replaceRoutes(run, inserted.id, v.routeIds);
          await event(run, { id: inserted.id, action: "created", userId, version: inserted.version });
          return { ok: true, id: inserted.id, version: inserted.version, created: true };
        }),
        v,
      ),

    save: ({ id, version, values, userId }) =>
      mapped(() =>
        transact(async (run) => {
          const row = await opened(run, id, version);
          if (isFailure(row)) return row;
          if (row.status !== "draft" && row.status !== "published") return fail("INVALID");
          const locked = kindLocked(row, values);
          if (locked) return locked;
          if (row.status === "published") {
            const problems = publishProblems(values);
            if (Object.keys(problems).length > 0) return fail("NOT_READY", problems);
          }
          const saved = await writeFields(run, { id, version, values, userId, status: sql`status` });
          if (isFailure(saved)) return saved;
          if (row.status === "published") await event(run, { id, action: "updated", userId, version: saved });
          return ok(id, saved);
        }),
        values,
      ),

    publish: ({ id, version, values, checklist, userId }) =>
      mapped(() =>
        transact(async (run) => {
          const row = await opened(run, id, version);
          if (isFailure(row)) return row;
          // From a draft the form is saved with the publish; from review the stored row is published as is.
          if (row.status === "draft" ? values === null : row.status !== "in_review" || values !== null)
            return fail("INVALID");
          const locked = kindLocked(row, values);
          if (locked) return locked;
          const problems = publishProblems(values ?? row);
          if (Object.keys(problems).length > 0) return fail("NOT_READY", problems);
          let next: number;
          if (values) {
            const saved = await writeFields(run, { id, version, values, userId, status: sql`'published'` });
            if (isFailure(saved)) return saved;
            next = saved;
          } else {
            const [saved] = bumped.parse(
              await run(sql`UPDATE content_items SET status = 'published', version = version + 1,
                  updated_by = ${userId}::int
                WHERE id = ${id}::bigint AND version = ${version}::int RETURNING version`),
            );
            if (!saved) return fail("STALE");
            next = saved.version;
          }
          await event(run, { id, action: "published", userId, version: next, checklist });
          return ok(id, next);
        }),
        values,
      ),

    sendToReview: ({ id, version, values, userId }) =>
      mapped(() =>
        transact(async (run) => {
          const row = await opened(run, id, version);
          if (isFailure(row)) return row;
          if (row.status !== "draft") return fail("INVALID");
          const locked = kindLocked(row, values);
          if (locked) return locked;
          const problems = publishProblems(values);
          if (Object.keys(problems).length > 0) return fail("NOT_READY", problems);
          const saved = await writeFields(run, { id, version, values, userId, status: sql`'in_review'` });
          if (isFailure(saved)) return saved;
          await event(run, { id, action: "sent_to_review", userId, version: saved });
          return ok(id, saved);
        }),
        values,
      ),

    // Any staff member, the sender included (review is optional, not two-person). Content stays as it was.
    requestChanges: ({ comment, ...input }) => move(input, "in_review", sql`'draft'`, "changes_requested", comment),

    archive: (input) => move(input, "published", sql`'archived'`, "archived"),
    restore: (input) => move(input, "archived", sql`'draft'`, "restored"),

    remove: ({ id, version }) =>
      mapped(() =>
        transact(async (run) => {
          const row = await opened(run, id, version);
          if (isFailure(row)) return row;
          if (row.status !== "draft" || row.everPublished) return fail("INVALID");
          // History and route links go with the item (ON DELETE CASCADE).
          await run(sql`DELETE FROM content_items WHERE id = ${id}::bigint AND version = ${version}::int`);
          return { ok: true } as const;
        }),
      ),
  };
}

export const dbContentWriter: ContentWriter = createContentWriter(dbTransact);

// ---------------------------------------------------------------- actions

/** A real field name (own key, never a prototype name such as "toString"). */
export const isFieldKey = (key: unknown): key is ContentFieldKey =>
  typeof key === "string" && Object.hasOwn(contentFieldsSchema.shape, key);

/** Our schemas' messages are content.errors keys (one word); zod's own ("Invalid input: expected …") are not. */
const errorKey = (message: string) => (/^[A-Za-z]{1,40}$/.test(message) ? message : "invalid");

/** Field (or checklist, or comment) → content.errors key from a zod error on an action input. */
function fieldErrors(error: z.ZodError): ContentFieldErrors | undefined {
  const out: ContentFieldErrors = {};
  for (const issue of error.issues) {
    const [head, field] = issue.path;
    if (head === "fields" && isFieldKey(field)) out[field] ??= errorKey(issue.message);
    if (head === "checklist") out.checklist = "checklistIncomplete";
    if (head === "comment") out.comment ??= errorKey(issue.message);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const invalid = (error: z.ZodError) => fail("INVALID", fieldErrors(error));

const errorName = (error: unknown) =>
  error instanceof Error && /^\w{1,40}$/.test(error.name) ? error.name : "-";

/** The 30.1 Server Actions' logic; actions.ts binds getStaff, the database writer, the image base and the log. */
export function createContentActions(deps: {
  getStaff: GetStaff;
  writer: ContentWriter;
  /** R2_CONTENT_PUBLIC_URL without a trailing slash, or null while unset. */
  imageBase: () => string | null;
  log: (line: string) => void;
}) {
  /** Body images must be the content bucket's own URLs (the shared schema can't know the bucket). */
  const bodyProblem = (values: ContentFields | undefined) => {
    if (!values || values.body === null) return null;
    const problem = tiptapProblem(values.body, deps.imageBase());
    return problem ? fail("INVALID", { body: problem }) : null;
  };

  async function guarded<T extends ContentWriteResult | ContentCreateResult | ContentDeleteResult>(
    action: string,
    id: string | null,
    work: (userId: number) => Promise<T | ContentFailure>,
  ): Promise<T | ContentFailure> {
    const staff = await deps.getStaff();
    if (!staff) return fail("UNAUTHORIZED");
    try {
      const out = await work(staff.userId);
      if (out.ok) {
        const itemId = "id" in out ? out.id : id;
        const version = "version" in out ? ` version=${out.version}` : "";
        deps.log(`content.${action} actor=${staff.userId} item=${itemId}${version}`);
      }
      return out;
    } catch (error) {
      deps.log(
        `content.${action}_failed actor=${staff.userId} item=${id ?? "-"} name=${errorName(error)} code=${errorCodeToken(error)}`,
      );
      return fail("FAILED");
    }
  }
  /** The id for a failure log line, only when it is a plain id. */
  const idOf = (input: unknown) => {
    const id: unknown = Reflect.get(Object(input), "id");
    return typeof id === "string" && /^\d{1,18}$/.test(id) ? id : null;
  };

  return {
    createContent: (input: CreateContentInput) =>
      guarded("create", null, async (userId) => {
        const parsed = createContentInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        const values = parsed.data.fields;
        return (
          bodyProblem(values) ?? deps.writer.create({ createKey: parsed.data.createKey, values, userId })
        );
      }),

    saveContent: (input: SaveContentInput) =>
      guarded("save", idOf(input), async (userId) => {
        const parsed = saveContentInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        const { id, version, fields: values } = parsed.data;
        return bodyProblem(values) ?? deps.writer.save({ id, version, values, userId });
      }),

    publishContent: (input: PublishContentInput) =>
      guarded("publish", idOf(input), async (userId) => {
        const parsed = publishContentInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        const { id, version, checklist, fields } = parsed.data;
        return (
          bodyProblem(fields) ??
          deps.writer.publish({ id, version, checklist, values: fields ?? null, userId })
        );
      }),

    sendToReview: (input: SendToReviewInput) =>
      guarded("send_to_review", idOf(input), async (userId) => {
        const parsed = sendToReviewInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        const { id, version, fields: values } = parsed.data;
        return bodyProblem(values) ?? deps.writer.sendToReview({ id, version, values, userId });
      }),

    requestChanges: (input: RequestChangesInput) =>
      guarded("request_changes", idOf(input), async (userId) => {
        const parsed = requestChangesInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        return deps.writer.requestChanges({ ...parsed.data, userId });
      }),

    archiveContent: (input: ContentVersionInput) =>
      guarded("archive", idOf(input), async (userId) => {
        const parsed = contentVersionInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        return deps.writer.archive({ ...parsed.data, userId });
      }),

    restoreContent: (input: ContentVersionInput) =>
      guarded("restore", idOf(input), async (userId) => {
        const parsed = contentVersionInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        return deps.writer.restore({ ...parsed.data, userId });
      }),

    deleteContentDraft: (input: ContentVersionInput) =>
      guarded<ContentDeleteResult>("delete", idOf(input), async () => {
        const parsed = contentVersionInputSchema.safeParse(input);
        if (!parsed.success) return invalid(parsed.error);
        return deps.writer.remove(parsed.data);
      }),
  };
}
