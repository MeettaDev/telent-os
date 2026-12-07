// The TOPIK calendar SQL store on real Postgres, each test inside one transaction that always rolls
// back (nothing stays). Refused statements run in a SAVEPOINT so the test can go on. Uses the UAT
// student 13 journey for the registration rows (rolled back) and any active admin as the writer.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const JOURNEY = "1c5441ea-ee97-429b-abc4-7b0c0a545916";
const STUDENT = 13;

type Mods = {
  db: typeof import("./db").db;
  sessions: typeof import("./topik-sessions");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    sessions: await import("./topik-sessions"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;
type Store = import("./topik-sessions").TopikSessionStore;
type Ctx = { run: RunSql; store: Store; staffId: number };

/** Runs `body` in one transaction that is always rolled back. */
async function rolledBack(body: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        let n = 0;
        // A nested "transaction" is a savepoint: a refused statement rolls back only its part.
        const transact: import("./sql").Transact = async (fn) => {
          const name = m.Prisma.raw(`topik_sp_${++n}`);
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
        // Single statements that may be refused go through a savepoint too.
        const guardedRun: RunSql = (query) => transact((r) => r(query));
        const [admin] = await run(m.Prisma.sql`
          SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL
          ORDER BY id LIMIT 1`);
        const staffId = z.object({ id: z.number() }).parse(admin).id;
        await body({ run, store: m.sessions.sqlTopikSessionStore(guardedRun, transact), staffId });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 240_000 },
    ),
    Rollback,
  );
}

const fields = (testDate: string, label: string | null = "UAT 09.1 db test") => ({
  label,
  registrationClosesOn: null,
  testDate,
  scoreReleaseOn: testDate.replace(/-\d\d$/, "-28"),
});

async function create(ctx: Ctx, testDate: string): Promise<string> {
  const saved = await ctx.store.create(fields(testDate), ctx.staffId);
  assert.ok(typeof saved !== "string", "created");
  return saved.id;
}

/** A student record on student 13's journey copy of `stepKey` (rolled back with the test). */
async function record(ctx: Ctx, stepKey: string, kind: string, details: Record<string, unknown>) {
  const [step] = await ctx.run(m.Prisma.sql`
    SELECT s.id::text AS "stepId", s.task_id::text AS "taskId" FROM task_steps s
    JOIN tasks t ON t.id = s.task_id WHERE t.journey_id = ${JOURNEY} AND s.step_key = ${stepKey} LIMIT 1`);
  const { stepId, taskId } = z.object({ stepId: z.string(), taskId: z.string() }).parse(step);
  await ctx.run(m.Prisma.sql`
    INSERT INTO step_records (task_step_id, task_id, journey_id, kind, details, recorded_by, request_id)
    VALUES (${stepId}::uuid, ${taskId}::uuid, ${JOURNEY}, ${kind}, ${JSON.stringify(details)}::jsonb,
      ${STUDENT}::int, ${randomUUID()}::uuid)`);
}
const register = (ctx: Ctx, sessionId: string) =>
  record(ctx, "topik:register", "topik_registration", { sessionId, submissionId: randomUUID() });

async function row(ctx: Ctx, id: string) {
  const found = (await ctx.store.list(true)).find((r) => r.id === id);
  assert.ok(found, "listed");
  return found;
}

async function audit(ctx: Ctx, id: string) {
  const [r] = await ctx.run(m.Prisma.sql`
    SELECT created_by AS "createdBy", updated_by AS "updatedBy", retired_by AS "retiredBy", version
    FROM topik_sessions WHERE id = ${id}::uuid`);
  return z
    .object({ createdBy: z.number(), updatedBy: z.number().nullable(), retiredBy: z.number().nullable(), version: z.number() })
    .parse(r);
}

test("create, update, retire, restore record the staff user and bump the version", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-03-10");
    assert.deepEqual(await audit(ctx, id), { createdBy: ctx.staffId, updatedBy: null, retiredBy: null, version: 1 });
    const listed = await row(ctx, id);
    assert.deepEqual(
      { ...listed, id: "x" },
      {
        id: "x",
        label: "UAT 09.1 db test",
        registrationClosesOn: null,
        testDate: "2099-03-10",
        scoreReleaseOn: "2099-03-28",
        version: 1,
        status: "upcoming",
        pickedBy: 0,
        datesLocked: false,
      },
    );
    assert.equal(
      await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-03-11", null), userId: ctx.staffId }),
      "ok",
    );
    assert.deepEqual(await audit(ctx, id), { createdBy: ctx.staffId, updatedBy: ctx.staffId, retiredBy: null, version: 2 });
    assert.equal((await row(ctx, id)).label, null);
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
    assert.equal((await audit(ctx, id)).retiredBy, ctx.staffId);
    assert.equal((await row(ctx, id)).status, "retired");
    assert.equal((await ctx.store.list(false)).some((r) => r.id === id), false);
    assert.equal(await ctx.store.restore(id, ctx.staffId), "ok");
    assert.deepEqual(await audit(ctx, id), { createdBy: ctx.staffId, updatedBy: ctx.staffId, retiredBy: null, version: 4 });
  }));

test("STALE_VERSION when expectedVersion is old; nothing changes", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-04-10");
    assert.equal(await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-04-10", "a"), userId: ctx.staffId }), "ok");
    assert.equal(
      await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-04-10", "b"), userId: ctx.staffId }),
      "STALE_VERSION",
    );
    assert.equal((await row(ctx, id)).label, "a");
    assert.equal(
      await ctx.store.update({ id: randomUUID(), expectedVersion: 1, fields: fields("2099-04-10"), userId: ctx.staffId }),
      "NOT_FOUND",
    );
  }));

test("DATES_LOCKED once a topik_registration names the session, even with the right version", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-05-10");
    await register(ctx, id);
    const listed = await row(ctx, id);
    assert.equal(listed.datesLocked, true);
    assert.equal(listed.pickedBy, 1);
    assert.equal(
      await ctx.store.update({ id, expectedVersion: 1, fields: fields("2099-05-11"), userId: ctx.staffId }),
      "DATES_LOCKED",
    );
    assert.equal((await row(ctx, id)).testDate, "2099-05-10");
    // Retire is still allowed; the pick is kept.
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
  }));

test("picked by counts only the current registration: a later retake or a newer registration drops it", opts, () =>
  rolledBack(async (ctx) => {
    const first = await create(ctx, "2099-06-10");
    const second = await create(ctx, "2099-07-10");
    await register(ctx, first);
    assert.equal((await row(ctx, first)).pickedBy, 1);
    await record(ctx, "topik:test", "topik_retake", {});
    assert.deepEqual(
      { picked: (await row(ctx, first)).pickedBy, locked: (await row(ctx, first)).datesLocked },
      { picked: 0, locked: true },
    );
    await register(ctx, second);
    assert.equal((await row(ctx, first)).pickedBy, 0);
    assert.equal((await row(ctx, second)).pickedBy, 1);
  }));

test("DUPLICATE_TEST_DATE on add, on edit and on restore; retire twice is a no-op success", opts, () =>
  rolledBack(async (ctx) => {
    const id = await create(ctx, "2099-08-10");
    assert.equal(await ctx.store.create(fields("2099-08-10"), ctx.staffId), "DUPLICATE_TEST_DATE");
    const other = await create(ctx, "2099-08-11");
    assert.equal(
      await ctx.store.update({ id: other, expectedVersion: 1, fields: fields("2099-08-10"), userId: ctx.staffId }),
      "DUPLICATE_TEST_DATE",
    );
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
    assert.equal(await ctx.store.retire(id, ctx.staffId), "ok");
    assert.equal((await audit(ctx, id)).version, 2);
    const replacement = await create(ctx, "2099-08-10");
    assert.equal(await ctx.store.restore(id, ctx.staffId), "DUPLICATE_TEST_DATE");
    assert.equal((await row(ctx, id)).status, "retired");
    assert.equal((await row(ctx, replacement)).status, "upcoming");
    assert.equal(await ctx.store.retire(randomUUID(), ctx.staffId), "NOT_FOUND");
    assert.equal(await ctx.store.restore(randomUUID(), ctx.staffId), "NOT_FOUND");
  }));

test("list order: upcoming ascending, then past descending", opts, () =>
  rolledBack(async (ctx) => {
    // Past rows bypass the schema (the CHECKs allow them): inserted directly.
    for (const d of ["2001-01-10", "2002-01-10"])
      await ctx.run(m.Prisma.sql`
        INSERT INTO topik_sessions (label, test_date, score_release_on, created_by)
        VALUES ('UAT 09.1 past', ${d}::date, ${d}::date + 30, ${ctx.staffId}::int)`);
    await create(ctx, "2099-10-10");
    await create(ctx, "2099-09-10");
    const dates = (await ctx.store.list(false)).map((r) => r.testDate);
    const pick = dates.filter((d) => ["2001-01-10", "2002-01-10", "2099-09-10", "2099-10-10"].includes(d));
    assert.deepEqual(pick, ["2099-09-10", "2099-10-10", "2002-01-10", "2001-01-10"]);
    const statuses = (await ctx.store.list(false)).filter((r) => r.testDate.startsWith("200")).map((r) => r.status);
    assert.deepEqual(statuses, ["past", "past"]);
  }));
