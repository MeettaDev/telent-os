// 26 review (N5): the Departments page writer on the real database (Neon), inside a transaction that
// is always rolled back. Every row it touches is synthetic (a zz26_* program, route, university,
// offerings and department) and is created inside that transaction; no real row is changed.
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
  departments: typeof import("./departments");
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    offerings: await import("./offerings"),
    departments: await import("./departments"),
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

const newOffering = async (
  run: Run,
  universityId: bigint,
  routeId: string,
  degree: OfferingInput["degree"],
  departments: string[] = [],
) =>
  savedRow.parse(
    await save(run, {
      id: null,
      universityId,
      expectedVersion: null,
      program: offering(routeId, departments, degree),
    }),
  );

test(
  "link: the offering's version goes up and its history after-snapshot lists the department",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { tag, routeId, universityId } = await seed(run);
      const writer = m.departments.createDepartmentWriter(run);
      const department = await writer.create({ name: `ZZ Dept ${tag}` });
      assert.notEqual(department, "DUPLICATE_NAME");
      if (department === "DUPLICATE_NAME") return;
      const created = await newOffering(run, universityId, routeId, "bachelor");
      const linked = await writer.link({
        departmentId: department.id,
        expectedName: department.name,
        offeringId: created.id,
        expectedVersion: created.version,
        userId: staffId,
      });
      assert.deepEqual(linked, { version: created.version + 1 });
      const S = await sql();
      const [history] = z
        .array(
          z.object({ departments: z.array(z.string()), changedBy: z.number() }),
        )
        .parse(
          await run(S`SELECT ARRAY(SELECT jsonb_array_elements_text(after->'departments')) AS departments,
            changed_by AS "changedBy"
          FROM university_histories WHERE university_program_id = ${created.id}
          ORDER BY id DESC LIMIT 1`),
        );
      assert.deepEqual(history, {
        departments: [department.name],
        changedBy: staffId,
      });
    });
  },
);

test(
  "rename: every offering linked to the department moves up one version",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { tag, routeId, universityId } = await seed(run);
      const name = `ZZ Dept ${tag}`;
      const bachelor = await newOffering(
        run,
        universityId,
        routeId,
        "bachelor",
        [name],
      );
      const master = await newOffering(run, universityId, routeId, "master", [
        name,
      ]);
      const other = await newOffering(run, universityId, routeId, "phd", []);
      const S = await sql();
      const [department] = z
        .array(z.object({ id: z.string() }))
        .parse(await run(S`SELECT id FROM departments WHERE name = ${name}`));
      assert.ok(department);
      const renamed = await m.departments.createDepartmentWriter(run).rename({
        id: department.id,
        expectedName: name,
        name: `${name} renamed`,
        userId: staffId,
      });
      assert.deepEqual(renamed, { id: department.id, name: `${name} renamed` });
      assert.equal(await versionOf(run, bachelor.id), bachelor.version + 1);
      assert.equal(await versionOf(run, master.id), master.version + 1);
      assert.equal(await versionOf(run, other.id), other.version);
    });
  },
);
