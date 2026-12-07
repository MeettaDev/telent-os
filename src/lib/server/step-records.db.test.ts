// The "same application" run (09 Decisions 18) on real Postgres with no table touched: every table the
// SQL reads is shadowed by a fixture CTE of the same name, and the real latestRecordSql and
// applicationStartSql run inside it, in a READ ONLY transaction that always rolls back. Same cases as
// meetta-v3 server/steps/records.db.test.ts. Run: npm run review:db-test (skipped by npm test).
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
  records: typeof import("./step-records");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    records: await import("./step-records"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

type Checklist = { name: string; id: string; program: string | null; at: string };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const list = (items: string[]) => items.join(",\n      ");
type Recorded = { application: string[]; topik: string[] };

/**
 * Each checklist has its own university-application and topik task copy (one step each). `records`
 * names the checklists whose copy holds a record; a record is dated one day after its checklist.
 * Fixed test values only (no input), so the fixture is raw SQL.
 */
function fixture(checklists: Checklist[], active: Checklist, records: Recorded) {
  const copies = checklists.flatMap((c, i) => [
    { c, task: uuid(100 + i), key: "university-application", step: uuid(200 + i), stepKey: "application-result", kind: "application_result", on: records.application },
    { c, task: uuid(300 + i), key: "topik", step: uuid(400 + i), stepKey: "topik:score", kind: "topik_score", on: records.topik },
  ]);
  const recorded = copies.filter((x) => x.on.includes(x.c.name));
  const program = (p: string | null) => (p === null ? "NULL::text" : `'${p}'`);
  return `
    WITH student_journeys (id, active_checklist_id) AS (VALUES ('j1', '${active.id}'::uuid)),
    student_checklists (id, journey_id, university_program_id, assigned_at) AS (VALUES
      ${list(checklists.map((c) => `('${c.id}'::uuid, 'j1', ${program(c.program)}, '${c.at}'::timestamptz)`))}),
    student_checklist_tasks (checklist_id, task_id, journey_id) AS (VALUES
      ${list(copies.map((x) => `('${x.c.id}'::uuid, '${x.task}'::uuid, 'j1')`))}),
    tasks (id, journey_id, task_key) AS (VALUES
      ${list(copies.map((x) => `('${x.task}'::uuid, 'j1', '${x.key}')`))}),
    task_steps (id, task_id, step_key) AS (VALUES
      ${list(copies.map((x) => `('${x.step}'::uuid, '${x.task}'::uuid, '${x.stepKey}')`))}),
    step_records (id, task_step_id, task_id, journey_id, kind, outcome, details, staff_note, recorded_by,
        recorded_at, request_id) AS (VALUES
      ${list(
        [
          // A typed empty row keeps the column types when nothing is recorded.
          `(NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::jsonb, NULL::text, NULL::int, NULL::timestamptz, NULL::uuid)`,
          ...recorded.map(
            (x, i) =>
              `('${uuid(500 + i)}'::uuid, '${x.step}'::uuid, '${x.task}'::uuid, 'j1', '${x.kind}', '${x.c.name}', '{}'::jsonb, NULL, 1, '${x.c.at}'::timestamptz + interval '1 day', '${uuid(600 + i)}'::uuid)`,
          ),
        ],
      )})`;
}

class Rollback extends Error {}

type Sql = import("./generated/prisma/client").Prisma.Sql;
async function readOnly(query: (fixture: Sql) => Sql, fx: string): Promise<unknown[]> {
  let rows: unknown[] = [];
  await assert.rejects(
    m.db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      rows = await tx.$queryRaw<unknown[]>(query(m.Prisma.raw(fx)));
      throw new Rollback();
    }),
    Rollback,
  );
  return rows;
}

/** step key -> the checklist name whose record latestRecord returns (undefined: none). */
async function latest(checklists: Checklist[], active: Checklist, records: Recorded) {
  const got: Record<string, string | undefined> = {};
  for (const [stepKey, kind] of [
    ["application-result", "application_result"],
    ["topik:score", "topik_score"],
  ]) {
    const rows = await readOnly(
      (fx) => m.Prisma.sql`${fx} SELECT outcome FROM (${m.records.latestRecordSql("j1", stepKey, kind)}) latest`,
      fixture(checklists, active, records),
    );
    got[stepKey] = z.array(z.object({ outcome: z.string() })).parse(rows)[0]?.outcome;
  }
  return got;
}

async function startedAt(checklists: Checklist[], active: Checklist) {
  const rows = await readOnly(
    (fx) => m.Prisma.sql`${fx} SELECT "startedAt" FROM (${m.records.applicationStartSql("j1")}) s`,
    fixture(checklists, active, { application: [], topik: [] }),
  );
  return z.array(z.object({ startedAt: z.date().nullable() })).parse(rows)[0]?.startedAt?.toISOString() ?? null;
}

const A1: Checklist = { name: "A1", id: uuid(1), program: "prog-a", at: "2027-01-01T00:00:00.000Z" };
const B: Checklist = { name: "B", id: uuid(2), program: "prog-b", at: "2027-02-01T00:00:00.000Z" };
const A2: Checklist = { name: "A2", id: uuid(3), program: "prog-a", at: "2027-03-01T00:00:00.000Z" };

test("A -> B -> A: neither A1 nor B application records are read on A2; TOPIK stays journey-wide", opts, async () => {
  const got = await latest([A1, B, A2], A2, { application: ["A1", "B"], topik: ["A1", "B"] });
  assert.equal(got["application-result"], undefined);
  assert.equal(got["topik:score"], "B");
  assert.equal(await startedAt([A1, B, A2], A2), A2.at);
});

test("A -> B -> A: A2 reads its own application record", opts, async () => {
  const got = await latest([A1, B, A2], A2, { application: ["A1", "A2"], topik: [] });
  assert.equal(got["application-result"], "A2");
});

test("A -> A (consecutive, same program): the earlier copy is read; the application started on A1", opts, async () => {
  const got = await latest([A1, A2], A2, { application: ["A1"], topik: [] });
  assert.equal(got["application-result"], "A1");
  assert.equal(await startedAt([A1, A2], A2), A1.at);
});

test("A -> B: the active B reads only B", opts, async () => {
  const got = await latest([A1, B], B, { application: ["A1"], topik: [] });
  assert.equal(got["application-result"], undefined);
  assert.equal(await startedAt([A1, B], B), B.at);
});

test("no program on either checklist counts as the same program", opts, async () => {
  const n1 = { ...A1, program: null };
  const n2 = { ...A2, program: null };
  const got = await latest([n1, n2], n2, { application: ["A1"], topik: [] });
  assert.equal(got["application-result"], "A1");
  assert.equal(await startedAt([n1, n2], n2), n1.at);
});
