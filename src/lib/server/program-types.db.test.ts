// 26 review (N5): the route's program on the real database (Neon), inside a transaction that is
// always rolled back. The program and route are synthetic (zz26_*), made inside that transaction.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

type Mods = {
  db: typeof import("./db").db;
  programTypes: typeof import("./program-types");
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    programTypes: await import("./program-types"),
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

test(
  "setRouteProgram to null writes NULL to both program columns",
  opts,
  async () => {
    await rolledBack(async (run) => {
      const { tag, routeId } = await seed(run);
      const result = await m.programTypes
        .createProgramTypeWriter(run)
        .setRouteProgram({
          routeId,
          expectedFrom: tag,
          to: null,
          userId: staffId,
        });
      assert.deepEqual(result, { program: null });
      const S = await sql();
      const [route] = z
        .array(
          z.object({
            programType: z.string().nullable(),
            programTypeId: z.string().nullable(),
            updatedBy: z.number().nullable(),
          }),
        )
        .parse(
          await run(S`SELECT program_type AS "programType", program_type_id AS "programTypeId",
            updated_by AS "updatedBy"
          FROM routes WHERE id = ${routeId}`),
        );
      assert.deepEqual(route, {
        programType: null,
        programTypeId: null,
        updatedBy: staffId,
      });
    });
  },
);
