// 26 review (N5): the offering save on the real database (Neon), inside a transaction that is always
// rolled back. Every row it touches is synthetic (a zz26_* program, route, university, departments
// and employer) and is created inside that transaction; no real row is read for writing or changed.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";
import type { OfferingInput } from "@/features/universities/catalog-schemas";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

type Mods = {
  db: typeof import("./db").db;
  offerings: typeof import("./offerings");
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    offerings: await import("./offerings"),
  };
  const [row] = z.array(z.object({ id: z.number() })).parse(
    await m.db
      .$queryRaw`SELECT id FROM users WHERE role IN ('admin', 'super_admin')
        AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`,
  );
  assert.ok(row, "needs an active staff user");
  staffId = row.id;
});

class Rollback extends Error {}
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
type Run = (
  query: import("./generated/prisma/client").Prisma.Sql,
) => Promise<unknown[]>;

async function rolledBack(fn: (run: Run) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx: Tx) => {
        await fn((query) => tx.$queryRaw<unknown[]>(query));
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 60_000 },
    ),
    Rollback,
  );
}

const sql = async () => (await import("./generated/prisma/client")).Prisma.sql;

/** A zz26_* program, route (in it) and university, made inside the transaction. */
async function seed(run: Run) {
  const S = await sql();
  const tag = `zz26_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  await run(S`INSERT INTO program_types (id, code, name_en, active, version)
    VALUES (${tag}, ${tag}, ${"ZZ program " + tag}, true, 1) RETURNING id`);
  await run(S`INSERT INTO routes (id, code, label_key, program_type, program_type_id, degrees,
      matching_rule, active, education_levels, boost_goals, boost_fields, name_en)
    VALUES (${tag}, ${tag}, ${"route." + tag}, ${tag}, ${tag}, '[]'::jsonb, '{}'::jsonb, false,
      '{}', '{}', '{}', ${"ZZ route " + tag}) RETURNING id`);
  const [uni] = z.array(z.object({ id: z.string() })).parse(
    await run(S`INSERT INTO universities (university_name, version)
        VALUES (${"ZZ university " + tag}, 1) RETURNING id::text`),
  );
  assert.ok(uni);
  return { tag, routeId: tag, universityId: BigInt(uni.id) };
}

const offering = (
  routeId: string,
  departments: string[],
  degree: OfferingInput["degree"] = "bachelor",
): OfferingInput => ({
  routeId,
  visaId: null,
  degree,
  departments,
  fields: [],
  topikRequirement: null,
  minTopik: null,
  bankProofKrw: null,
  tuitionKrw: null,
  applicationFeeKrw: null,
  deadline: null,
  rounds: null,
  selection: null,
  source: null,
  note: null,
  confirmed: false,
  checkedAt: null,
});

const save = (
  run: Run,
  input: Omit<Parameters<typeof m.offerings.saveOffering>[2], "userId">,
) =>
  m.offerings.saveOffering(run, (fn) => fn(run), { ...input, userId: staffId });

const savedRow = z.object({ id: z.string(), version: z.number() });

async function links(run: Run, offeringId: string) {
  const S = await sql();
  return z
    .array(
      z.object({ id: z.string(), departmentId: z.string(), name: z.string() }),
    )
    .parse(
      await run(S`SELECT pd.id, pd.department_id AS "departmentId", d.name::text AS name
        FROM university_program_departments pd JOIN departments d ON d.id = pd.department_id
        WHERE pd.university_program_id = ${offeringId} ORDER BY d.name`),
    );
}

async function versionOf(run: Run, offeringId: string) {
  const S = await sql();
  const [row] = z
    .array(z.object({ version: z.number() }))
    .parse(
      await run(
        S`SELECT version FROM university_programs WHERE id = ${offeringId}`,
      ),
    );
  return row?.version;
}

test(
  "two creates on one university, route and degree: the second is DUPLICATE_OFFERING, one row",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { routeId, universityId } = await seed(run);
      const first = await save(run, {
        id: null,
        universityId,
        expectedVersion: null,
        program: offering(routeId, []),
      });
      assert.equal(savedRow.parse(first).version, 1);
      const second = await save(run, {
        id: null,
        universityId,
        expectedVersion: null,
        program: offering(routeId, []),
      });
      assert.equal(second, "DUPLICATE_OFFERING");
      const S = await sql();
      const [count] = z.array(z.object({ n: z.number() })).parse(
        await run(S`SELECT count(*)::int AS n FROM university_programs
          WHERE university_id = ${universityId}::bigint`),
      );
      assert.equal(count?.n, 1);
    });
  },
);

test(
  "removing an in-use department refuses the save with its name; nothing is written",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { tag, routeId, universityId } = await seed(run);
      const used = `ZZ used ${tag}`;
      const kept = `ZZ kept ${tag}`;
      const created = savedRow.parse(
        await save(run, {
          id: null,
          universityId,
          expectedVersion: null,
          program: offering(routeId, [used, kept]),
        }),
      );
      const before = await links(run, created.id);
      const usedLink = before.find((link) => link.name === used);
      assert.ok(usedLink);
      // A synthetic employer uses the link (the in-use rule's employer side).
      const S = await sql();
      await run(S`WITH e AS (
        INSERT INTO employers (company_name, field, region, jobs, partner_status, checked_by, checked_on, created_by)
        VALUES (${"ZZ employer " + tag}, 'Test', 'Seoul', '{}', 'introduction', ${staffId}::int, current_date, ${staffId}::int)
        RETURNING id)
      INSERT INTO employer_departments (employer_id, university_program_department_id)
      SELECT e.id, ${usedLink.id} FROM e RETURNING employer_id`);
      const refused = await save(run, {
        id: created.id,
        universityId,
        expectedVersion: created.version,
        program: offering(routeId, [kept]),
      });
      assert.deepEqual(refused, { departmentsInUse: [used] });
      assert.equal(await versionOf(run, created.id), created.version);
      assert.deepEqual(await links(run, created.id), before);
    });
  },
);

test(
  "a case-only change in the list keeps the same department link; no department is created",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { tag, routeId, universityId } = await seed(run);
      const name = `ZZ Law ${tag}`;
      const created = savedRow.parse(
        await save(run, {
          id: null,
          universityId,
          expectedVersion: null,
          program: offering(routeId, [name]),
        }),
      );
      const before = await links(run, created.id);
      const saved = savedRow.parse(
        await save(run, {
          id: created.id,
          universityId,
          expectedVersion: created.version,
          program: offering(routeId, [name.toLowerCase()]),
        }),
      );
      assert.equal(saved.version, created.version + 1);
      assert.deepEqual(await links(run, created.id), before);
      const S = await sql();
      const [count] = z
        .array(z.object({ n: z.number() }))
        .parse(
          await run(
            S`SELECT count(*)::int AS n FROM departments WHERE lower(name) = lower(${name})`,
          ),
        );
      assert.equal(count?.n, 1);
    });
  },
);
