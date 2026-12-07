// Guides and templates (13.5) on real Postgres: each test runs inside one transaction that always
// rolls back (nothing stays; the tables refuse deletes). Rows are tagged with a random marker so the
// list checks ignore real guides. Student 1111 (permanent test student) is only an id the trigger refuses. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { GuideItem, TemplateItem } from "@/features/chat-content/lib/contract";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  guides: typeof import("./chat-guides");
  templates: typeof import("./chat-templates");
  share: typeof import("./inbox-share-guide");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    guides: await import("./chat-guides"),
    templates: await import("./chat-templates"),
    share: await import("./inbox-share-guide"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;
type Staff = { id: number; name: string };
type Ctx = { run: RunSql; a: Staff; b: Staff; student: number };

async function rolledBack(body: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const staff = z.array(z.object({ id: z.number(), name: z.string() })).parse(
          await run(m.Prisma.sql`
            SELECT id, name::text AS name FROM users
            WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 2`),
        );
        assert.equal(staff.length, 2, "two active staff");
        const [s] = await run(m.Prisma.sql`SELECT id FROM users WHERE role = 'student' AND id = 1111`);
        await body({ run, a: staff[0], b: staff[1], student: z.object({ id: z.number() }).parse(s).id });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

const as = (run: RunSql, userId: number) => ({ getStaff: async () => ({ userId }), run });
const page = async <T>(res: Response) => {
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  return (await res.json()) as { rows: T[]; total: number; page: number; pageSize: number };
};
const guideOf = (tag: string, n: string) => ({
  title: { en: `${tag} guide ${n}`, mm: `${tag} လမ်းညွှန် ${n}` },
  summary: { en: "Where to go" },
  body: { en: "Line 1\nLine 2", mm: "" },
});
function okItem<T>(r: { ok: true; item: T } | { ok: false; code: string }): T {
  assert.ok(r.ok, JSON.stringify(r));
  return r.item;
}

test("create, edit at the version, STALE on an old version, NOT_FOUND on a missing id", opts, async () => {
  await rolledBack(async ({ run, a, b }) => {
    const tag = `t${randomUUID().slice(0, 8)}`;
    const ga = m.guides.guideService(as(run, a.id));
    const created = okItem(await ga.create(guideOf(tag, "1")));
    assert.equal(created.version, 1);
    assert.equal(created.archived, false);
    assert.equal(created.editedBy, a.name);
    assert.deepEqual(created.title, { en: `${tag} guide 1`, mm: `${tag} လမ်းညွှန် 1` });
    assert.deepEqual(created.summary, { en: "Where to go", mm: "" });
    assert.deepEqual(created.body, { en: "Line 1\nLine 2", mm: "" }, "an empty Myanmar reads back as ''");
    const [stored] = await run(m.Prisma.sql`SELECT body FROM chat_guides WHERE id = ${created.id}::uuid`);
    assert.deepEqual(stored, { body: { en: "Line 1\nLine 2" } }, "an empty Myanmar is not stored");
    const blank = okItem(await ga.create({ ...guideOf(tag, "blank"), summary: { en: "S", mm: "   " } }));
    assert.deepEqual(blank.summary, { en: "S", mm: "" });
    const [blankRow] = await run(m.Prisma.sql`SELECT summary FROM chat_guides WHERE id = ${blank.id}::uuid`);
    assert.deepEqual(blankRow, { summary: { en: "S" } }, "a blank Myanmar is not stored");

    const gb = m.guides.guideService(as(run, b.id));
    const edited = okItem(await gb.update({ id: created.id, version: 1, ...guideOf(tag, "1b") }));
    assert.equal(edited.version, 2);
    assert.equal(edited.editedBy, b.name, "the last editor is the session staff");
    assert.ok(Date.parse(edited.editedAt) >= Date.parse(created.editedAt));
    assert.equal(edited.title.en, `${tag} guide 1b`);

    // A second save from a stale form (or a retry of the first) does not overwrite.
    assert.deepEqual(await ga.update({ id: created.id, version: 1, ...guideOf(tag, "1c") }), { ok: false, code: "STALE" });
    assert.equal((await ga.get(created.id))?.title.en, `${tag} guide 1b`);
    assert.deepEqual(await ga.update({ id: randomUUID(), version: 1, ...guideOf(tag, "x") }), { ok: false, code: "NOT_FOUND" });
    assert.deepEqual(await ga.archive({ id: randomUUID() }), { ok: false, code: "NOT_FOUND" });
    assert.equal(await ga.get(randomUUID()), null);
  });
});

test("archive sets archived_* = updated_*, restore clears them; both are retry-safe", opts, async () => {
  await rolledBack(async ({ run, a, b }) => {
    const tag = `t${randomUUID().slice(0, 8)}`;
    const t = m.templates.templateService(as(run, a.id));
    const created = okItem(await t.create({ label: { en: `${tag} hello` }, body: { en: "Hi, how can we help?", mm: "မင်္ဂလာပါ" } }));
    const tb = m.templates.templateService(as(run, b.id));
    const archived = okItem(await tb.archive({ id: created.id }));
    assert.equal(archived.archived, true);
    assert.equal(archived.version, 2);
    assert.equal(archived.editedBy, b.name);
    const row = async () =>
      (await run(m.Prisma.sql`
        SELECT archived_by, archived_at = updated_at AS same, updated_by FROM chat_reply_templates WHERE id = ${created.id}::uuid`))[0];
    assert.deepEqual(await row(), { archived_by: b.id, same: true, updated_by: b.id });

    assert.deepEqual(await tb.archive({ id: created.id }), { ok: true, item: archived }, "a repeat changes nothing");
    const restored = okItem(await t.restore({ id: created.id }));
    assert.equal(restored.archived, false);
    assert.equal(restored.version, 3);
    assert.deepEqual(await row(), { archived_by: null, same: null, updated_by: a.id });
    assert.deepEqual(await t.restore({ id: created.id }), { ok: true, item: restored });
    // Editing still works after a restore, at the new version.
    assert.equal(okItem(await t.update({ id: created.id, version: 3, label: { en: `${tag} hi` }, body: { en: "x" } })).version, 4);
  });
});

test("list: 30 a page, active first then newest, filter, search en and mm, LIKE characters literal", opts, async () => {
  await rolledBack(async ({ run, a }) => {
    const tag = `t${randomUUID().slice(0, 8)}`;
    const g = m.guides.guideService(as(run, a.id));
    const made: GuideItem[] = [];
    for (let i = 1; i <= 30; i++) made.push(okItem(await g.create(guideOf(tag, String(i).padStart(2, "0")))));
    // created_at is the transaction's now() for those; two later ones show "newest first".
    for (const [n, mins] of [["31", 1], ["32", 2]] as const) {
      const [row] = await run(m.Prisma.sql`
        INSERT INTO chat_guides (title, summary, body, created_by, created_at)
        VALUES (${JSON.stringify(guideOf(tag, n).title)}::jsonb, '{"en":"s"}', '{"en":"b"}', ${a.id}::int,
          now() + make_interval(mins => ${mins}::int))
        RETURNING id::text AS id`);
      const item = await g.get(z.object({ id: z.string() }).parse(row).id);
      assert.ok(item);
      made.push(item);
    }
    okItem(await g.archive({ id: made[29].id }));
    okItem(await g.archive({ id: made[0].id }));

    const list = (qs: string) => g.listResponse(new URLSearchParams(qs));
    const p1 = await page<GuideItem>(await list(`q=${tag}`));
    assert.equal(p1.total, 32);
    assert.equal(p1.pageSize, 30);
    assert.equal(p1.rows.length, 30);
    assert.ok(p1.rows.every((r) => !r.archived), "active rows first");
    assert.deepEqual([p1.rows[0].id, p1.rows[1].id], [made[31].id, made[30].id], "newest first");
    const p2 = await page<GuideItem>(await list(`q=${tag}&page=2`));
    assert.equal(p2.rows.length, 2);
    assert.ok(p2.rows.every((r) => r.archived), "archived rows last");
    assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size, 32, "no row twice across pages");

    const active = await page<GuideItem>(await list(`q=${tag}&filter=active`));
    assert.equal(active.total, 30);
    const archived = await page<GuideItem>(await list(`q=${tag}&filter=archived`));
    assert.deepEqual(archived.rows.map((r) => r.id).toSorted(), [made[0].id, made[29].id].toSorted());

    assert.equal((await page<GuideItem>(await list(`q=${tag}%20guide%2007`))).total, 1, "English title");
    assert.equal((await page<GuideItem>(await list(`q=${tag.toUpperCase()}%20GUIDE%2007`))).total, 1, "case-insensitive");
    assert.equal((await page<GuideItem>(await list(`q=${tag}%20လမ်းညွှန်%2012`))).total, 1, "Myanmar title");
    assert.equal((await page<GuideItem>(await list(`q=${tag}%25`))).total, 0, "% is literal");
    assert.equal((await page<GuideItem>(await list(`q=${tag}_guide`))).total, 0, "_ is literal");
    // Invalid params fall back to the defaults.
    const fallback = await page<GuideItem>(await list(`q=${tag}&page=-3&filter=deleted`));
    assert.equal(fallback.page, 1);
    assert.equal(fallback.total, 32);
    const far = await page<GuideItem>(await list(`q=${tag}&page=9`));
    assert.deepEqual([far.rows.length, far.total], [0, 32]);
  });
});

test("templates list searches the label", opts, async () => {
  await rolledBack(async ({ run, a }) => {
    const tag = `t${randomUUID().slice(0, 8)}`;
    const t = m.templates.templateService(as(run, a.id));
    okItem(await t.create({ label: { en: `${tag} Welcome`, mm: `${tag} ကြိုဆို` }, body: { en: "unrelated words" } }));
    const found = await page<TemplateItem>(await t.listResponse(new URLSearchParams(`q=${tag}%20ကြိုဆို`)));
    assert.equal(found.total, 1);
    assert.deepEqual(Object.keys(found.rows[0]).toSorted(), ["archived", "body", "editedAt", "editedBy", "id", "label", "version"]);
    assert.equal((await page<TemplateItem>(await t.listResponse(new URLSearchParams(`q=${tag}%20unrelated`)))).total, 0);
  });
});

test("a session user the trigger refuses (not active staff) gets FORBIDDEN, nothing written", opts, async () => {
  await rolledBack(async ({ run, student }) => {
    // getStaff would never return a student; this proves the trigger backs the app check up.
    const g = m.guides.guideService(as(run, student));
    assert.deepEqual(await g.create(guideOf("x", "1")), { ok: false, code: "FORBIDDEN" });
  });
});

test("shareGuide's store: students only; a guide's title, summary and archived state", opts, async () => {
  await rolledBack(async ({ run, a, student }) => {
    const store = m.share.sqlShareGuideStore(run);
    assert.equal(await store.student(student), "active");
    assert.equal(await store.student(a.id), null, "staff are not students");
    assert.equal(await store.student(2147483647), null);
    // "deactivated" can't be set up here: CHECK users_deactivated_staff refuses deactivatedAt on a student.
    const g = m.guides.guideService(as(run, a.id));
    const item = okItem(await g.create(guideOf("share", "1")));
    assert.deepEqual(await store.guide(item.id), { title: item.title, summary: item.summary, archived: false });
    okItem(await g.archive({ id: item.id }));
    assert.equal((await store.guide(item.id))?.archived, true);
    assert.equal(await store.guide(randomUUID()), null);
  });
});
