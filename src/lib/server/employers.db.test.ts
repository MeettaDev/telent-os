// 37.1 review: the Show on website rules on the real database (Neon), inside transactions that are
// always rolled back. Every employer here is a zz37_* row created inside its own transaction; live
// staff rows are only read (and share-locked by the writer's checker check, as in production).
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";
import type { EmployerValues } from "@/features/employers/schemas";
import type { RunSql, Transact } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

type Mods = {
  sql: typeof import("./sql");
  employers: typeof import("./employers");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    employers: await import("./employers"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const [row] = z.array(z.object({ id: z.number() })).parse(
    await m.sql.runDb(m.Prisma
      .sql`SELECT id FROM users WHERE role IN ('admin', 'super_admin')
        AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`),
  );
  assert.ok(row, "needs an active staff user");
  staffId = row.id;
});

class Rollback extends Error {}

/** Runs `fn` in one transaction that is always rolled back. */
async function rolledBack(fn: (run: RunSql) => Promise<void>) {
  await assert.rejects(
    m.sql.dbTransact(async (run) => {
      await fn(run);
      throw new Rollback();
    }),
    Rollback,
  );
}

/** The writer on `run`; each save sits in a savepoint so a refused one leaves the transaction usable. */
function writerOn(run: RunSql) {
  let n = 0;
  const transact: Transact = async (fn) => {
    const name = m.Prisma.raw(`zz37_sp${++n}`);
    await run(m.Prisma.sql`SAVEPOINT ${name}`);
    try {
      const out = await fn(run);
      await run(m.Prisma.sql`RELEASE SAVEPOINT ${name}`);
      return out;
    } catch (error) {
      await run(m.Prisma.sql`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
  const lines: string[] = [];
  return {
    writer: m.employers.createEmployerWriter(transact, (l) => lines.push(l)),
    lines,
  };
}

const tag = () =>
  `zz37_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

const values = (over: Partial<EmployerValues> = {}): EmployerValues => ({
  companyName: tag(),
  field: "Machinery",
  region: "Gyeonggi",
  jobs: [],
  departmentIds: [],
  routes: ["e7m"],
  partnerStatus: "agreement",
  checkedBy: staffId,
  checkedOn: "2026-12-01",
  showOnWebsite: true,
  websiteLine: "Hires our welders",
  ...over,
});

const stateRow = z.array(
  z.object({
    show: z.boolean(),
    line: z.string().nullable(),
    retired: z.boolean(),
    published: z.boolean(),
  }),
);
async function state(run: RunSql, id: string) {
  const [row] = stateRow.parse(
    await run(m.Prisma
      .sql`SELECT e.show_on_website AS show, e.website_line AS line,
      e.retired_at IS NOT NULL AS retired,
      EXISTS (SELECT 1 FROM published_employers p WHERE p.id = e.id) AS published
      FROM employers e WHERE e.id = ${id}::bigint`),
  );
  return row;
}

const saved = (out: unknown) => {
  assert.equal(typeof out, "object", String(out));
  return out as { id: string; version: number };
};

// The employers_writer trigger refuses a second write to one employer in one transaction (same
// now()), so each test writes a row at most once after creating it.

test(
  "db: retire unticks and keeps the line; a retired row cannot be ticked again",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { writer } = writerOn(run);
      const a = saved(
        await writer.create({ values: values(), userId: staffId }),
      );
      assert.deepEqual(await state(run, a.id), {
        show: true,
        line: "Hires our welders",
        retired: false,
        published: true,
      });
      const r = saved(
        await writer.setRetired({
          id: BigInt(a.id),
          version: a.version,
          retired: true,
          userId: staffId,
        }),
      );
      assert.equal(r.version, a.version + 1);
      assert.deepEqual(await state(run, a.id), {
        show: false,
        line: "Hires our welders",
        retired: true,
        published: false,
      });
      assert.equal(
        await writer.update({
          id: BigInt(a.id),
          version: r.version,
          values: values(),
          userId: staffId,
        }),
        "RETIRED",
      );
    });
  },
);

test(
  "db: restore leaves the employer unticked and off the website",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { writer } = writerOn(run);
      const a = saved(
        await writer.create({ values: values(), userId: staffId }),
      );
      // Retired by hand with a later clock, so the writer's restore is a fresh write for the trigger.
      await run(m.Prisma
        .sql`UPDATE employers SET retired_at = clock_timestamp(),
      retired_by = ${staffId}::int, show_on_website = false, version = version + 1,
      updated_by = ${staffId}::int, updated_at = clock_timestamp()
      WHERE id = ${a.id}::bigint`);
      saved(
        await writer.setRetired({
          id: BigInt(a.id),
          version: a.version + 1,
          retired: false,
          userId: staffId,
        }),
      );
      assert.deepEqual(await state(run, a.id), {
        show: false,
        line: "Hires our welders",
        retired: false,
        published: false,
      });
    });
  },
);

test(
  "db: a raw retire that leaves the tick on is refused by employers_website_active",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { writer } = writerOn(run);
      const a = saved(
        await writer.create({ values: values(), userId: staffId }),
      );
      await run(m.Prisma.sql`SAVEPOINT zz37_raw`);
      await assert.rejects(
        run(m.Prisma
          .sql`UPDATE employers SET retired_at = now(), retired_by = ${staffId}::int,
        version = version + 1, updated_by = ${staffId}::int, updated_at = now()
        WHERE id = ${a.id}::bigint`),
        (error: unknown) => /employers_website_active/.test(String(error)),
      );
      await run(m.Prisma.sql`ROLLBACK TO SAVEPOINT zz37_raw`);
      assert.equal((await state(run, a.id))?.retired, false);
    });
  },
);

test(
  "db: the website CHECKs map to field codes through the driver adapter (zod bypassed)",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { writer, lines } = writerOn(run);
      assert.equal(
        await writer.create({
          values: values({ websiteLine: null }),
          userId: staffId,
        }),
        "WEBSITE_LINE_REQUIRED",
      );
      assert.equal(
        await writer.create({
          values: values({ websiteLine: "a‮b" }),
          userId: staffId,
        }),
        "WEBSITE_LINE_CHARACTERS",
      );
      assert.equal(
        await writer.create({
          values: values({ websiteLine: "x".repeat(161) }),
          userId: staffId,
        }),
        "WEBSITE_LINE_CHARACTERS",
      );
      // ZWNJ/ZWJ pass; 160 code points (320 UTF-16 units) pass.
      saved(
        await writer.create({
          values: values({ websiteLine: "မ‌န‍" }),
          userId: staffId,
        }),
      );
      saved(
        await writer.create({
          values: values({ websiteLine: "\u{1F600}".repeat(160) }),
          userId: staffId,
        }),
      );
      // Code and constraint only, never the line.
      assert.deepEqual(lines, [
        "employers.refused code=23514 constraint=employers_website_ready",
        "employers.refused code=23514 constraint=employers_website_line_chars",
        "employers.refused code=23514 constraint=employers_website_line_chars",
      ]);
    });
  },
);

test("db: a stale version cannot change the tick", opts, async () => {
  await rolledBack(async (run) => {
    const { writer } = writerOn(run);
    const a = saved(
      await writer.create({
        values: values({ showOnWebsite: false }),
        userId: staffId,
      }),
    );
    const v = values({ companyName: tag() });
    saved(
      await writer.update({
        id: BigInt(a.id),
        version: a.version,
        values: v,
        userId: staffId,
      }),
    );
    assert.equal((await state(run, a.id))?.show, true);
    // A second editor still on the old version, unticking: refused, the tick stays.
    assert.equal(
      await writer.update({
        id: BigInt(a.id),
        version: a.version,
        values: { ...v, showOnWebsite: false },
        userId: staffId,
      }),
      "STALE_VERSION",
    );
    assert.equal((await state(run, a.id))?.show, true);
  });
});

/** True once some backend waits on a lock running a statement that matches `pattern`. */
async function waitsOnLock(pattern: string) {
  for (let i = 0; i < 50; i++) {
    const rows = await m.sql.runDb(m.Prisma.sql`SELECT 1 FROM pg_stat_activity
      WHERE wait_event_type = 'Lock' AND query ILIKE ${pattern}`);
    if (rows.length > 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

// Two real transactions, both rolled back. A row only one uncommitted transaction holds is invisible
// to the other, so the same-row contention a second editor can reach is the company-name key: the
// second save waits on the first's held row instead of writing past it, and goes through only once
// the first rolls back (had it committed, the second would get DUPLICATE_NAME).
test(
  "db: a concurrent save of the same employer waits on the held one",
  opts,
  async () => {
    const name = tag();
    let reached = () => {};
    let release = () => {};
    const atGate = new Promise<void>((resolve) => (reached = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));

    const first = m.sql.dbTransact(async (run) => {
      const { writer } = writerOn(run);
      saved(
        await writer.create({
          values: values({ companyName: name }),
          userId: staffId,
        }),
      );
      reached();
      await gate;
      throw new Rollback("first");
    });
    await atGate;

    let secondDone = false;
    const second = m.sql
      .dbTransact(async (run) => {
        const { writer } = writerOn(run);
        const out = await writer.create({
          values: values({ companyName: name }),
          userId: staffId,
        });
        throw new Rollback(JSON.stringify(out));
      })
      .catch((error: unknown) => error)
      .finally(() => (secondDone = true));

    try {
      assert.equal(
        await waitsOnLock("%INSERT INTO employers%"),
        true,
        "the second save should wait on the held row",
      );
      assert.equal(secondDone, false);
    } finally {
      release();
    }
    await assert.rejects(first, Rollback);
    const outcome = await second;
    assert.ok(outcome instanceof Rollback, String(outcome));
    const out = JSON.parse(outcome.message) as { id?: string };
    assert.equal(typeof out.id, "string", "saved once the first rolled back");

    // Nothing is left behind.
    const left = await m.sql.runDb(
      m.Prisma.sql`SELECT 1 FROM employers WHERE company_name LIKE 'zz37\_%'`,
    );
    assert.equal(left.length, 0);
  },
);
