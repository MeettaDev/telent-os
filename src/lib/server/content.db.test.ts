// 30.1 review: the content writer and the SQL trigger rules on the real database (Neon). Every transaction here is
// rolled back; no row is kept (the content tables' row counts are checked before and after). Expected refusals run
// inside a savepoint so the transaction goes on. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { z } from "zod";
import type { ContentFieldsInput } from "@/features/content/schemas";
import { PATH_LINE_MAX, contentFieldsSchema } from "@/features/content/schemas";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  content: typeof import("./content");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let staffId: number;
let studentId: number;
let routeId: string;
let start: unknown;

class Rollback extends Error {}
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
type Run = (query: import("./generated/prisma/client").Prisma.Sql) => Promise<unknown[]>;

const KEY = `content/${randomUUID()}.jpg`;
const base: ContentFieldsInput = {
  kind: "video",
  language: "en",
  category: "scholarships",
  title: "UAT 30 db test",
  summary: null,
  coverKey: KEY,
  videoUrl: "https://youtu.be/uat30",
  videoMinutes: 3,
  body: null,
  universityId: null,
  routeIds: [],
  showForGoals: ["scholar"],
  cta: "scholarship_options",
  featuredUntil: null,
  sourceUrl: "https://www.studyinkorea.go.kr/",
  applicationsOpenOn: null,
  deadlineOn: "2027-03-01",
  studentShown: null,
  consentSignedOn: null,
  showInPaths: false,
  pathBefore: null,
  pathAfter: null,
};
const values = (over: Partial<ContentFieldsInput> = {}) => contentFieldsSchema.parse({ ...base, ...over });
const checklist = { consent: true, style: true, cta: true, facts: true, promises: true } as const;

async function counts() {
  const S = m.Prisma.sql;
  return m.db.$queryRaw(S`SELECT (SELECT count(*)::int FROM content_items) AS items,
    (SELECT count(*)::int FROM content_item_routes) AS routes, (SELECT count(*)::int FROM content_item_events) AS events,
    (SELECT max(id)::text FROM content_items) AS "maxId"`);
}

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    content: await import("./content"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const idRow = z.array(z.object({ id: z.number() })).length(1);
  [{ id: staffId }] = idRow.parse(await m.db.$queryRaw`SELECT id FROM users
    WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`);
  [{ id: studentId }] = idRow.parse(await m.db.$queryRaw`SELECT id FROM users WHERE role = 'student' ORDER BY id LIMIT 1`);
  [{ id: routeId }] = z
    .array(z.object({ id: z.string() }))
    .length(1)
    .parse(await m.db.$queryRaw`SELECT id FROM routes WHERE active ORDER BY id LIMIT 1`);
  start = await counts();
});

after(async () => {
  if (!enabled) return;
  assert.deepEqual(await counts(), start, "no content rows kept");
});

/** Runs fn in a transaction that is always rolled back. */
async function rolledBack(fn: (run: Run, tx: Tx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx: Tx) => {
        await fn((query) => tx.$queryRaw<unknown[]>(query), tx);
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 240_000 },
    ),
    Rollback,
  );
}

/** The statement is refused by the database; the transaction goes on (savepoint). */
async function refused(tx: Tx, run: Run, query: import("./generated/prisma/client").Prisma.Sql, pattern: RegExp) {
  await tx.$executeRawUnsafe("SAVEPOINT probe");
  await assert.rejects(run(query), (error: unknown) => pattern.test(String(error)));
  await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT probe");
}

/** The statement goes through; it is undone at once (savepoint) so the steps after it see the row as before. */
async function allowed(tx: Tx, run: Run, query: import("./generated/prisma/client").Prisma.Sql) {
  await tx.$executeRawUnsafe("SAVEPOINT probe");
  await run(query);
  await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT probe");
}

const writerOn = (run: Run) => m.content.createContentWriter((fn) => fn(run), () => {});

test("the full life: create, save, publish, edit live, archive, restore; versions and history match", opts, async () => {
  await rolledBack(async (run) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const createKey = randomUUID();
    const created = await w.create({ createKey, values: values({ routeIds: [routeId] }), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    // A retry with the same key: the same item, no second created event.
    assert.deepEqual(await w.create({ createKey, values: values(), userId: staffId }), { ...created, created: false });
    assert.deepEqual(await w.save({ id, version: 1, values: values({ title: "UAT 30 db test v2" }), userId: staffId }), { ok: true, id, version: 2 });
    // Stale: the old version again.
    assert.deepEqual(await w.save({ id, version: 1, values: values(), userId: staffId }), { ok: false, error: "STALE" });
    // Publish rules are checked before the database.
    const notReady = await w.publish({ id, version: 2, values: values({ sourceUrl: null }), checklist, userId: staffId });
    assert.deepEqual(notReady, { ok: false, error: "NOT_READY", fields: { sourceUrl: "sourceRequired" } });
    assert.deepEqual(await w.publish({ id, version: 2, values: values(), checklist, userId: staffId }), { ok: true, id, version: 3 });
    const seen = await run(S`SELECT id::text AS id, route_ids FROM published_content WHERE id = ${id}::bigint`);
    assert.equal(seen.length, 1);
    // Routes-only save still bumps the version; an updated event.
    assert.deepEqual(await w.save({ id, version: 3, values: values({ routeIds: [] }), userId: staffId }), { ok: true, id, version: 4 });
    // Video -> post refused once published.
    const toPost = await w.save({ id, version: 4, values: values({ kind: "post", videoUrl: null, videoMinutes: null, body: { type: "doc", content: [] } }), userId: staffId });
    assert.deepEqual(toPost, { ok: false, error: "INVALID", fields: { kind: "kindLocked" } });
    assert.deepEqual(await w.archive({ id, version: 4, userId: staffId }), { ok: true, id, version: 5 });
    assert.equal((await run(S`SELECT 1 FROM published_content WHERE id = ${id}::bigint`)).length, 0);
    assert.deepEqual(await w.save({ id, version: 5, values: values(), userId: staffId }), { ok: false, error: "INVALID" });
    assert.deepEqual(await w.restore({ id, version: 5, userId: staffId }), { ok: true, id, version: 6 });
    // A restored item keeps its publish history and can't be deleted.
    assert.deepEqual(await w.remove({ id, version: 6 }), { ok: false, error: "INVALID" });
    const history = z
      .array(z.object({ action: z.string(), version: z.number(), checklist: z.unknown() }))
      .parse(await run(S`SELECT action, version, checklist FROM content_item_events WHERE content_id = ${id}::bigint ORDER BY id`));
    assert.deepEqual(
      history.map((e) => `${e.action}@${e.version}`),
      ["created@1", "published@3", "updated@4", "archived@5", "restored@6"],
    );
    assert.deepEqual(history[1]?.checklist, checklist);
    const detail = await m.content.getContent(id, { run, imageBase: "https://content.example.com" });
    assert.equal(detail?.item.status, "draft");
    assert.equal(detail?.item.everPublished, true);
    assert.equal(detail?.item.canDelete, false);
    assert.equal(detail?.history[0]?.action, "restored");
    const list = await m.content.listContent({ page: 1, q: "UAT 30 db test", kind: "video", status: "all" }, { run });
    assert.ok(list.items.some((i) => i.id === id));
  });
});

test("delete removes a never-published draft with its history; another session's createKey is refused", opts, async () => {
  await rolledBack(async (run) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const createKey = randomUUID();
    const created = await w.create({ createKey, values: values(), userId: staffId });
    assert.ok(created.ok);
    const [other] = z.array(z.object({ id: z.number() })).parse(
      await run(S`SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL
        AND id <> ${staffId}::int ORDER BY id LIMIT 1`),
    );
    if (other) assert.deepEqual(await w.create({ createKey, values: values(), userId: other.id }), { ok: false, error: "INVALID" });
    assert.deepEqual(await w.remove({ id: created.id, version: 2 }), { ok: false, error: "STALE" });
    assert.deepEqual(await w.remove({ id: created.id, version: 1 }), { ok: true });
    assert.equal((await run(S`SELECT 1 FROM content_item_events WHERE content_id = ${created.id}::bigint`)).length, 0);
    assert.deepEqual(await w.save({ id: created.id, version: 1, values: values(), userId: staffId }), { ok: false, error: "NOT_FOUND" });
  });
});

test("trigger rules: non-staff writer, version jump, frozen archive, publish CHECK, history guards, delete guard", opts, async () => {
  await rolledBack(async (run, tx) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    await refused(tx, run, S`INSERT INTO content_items (create_key, kind, language, category, title, created_by, updated_by)
      VALUES (${randomUUID()}::uuid, 'video', 'en', 'career_paths', 'UAT 30 x', ${studentId}::int, ${studentId}::int)`, /not active staff/);
    const created = await w.create({ createKey: randomUUID(), values: values(), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    await refused(tx, run, S`UPDATE content_items SET title = 'UAT 30 y', version = version + 2, updated_by = ${staffId}::int
      WHERE id = ${id}::bigint`, /stale version/);
    await refused(tx, run, S`UPDATE content_items SET updated_by = ${studentId}::int, version = version + 1
      WHERE id = ${id}::bigint`, /not active staff/);
    // Publish CHECK (30.2-content-publish-rules.sql): a post needs a cover; a video or short may publish without one
    // (the stricter not-YouTube cover rule is the app's, publishProblems); every item needs the source link.
    const publishAs = (kind: "video" | "short" | "post", cover: string | null, source: string | null) =>
      kind === "post"
        ? S`UPDATE content_items SET status = 'published', kind = 'post', video_url = NULL, video_minutes = NULL,
            body = '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb, cover_key = ${cover}, source_url = ${source},
            version = version + 1, updated_by = ${staffId}::int WHERE id = ${id}::bigint`
        : S`UPDATE content_items SET status = 'published', kind = ${kind}, cover_key = ${cover}, source_url = ${source},
            version = version + 1, updated_by = ${staffId}::int WHERE id = ${id}::bigint`;
    const source = base.sourceUrl;
    await refused(tx, run, publishAs("post", null, source), /content_published_ready/);
    await allowed(tx, run, publishAs("post", KEY, source));
    await allowed(tx, run, publishAs("video", null, source));
    await allowed(tx, run, publishAs("short", null, source));
    for (const kind of ["video", "short", "post"] as const)
      await refused(tx, run, publishAs(kind, KEY, null), /content_published_ready/);
    await refused(tx, run, S`DELETE FROM content_item_events WHERE content_id = ${id}::bigint`, /deleted only with their item/);
    await refused(tx, run, S`UPDATE content_item_events SET version = 1 WHERE content_id = ${id}::bigint`, /never change/);
    await refused(tx, run, S`TRUNCATE content_item_events`, /never truncated/);
    const published = await w.publish({ id, version: 1, values: values(), checklist, userId: staffId });
    assert.ok(published.ok);
    await refused(tx, run, S`DELETE FROM content_items WHERE id = ${id}::bigint`, /never-published drafts/);
    await refused(tx, run, S`UPDATE content_items SET status = 'draft', version = version + 1, updated_by = ${staffId}::int
      WHERE id = ${id}::bigint`, /cannot move/);
    const archived = await w.archive({ id, version: 2, userId: staffId });
    assert.ok(archived.ok);
    await refused(tx, run, S`UPDATE content_items SET status = 'draft', title = 'UAT 30 z', version = version + 1,
      updated_by = ${staffId}::int WHERE id = ${id}::bigint`, /frozen/);
    await refused(tx, run, S`INSERT INTO content_item_routes (content_id, route_id) VALUES (${id}::bigint, ${routeId})`, /frozen/);
    // The lead's cleanup: only "UAT 30" rows, only with the LOCAL setting on.
    await tx.$executeRawUnsafe("SET LOCAL meetta.content_cleanup = 'on'");
    await run(S`UPDATE content_items SET status = 'draft', version = version + 1, updated_by = ${staffId}::int WHERE id = ${id}::bigint`);
    await run(S`UPDATE content_items SET title = 'Not a test', version = version + 1, updated_by = ${staffId}::int WHERE id = ${id}::bigint`);
    const republished = await w.publish({ id, version: 5, values: values({ title: "Not a test" }), checklist, userId: staffId });
    assert.ok(republished.ok);
    await refused(tx, run, S`DELETE FROM content_items WHERE id = ${id}::bigint`, /never-published drafts/);
    const save = await w.save({ id, version: 6, values: values(), userId: staffId });
    assert.ok(save.ok);
    await run(S`DELETE FROM content_items WHERE id = ${id}::bigint`);
    assert.equal((await run(S`SELECT 1 FROM content_item_events WHERE content_id = ${id}::bigint`)).length, 0);
  });
});

test("status moves: review is frozen and leaves only to draft or published; no shortcuts; restored drafts and truncates guarded", opts, async () => {
  await rolledBack(async (run, tx) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const bump = S`version = version + 1, updated_by = ${staffId}::int`;
    const created = await w.create({ createKey: randomUUID(), values: values(), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    // (b) draft → archived is not a move.
    await refused(tx, run, S`UPDATE content_items SET status = 'archived', ${bump} WHERE id = ${id}::bigint`, /cannot move/);
    // (a) draft → in_review is accepted; content and routes are frozen there.
    await run(S`UPDATE content_items SET status = 'in_review', ${bump} WHERE id = ${id}::bigint`);
    // Staying in review isn't a move; leaving it to draft or published with changed content is refused as frozen.
    await refused(tx, run, S`UPDATE content_items SET title = 'UAT 30 changed', ${bump} WHERE id = ${id}::bigint`, /cannot move/);
    await refused(tx, run, S`UPDATE content_items SET status = 'draft', title = 'UAT 30 changed', ${bump} WHERE id = ${id}::bigint`, /frozen/);
    await refused(tx, run, S`INSERT INTO content_item_routes (content_id, route_id) VALUES (${id}::bigint, ${routeId})`, /frozen/);
    await refused(tx, run, S`UPDATE content_items SET status = 'archived', ${bump} WHERE id = ${id}::bigint`, /cannot move/);
    // The writer refuses to save in review too (no database error).
    assert.deepEqual(await w.save({ id, version: 2, values: values(), userId: staffId }), { ok: false, error: "INVALID" });
    await run(S`UPDATE content_items SET status = 'draft', ${bump} WHERE id = ${id}::bigint`);
    // Publish (v4), archive (v5): archived → published is not a move.
    assert.ok((await w.publish({ id, version: 3, values: values(), checklist, userId: staffId })).ok);
    assert.ok((await w.archive({ id, version: 4, userId: staffId })).ok);
    await refused(tx, run, S`UPDATE content_items SET status = 'published', ${bump} WHERE id = ${id}::bigint`, /cannot move/);
    // (c) A restored draft keeps its publish history: a raw delete without the cleanup setting is refused.
    assert.ok((await w.restore({ id, version: 5, userId: staffId })).ok);
    await refused(tx, run, S`DELETE FROM content_items WHERE id = ${id}::bigint`, /never-published drafts/);
    // (d) The item and route tables are never truncated.
    await refused(tx, run, S`TRUNCATE content_items CASCADE`, /never truncated/);
    await refused(tx, run, S`TRUNCATE content_item_routes`, /never truncated/);
    const left = z
      .array(z.object({ status: z.string(), version: z.number() }))
      .parse(await run(S`SELECT status, version FROM content_items WHERE id = ${id}::bigint`));
    assert.deepEqual(left, [{ status: "draft", version: 6 }]);
  });
});

test("30.2 review loop: send, request changes (note on the draft), send again, publish from review; stale and frozen refused", opts, async () => {
  await rolledBack(async (run) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const created = await w.create({ createKey: randomUUID(), values: values({ routeIds: [routeId] }), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    // Send to review checks the publish rules on the form it saves.
    assert.deepEqual(await w.sendToReview({ id, version: 1, values: values({ sourceUrl: null }), userId: staffId }), {
      ok: false,
      error: "NOT_READY",
      fields: { sourceUrl: "sourceRequired" },
    });
    assert.deepEqual(await w.sendToReview({ id, version: 1, values: values({ title: "UAT 30 review", routeIds: [routeId] }), userId: staffId }), { ok: true, id, version: 2 });
    let detail = await m.content.getContent(id, { run });
    assert.equal(detail?.item.status, "in_review");
    assert.equal(detail?.item.title, "UAT 30 review");
    assert.equal(detail?.review?.sentBy.id, staffId);
    assert.equal(detail?.changesNote, null);
    // Stale review actions are refused; a second send from review is not a move.
    assert.deepEqual(await w.sendToReview({ id, version: 1, values: values(), userId: staffId }), { ok: false, error: "STALE" });
    assert.deepEqual(await w.sendToReview({ id, version: 2, values: values(), userId: staffId }), { ok: false, error: "INVALID" });
    assert.deepEqual(await w.requestChanges({ id, version: 1, comment: "Fix", userId: staffId }), { ok: false, error: "STALE" });
    // The sender may request changes too.
    assert.deepEqual(await w.requestChanges({ id, version: 2, comment: "Add the scholarship page link.", userId: staffId }), { ok: true, id, version: 3 });
    detail = await m.content.getContent(id, { run });
    assert.equal(detail?.item.status, "draft");
    assert.equal(detail?.review, null);
    assert.equal(detail?.changesNote?.comment, "Add the scholarship page link.");
    assert.equal(detail?.changesNote?.by.id, staffId);
    assert.equal(detail?.history[0]?.comment, "Add the scholarship page link.");
    assert.deepEqual(await w.requestChanges({ id, version: 3, comment: "Again", userId: staffId }), { ok: false, error: "INVALID" });
    // A save clears the note (version moves on); then send again.
    assert.deepEqual(await w.save({ id, version: 3, values: values({ title: "UAT 30 review v2", routeIds: [routeId] }), userId: staffId }), { ok: true, id, version: 4 });
    assert.equal((await m.content.getContent(id, { run }))?.changesNote, null);
    assert.deepEqual(await w.sendToReview({ id, version: 4, values: values({ title: "UAT 30 review v2", routeIds: [routeId] }), userId: staffId }), { ok: true, id, version: 5 });
    // The In review chip count follows the search and matches the filtered rows.
    const list = await m.content.listContent({ page: 1, q: "UAT 30 review v2", kind: "all", status: "in_review" }, { run });
    assert.equal(list.counts.inReview, list.total);
    assert.ok(list.items.some((i) => i.id === id && i.status === "in_review"));
    // Publish from review: changed fields refused (frozen); stale refused; the stored row publishes as is.
    assert.deepEqual(await w.publish({ id, version: 5, values: values({ title: "UAT 30 changed" }), checklist, userId: staffId }), { ok: false, error: "INVALID" });
    assert.deepEqual(await w.publish({ id, version: 4, values: null, checklist, userId: staffId }), { ok: false, error: "STALE" });
    assert.deepEqual(await w.publish({ id, version: 5, values: null, checklist, userId: staffId }), { ok: true, id, version: 6 });
    detail = await m.content.getContent(id, { run });
    assert.equal(detail?.item.status, "published");
    assert.equal(detail?.item.title, "UAT 30 review v2");
    assert.deepEqual(detail?.item.routeIds, [routeId]);
    assert.equal((await run(S`SELECT 1 FROM published_content WHERE id = ${id}::bigint`)).length, 1);
    const history = z
      .array(z.object({ action: z.string(), version: z.number(), comment: z.string().nullable() }))
      .parse(await run(S`SELECT action, version, comment FROM content_item_events WHERE content_id = ${id}::bigint ORDER BY id`));
    assert.deepEqual(
      history.map((e) => `${e.action}@${e.version}`),
      ["created@1", "sent_to_review@2", "changes_requested@3", "sent_to_review@5", "published@6"],
    );
  });
});

test("30.2 trigger: in_review → published with unchanged content is accepted; the comment CHECK holds", opts, async () => {
  await rolledBack(async (run, tx) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const created = await w.create({ createKey: randomUUID(), values: values(), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    await run(S`UPDATE content_items SET status = 'in_review', version = version + 1, updated_by = ${staffId}::int WHERE id = ${id}::bigint`);
    await refused(tx, run, S`INSERT INTO content_item_events (content_id, action, actor_id, version, comment)
      VALUES (${id}::bigint, 'changes_requested', ${staffId}::int, 2, ' padded ')`, /content_event_comment/);
    await refused(tx, run, S`INSERT INTO content_item_events (content_id, action, actor_id, version)
      VALUES (${id}::bigint, 'changes_requested', ${staffId}::int, 2)`, /content_event_comment/);
    await run(S`UPDATE content_items SET status = 'published', version = version + 1, updated_by = ${staffId}::int WHERE id = ${id}::bigint`);
    const left = z.array(z.object({ status: z.string() })).parse(await run(S`SELECT status FROM content_items WHERE id = ${id}::bigint`));
    assert.deepEqual(left, [{ status: "published" }]);
  });
});

test("30.2 review actions by a student or a deactivated staff member: STALE (trigger), nothing written", opts, async () => {
  await rolledBack(async (run) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const [gone] = z.array(z.object({ id: z.number() })).parse(
      await run(S`SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NOT NULL ORDER BY id LIMIT 1`),
    );
    const outsiders = [studentId, ...(gone ? [gone.id] : [])];
    const created = await w.create({ createKey: randomUUID(), values: values({ routeIds: [routeId] }), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    const events = async () =>
      z.array(z.object({ n: z.number() })).parse(
        await run(S`SELECT count(*)::int AS n FROM content_item_events WHERE content_id = ${id}::bigint`),
      )[0]?.n;
    const before = await events();
    // Each refusal runs in its own savepoint (the writer's statement fails and aborts the transaction otherwise).
    const attempt = async (fn: () => Promise<unknown>) => {
      await run(S`SAVEPOINT actor_probe`);
      const out = await fn();
      await run(S`ROLLBACK TO SAVEPOINT actor_probe`);
      return out;
    };
    for (const userId of outsiders)
      assert.deepEqual(await attempt(() => w.sendToReview({ id, version: 1, values: values(), userId })), { ok: false, error: "STALE" }, `send ${userId}`);
    assert.ok((await w.sendToReview({ id, version: 1, values: values(), userId: staffId })).ok);
    for (const userId of outsiders)
      assert.deepEqual(await attempt(() => w.requestChanges({ id, version: 2, comment: "Fix", userId })), { ok: false, error: "STALE" }, `ask ${userId}`);
    assert.equal(await events(), (before ?? 0) + 1);
    const left = z.array(z.object({ status: z.string(), version: z.number() })).parse(
      await run(S`SELECT status, version FROM content_items WHERE id = ${id}::bigint`),
    );
    assert.deepEqual(left, [{ status: "in_review", version: 2 }]);
  });
});

test("31.1 Paths: a tick without a summary maps the CHECK to summary: requiredForPaths; a published item edits a line", opts, async () => {
  await rolledBack(async (run, tx) => {
    const S = m.Prisma.sql;
    const w = writerOn(run);
    const created = await w.create({ createKey: randomUUID(), values: values(), userId: staffId });
    assert.ok(created.ok);
    const id = created.id;
    // Past zod on purpose (zod refuses this first): the database CHECK content_paths_ready answers, mapped to
    // only what is missing (both lines are there).
    const noSummary = { ...values(), showInPaths: true, pathBefore: "Factory job", pathAfter: "GKS scholarship" };
    // In a savepoint: the refusal aborts the statement, and this probe shares one transaction.
    await tx.$executeRawUnsafe("SAVEPOINT probe");
    assert.deepEqual(await w.save({ id, version: 1, values: noSummary, userId: staffId }), {
      ok: false,
      error: "INVALID",
      fields: { summary: "requiredForPaths" },
    });
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT probe");
    const ticked = values({ summary: "Got a GKS place", showInPaths: true, pathBefore: "Factory job", pathAfter: "GKS scholarship" });
    // Publishing the draft saves its Paths fields in the same transaction.
    assert.deepEqual(await w.publish({ id, version: 1, values: ticked, checklist, userId: staffId }), { ok: true, id, version: 2 });
    const edited = values({ summary: "Got a GKS place", showInPaths: true, pathBefore: "Factory job", pathAfter: "GKS-U scholarship" });
    assert.deepEqual(await w.save({ id, version: 2, values: edited, userId: staffId }), { ok: true, id, version: 3 });
    const detail = await m.content.getContent(id, { run });
    assert.deepEqual(
      [detail?.item.status, detail?.item.showInPaths, detail?.item.pathBefore, detail?.item.pathAfter],
      ["published", true, "Factory job", "GKS-U scholarship"],
    );
    const seen = await run(S`SELECT path_after FROM published_content WHERE id = ${id}::bigint`);
    assert.deepEqual(seen, [{ path_after: "GKS-U scholarship" }]);
    // The SQL CHECK holds the same limit and refused class as the zod schema.
    const [check] = (await run(S`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'content_path_lines'`)) as { def: string }[];
    assert.ok(check?.def.includes(`<= ${PATH_LINE_MAX}`), "limit");
    assert.ok(/u200b/i.test(check?.def ?? "") && /u2066/i.test(check?.def ?? ""), "refused class");
  });
});
