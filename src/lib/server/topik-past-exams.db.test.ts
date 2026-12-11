// 09.5 past exams: the SQL store on real Postgres, each test inside one transaction that always rolls
// back (nothing stays). Refused statements run in a SAVEPOINT. R2 is a fake (no objects are written).
// Rows go on test student 1240 (the lead's 09.5 test student) and test student 13 as "another student".
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";
import type { ObjectHead, R2Writer } from "./r2";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

const STUDENT = 1240;
const OTHER_STUDENT = 13;

type Mods = {
  db: typeof import("./db").db;
  past: typeof import("./topik-past-exams");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    past: await import("./topik-past-exams"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;
type Ctx = {
  run: RunSql;
  guarded: RunSql;
  store: import("./topik-past-exams").PastExamStore;
  staffId: number;
  objects: Map<string, ObjectHead>;
  actions: (userId?: number) => import("./topik-past-exams").PastExamActions;
};

const sqlState = (error: unknown) => {
  const get = (v: unknown, k: string): unknown => (typeof v === "object" && v !== null ? Reflect.get(v, k) : undefined);
  return get(get(get(get(error, "meta"), "driverAdapterError"), "cause"), "originalCode") ?? get(error, "code");
};

async function rolledBack(body: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        let n = 0;
        const transact: import("./sql").Transact = async (fn) => {
          const name = m.Prisma.raw(`past_sp_${++n}`);
          await tx.$executeRaw`SAVEPOINT ${name}`;
          try {
            const out = await fn(run);
            await tx.$executeRaw`RELEASE SAVEPOINT ${name}`;
            return out;
          } catch (error) {
            await tx.$executeRaw`ROLLBACK TO SAVEPOINT ${name}`;
            throw error;
          }
        };
        const guarded: RunSql = (query) => transact((r) => r(query));
        const [admin] = await run(m.Prisma.sql`
          SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`);
        const staffId = z.object({ id: z.number() }).parse(admin).id;
        const store = m.past.sqlPastExamStore(guarded, transact);
        const objects = new Map<string, ObjectHead>();
        const r2: R2Writer = {
          presignPut: async (key) => ({ url: `https://r2.test/${key}`, expiresAt: "x" }),
          head: async (key) => objects.get(key) ?? null,
          async copy(from, to) {
            const h = objects.get(from);
            if (h) objects.set(to, h);
            return !!h;
          },
          remove: async (key) => void objects.delete(key),
        };
        const actions = (userId = staffId) =>
          m.past.createPastExamActions({ requireStaff: async () => ({ userId }), store, r2: () => r2, log: () => {}, logError: () => {} });
        await body({ run, guarded, store, staffId, objects, actions });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 240_000 },
    ),
    Rollback,
  );
}

const pdf: ObjectHead = { size: 1000, contentType: "application/pdf", etag: '"e"' };
const exam = { studentId: STUDENT, examLabel: "UAT 09.5 TOPIK 91", testDate: "2024-04-14", level: 3, totalScore: 152, fileId: null };

async function staged(ctx: Ctx, studentId = STUDENT) {
  const r = await ctx.actions().createPastExamUpload({ studentId, name: "report.pdf", mimeType: "application/pdf", sizeBytes: 1000 });
  assert.ok(r.ok, JSON.stringify(r));
  ctx.objects.set(`staging/${r.fileId}`, pdf);
  return r.fileId;
}

async function fileRow(ctx: Ctx, id: string) {
  const [row] = await ctx.run(m.Prisma.sql`
    SELECT storage_key AS "storageKey", completed_at IS NOT NULL AS completed FROM topik_past_exam_files WHERE id = ${id}::uuid`);
  return row ? z.object({ storageKey: z.string(), completed: z.boolean() }).parse(row) : null;
}

test("create upload + save + list + Long-term read: key under the student folder, completed in the save, no key in the list", opts, () =>
  rolledBack(async (ctx) => {
    const fileId = await staged(ctx);
    const before = await fileRow(ctx, fileId);
    assert.match(before?.storageKey ?? "", new RegExp(`^students/[^/]+/topik-past/${fileId}\\.pdf$`));
    assert.equal(before?.completed, false);
    const saved = await ctx.actions().savePastExam({ ...exam, fileId });
    assert.ok(saved.ok, JSON.stringify(saved));
    assert.equal((await fileRow(ctx, fileId))?.completed, true);
    assert.ok(ctx.objects.has(before?.storageKey ?? ""));

    const list = await ctx.store.list(1, STUDENT);
    const row = list.rows.find((r) => r.id === saved.id);
    assert.ok(row);
    assert.deepEqual(
      { ...row, name: "n", addedBy: "a", createdAt: "c" },
      {
        id: saved.id, studentId: STUDENT, name: "n", studentActive: true, examLabel: "UAT 09.5 TOPIK 91", testDate: "2024-04-14",
        level: 3, totalScore: 152, file: { id: fileId, name: "report.pdf", mimeType: "application/pdf" }, addedBy: "a", createdAt: "c", version: 1,
      },
    );
    assert.equal(JSON.stringify(list).includes("students/"), false);
    assert.ok((await ctx.store.list(1)).total >= 1);
    assert.equal((await ctx.store.list(1, OTHER_STUDENT)).rows.some((r) => r.id === saved.id), false);
    const mine = await m.past.pastExamsOf(ctx.guarded, STUDENT);
    assert.equal(mine.find((e) => e.id === saved.id)?.file?.id, fileId);
    assert.equal((await ctx.store.examFile(saved.id))?.id, fileId);

    // Double Save with the same file: one row (replay).
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, fileId }), { ok: true, id: saved.id, replayed: true });
    const [count] = await ctx.run(m.Prisma.sql`SELECT count(*)::int AS n FROM topik_past_exams WHERE file_id = ${fileId}::uuid`);
    assert.deepEqual(count, { n: 1 });
  }));

test("edit: STALE_VERSION, studentId fixed, replace and remove the file (old rows gone), delete", opts, () =>
  rolledBack(async (ctx) => {
    const first = await staged(ctx);
    const saved = await ctx.actions().savePastExam({ ...exam, fileId: first });
    assert.ok(saved.ok);
    const id = saved.id;
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, id, expectedVersion: 2, fileId: first }), { ok: false, error: "STALE_VERSION" });
    assert.deepEqual(
      await ctx.actions().savePastExam({ ...exam, studentId: OTHER_STUDENT, id, expectedVersion: 1, fileId: null }),
      { ok: false, error: "NOT_FOUND" },
    );
    const second = await staged(ctx);
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, id, expectedVersion: 1, level: null, fileId: second }), { ok: true, id, replayed: false });
    assert.equal(await fileRow(ctx, first), null, "replaced file row deleted");
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, id, expectedVersion: 2, fileId: null }), { ok: true, id, replayed: false });
    assert.equal(await fileRow(ctx, second), null, "removed file row deleted");
    const [row] = await ctx.run(m.Prisma.sql`
      SELECT version, level, file_id AS "fileId", updated_by AS "updatedBy" FROM topik_past_exams WHERE id = ${id}::uuid`);
    assert.deepEqual(row, { version: 3, level: 3, fileId: null, updatedBy: ctx.staffId });
    const third = await staged(ctx);
    assert.equal((await ctx.actions().savePastExam({ ...exam, id, expectedVersion: 3, fileId: third })).ok, true);
    assert.deepEqual(await ctx.actions().deletePastExam({ id }), { ok: true });
    assert.equal(await fileRow(ctx, third), null);
    assert.deepEqual(await ctx.actions().deletePastExam({ id }), { ok: false, error: "NOT_FOUND" });
  }));

test("file rules: another student's file → UPLOAD_MISMATCH; the FK refuses it (23503) even without the check; a linked file row can't be deleted", opts, () =>
  rolledBack(async (ctx) => {
    const theirs = await staged(ctx, OTHER_STUDENT);
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, fileId: theirs }), { ok: false, error: "UPLOAD_MISMATCH" });
    const fk = await ctx
      .guarded(m.Prisma.sql`
        INSERT INTO topik_past_exams (student_id, exam_label, test_date, file_id, created_by)
        VALUES (${STUDENT}::int, 'UAT 09.5 fk', '2024-01-01', ${theirs}::uuid, ${ctx.staffId}::int)`)
      .then(() => null, (e: unknown) => e);
    assert.equal(sqlState(fk), "23503");
    const mine = await staged(ctx);
    const saved = await ctx.actions().savePastExam({ ...exam, fileId: mine });
    assert.ok(saved.ok);
    const del = await ctx.guarded(m.Prisma.sql`DELETE FROM topik_past_exam_files WHERE id = ${mine}::uuid`).then(() => null, (e: unknown) => e);
    assert.equal(sqlState(del), "23503");
    // A future test date and a missing student are refused before any write.
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, testDate: "2999-01-01" }), { ok: false, error: "INVALID" });
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, studentId: ctx.staffId }), { ok: false, error: "NOT_FOUND" });
  }));

test("sweep removes only unlinked rows older than 24 h; TOO_MANY_PENDING counts unlinked rows", opts, () =>
  rolledBack(async (ctx) => {
    const old = await staged(ctx);
    const oldLinked = await staged(ctx);
    const fresh = await staged(ctx);
    const saved = await ctx.actions().savePastExam({ ...exam, fileId: oldLinked });
    assert.ok(saved.ok);
    await ctx.run(m.Prisma.sql`
      UPDATE topik_past_exam_files SET created_at = now() - interval '25 hours', completed_at = NULL
      WHERE id = ANY(${[old, oldLinked]}::uuid[])`);
    const swept = await ctx.store.sweep();
    const ours = swept.filter((s) => [old, oldLinked, fresh].includes(s.id)).map((s) => s.id);
    assert.deepEqual(ours, [old]);
    assert.equal(await fileRow(ctx, old), null);
    assert.ok(await fileRow(ctx, oldLinked));
    assert.ok(await fileRow(ctx, fresh));
    // A save whose file the sweep removed → UPLOAD_MISMATCH.
    assert.deepEqual(await ctx.actions().savePastExam({ ...exam, fileId: old }), { ok: false, error: "UPLOAD_MISMATCH" });

    const pending = await ctx.store.pendingCount(STUDENT);
    for (let i = pending; i < 10; i++) await staged(ctx);
    const r = await ctx.actions().createPastExamUpload({ studentId: STUDENT, name: "x.pdf", mimeType: "application/pdf", sizeBytes: 1 });
    assert.deepEqual(r, { ok: false, error: "TOO_MANY_PENDING" });
  }));

test("CHECKs: a label with outer spaces, level 7, total 301 and a test date before 1997 are refused by the table", opts, () =>
  rolledBack(async (ctx) => {
    for (const [label, level, total, date] of [
      [" x", null, null, "2024-01-01"],
      ["x", 7, null, "2024-01-01"],
      ["x", null, 301, "2024-01-01"],
      ["x", null, null, "1996-12-31"],
    ] as const) {
      const e = await ctx
        .guarded(m.Prisma.sql`
          INSERT INTO topik_past_exams (student_id, exam_label, test_date, level, total_score, created_by)
          VALUES (${STUDENT}::int, ${label}, ${date}::date, ${level}::smallint, ${total}::smallint, ${ctx.staffId}::int)`)
        .then(() => null, (error: unknown) => error);
      assert.equal(sqlState(e), "23514", `${label} ${level} ${total} ${date}`);
    }
  }));

// --- concurrency: one temporary committed file row (lead OK 2026-12-11), deleted in finally ------------

/** Runs `body` in its own transaction that always rolls back; returns what body returned. */
async function ownRolledBack<T>(body: (run: RunSql) => Promise<T>): Promise<T> {
  let out: { value: T } | null = null;
  try {
    await m.db.$transaction(
      async (tx) => {
        out = { value: await body((query) => tx.$queryRaw<unknown[]>(query)) };
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 60_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  if (!out) throw new Error("no result");
  return (out as { value: T }).value;
}

test("concurrency: the sweep skips an old unlinked file row a save holds FOR UPDATE, and takes it once released", opts, async () => {
  const [admin] = await m.db.$queryRaw<{ id: number }[]>`
    SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`;
  const id = crypto.randomUUID();
  // No R2 object exists for it; the sweeps below run in rolled-back transactions, so only this row is touched.
  await m.db.$executeRaw`
    INSERT INTO topik_past_exam_files (id, student_id, storage_key, name, mime_type, size_bytes, uploaded_by, created_at)
    VALUES (${id}::uuid, ${STUDENT}::int, ${`students/${STUDENT}-uat/topik-past/${id}.pdf`}, 'uat-09.5-sweep.pdf',
      'application/pdf', 1000, ${admin.id}::int, now() - interval '25 hours')`;
  console.info(`temporary topik_past_exam_files row ${id}`);
  try {
    let held!: () => void;
    const heldP = new Promise<void>((r) => (held = r));
    let release!: () => void;
    const releaseP = new Promise<void>((r) => (release = r));
    const holder = ownRolledBack(async (run) => {
      // As a save: the file row FOR UPDATE.
      assert.equal((await m.past.sqlPastExamTx(run).lockFiles([id])).length, 1);
      held();
      await releaseP;
    });
    await heldP;
    const sweptIds = (run: RunSql) => m.past.sqlPastExamStore(run, (fn) => fn(run)).sweep().then((rows) => rows.map((r) => r.id));
    const whileHeld = await ownRolledBack(sweptIds);
    assert.equal(whileHeld.includes(id), false, "skipped while a save holds it (no wait)");
    release();
    await holder;
    const afterRelease = await ownRolledBack(sweptIds);
    assert.equal(afterRelease.includes(id), true, "taken once released (rolled back)");
  } finally {
    await m.db.$executeRaw`DELETE FROM topik_past_exam_files WHERE id = ${id}::uuid`;
    const left = await m.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM topik_past_exam_files WHERE id = ${id}::uuid`;
    console.info(`temporary row ${id} remaining: ${left[0].n}`);
  }
});
