// 29.1 review: the campus photo store on the real database (Neon). Every transaction here is rolled
// back; the only row touched is Cheongam College (140), named as test data in the 29 docs, and it
// ends exactly as it started (photo columns and history count checked). No R2 object is written.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const UNIVERSITY = 140;

type Mods = {
  db: typeof import("./db").db;
  photos: typeof import("./university-photos");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let staffId: number;
let start: { state: unknown; histories: number };

class Rollback extends Error {}
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
type Run = (query: import("./generated/prisma/client").Prisma.Sql) => Promise<unknown[]>;

const key = () => `universities/${UNIVERSITY}/${randomUUID()}.jpg`;

async function snapshot() {
  const S = m.Prisma.sql;
  const [row] = z
    .array(z.object({ state: z.unknown(), histories: z.number() }))
    .parse(
      await m.db.$queryRaw(S`SELECT json_build_object('key', photo_key, 'at', photo_updated_at,
          'by', photo_updated_by, 'version', version, 'updatedAt', updated_at) AS state,
        (SELECT count(*)::int FROM university_histories WHERE university_id = ${UNIVERSITY}::bigint) AS histories
        FROM universities WHERE id = ${UNIVERSITY}::bigint`),
    );
  assert.ok(row, "university 140 exists");
  return row;
}

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    photos: await import("./university-photos"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const [row] = z.array(z.object({ id: z.number() })).parse(
    await m.db.$queryRaw`SELECT id FROM users WHERE role IN ('admin', 'super_admin')
        AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`,
  );
  assert.ok(row, "needs an active staff user");
  staffId = row.id;
  start = await snapshot();
});

after(async () => {
  if (!enabled) return;
  assert.deepEqual(await snapshot(), start, "140 is back as it was");
});

/** Runs fn in a transaction that is always rolled back; returns fn's result. */
async function rolledBack<T>(fn: (run: Run) => Promise<T>): Promise<T> {
  let out: { value: T } | undefined;
  await assert.rejects(
    m.db.$transaction(
      async (tx: Tx) => {
        out = { value: await fn((query) => tx.$queryRaw<unknown[]>(query)) };
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 60_000 },
    ),
    Rollback,
  );
  assert.ok(out);
  return out.value;
}

const storeOn = (run: Run) => m.photos.createPhotoStore(run, (fn) => fn(run));

test("set, stale, remove in one rolled-back transaction: the CHECKs accept the key and stamp; history before is always an object", opts, async () => {
  const S = m.Prisma.sql;
  await rolledBack(async (run) => {
    const store = storeOn(run);
    const current = await store.currentKey(UNIVERSITY);
    assert.notEqual(current, undefined);
    const first = key();
    const saved = await store.swap({
      universityId: UNIVERSITY,
      expectedKey: current ?? null,
      key: first,
      userId: staffId,
    });
    assert.ok(saved && typeof saved === "object");
    assert.equal(saved.key, first);
    // An old page (the key before this save): refused under the lock.
    assert.equal(
      await store.swap({
        universityId: UNIVERSITY,
        expectedKey: current ?? null,
        key: key(),
        userId: staffId,
      }),
      "stale",
    );
    assert.equal(
      await store.swap({ universityId: UNIVERSITY, expectedKey: first, key: null, userId: staffId }),
      null,
    );
    const rows = z
      .array(z.object({ before: z.unknown(), after: z.unknown(), version: z.number(), updatedAt: z.date().nullable() }))
      .parse(
        await run(S`SELECT h.before, h.after, u.version, u.updated_at AS "updatedAt"
          FROM university_histories h JOIN universities u ON u.id = h.university_id
          WHERE h.university_id = ${UNIVERSITY}::bigint ORDER BY h.id DESC LIMIT 2`),
      );
    assert.deepEqual(
      rows.map((r) => [r.before, r.after]),
      [
        [{ photo: first }, { photo: null }],
        [{ photo: current ?? null }, { photo: first }],
      ],
    );
    const state = z.object({ version: z.number() }).parse(start.state);
    assert.ok(rows.every((r) => r.version === state.version), "version untouched");
    assert.equal(await store.swap({ universityId: 2147483647, expectedKey: null, key: null, userId: staffId }), "not_found");
  });
});

test("a second action waits on the row lock while another holds it (held transaction, both rolled back)", opts, async () => {
  const current = (await storeOn((q) => m.db.$queryRaw<unknown[]>(q)).currentKey(UNIVERSITY)) ?? null;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));

  const a = rolledBack(async (run) => {
    const saved = await storeOn(run).swap({
      universityId: UNIVERSITY,
      expectedKey: current,
      key: key(),
      userId: staffId,
    });
    assert.ok(saved && typeof saved === "object");
    locked();
    await held;
  });
  await isLocked;

  let b: unknown = "pending";
  const bDone = rolledBack((run) =>
    storeOn(run).swap({ universityId: UNIVERSITY, expectedKey: current, key: key(), userId: staffId }),
  ).then((result) => (b = result));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(b, "pending", "B waits for A's lock");
  // B waits at its locking read, so its key compare runs only after A ends (a plain read would
  // pass A's uncommitted change and wait at the UPDATE instead: a lost update on commit).
  const waiting = z.array(z.object({ query: z.string() })).parse(
    await m.db.$queryRaw`SELECT query FROM pg_stat_activity
      WHERE wait_event_type = 'Lock' AND pid <> pg_backend_pid()
        AND query LIKE '%SELECT photo_key AS key FROM universities%FOR UPDATE%'`,
  );
  assert.ok(waiting.length >= 1, "B is waiting at SELECT ... FOR UPDATE");

  release();
  await a;
  await bDone;
  // A rolled back, so B saw the original key and saved (then rolled back itself).
  assert.ok(b && typeof b === "object" && "key" in b);
});
