// 10.2 read SQL on real Postgres with no table touched: each table the SQL reads is shadowed by a
// fixture CTE of the same name, inside a READ ONLY transaction that always rolls back (pattern of
// step-records.db.test.ts). Checks which checklist a record or attempt is read under when its task
// sits on several checklists (N2). Run: npm run review:db-test (skipped by npm test).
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
  steps: typeof import("./application-steps");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    steps: await import("./application-steps"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [B0, B1, A1, A2] = [uuid(1), uuid(2), uuid(3), uuid(4)];
// Task T (shared by B1, A1 and A2), task U (shared by B0 and B1), task V (only B0).
const [T, U, V] = [uuid(10), uuid(11), uuid(12)];

/** Fixed test values only, so the fixture is raw SQL. A2 is active; A1 -> A2 is the current run. */
const fixture = `
  WITH student_journeys (id, active_checklist_id) AS (VALUES ('j1', '${A2}'::uuid)),
  student_checklists (id, journey_id, university_program_id, assigned_at) AS (VALUES
    ('${B0}'::uuid, 'j1', 'prog-b', '2026-08-01'::timestamptz),
    ('${B1}'::uuid, 'j1', 'prog-b', '2026-09-01'::timestamptz),
    ('${A1}'::uuid, 'j1', 'prog-a', '2026-10-01'::timestamptz),
    ('${A2}'::uuid, 'j1', 'prog-a', '2026-11-01'::timestamptz)),
  student_checklist_tasks (checklist_id, task_id, journey_id) AS (VALUES
    ('${B1}'::uuid, '${T}'::uuid, 'j1'), ('${A2}'::uuid, '${T}'::uuid, 'j1'), ('${A1}'::uuid, '${T}'::uuid, 'j1'),
    ('${B0}'::uuid, '${U}'::uuid, 'j1'), ('${B1}'::uuid, '${U}'::uuid, 'j1'),
    ('${B0}'::uuid, '${V}'::uuid, 'j1')),
  tasks (id, journey_id, task_key) AS (VALUES
    ('${T}'::uuid, 'j1', 'university-application'), ('${U}'::uuid, 'j1', 'university-application'),
    ('${V}'::uuid, 'j1', 'university-application')),
  task_steps (id, task_id, step_key) AS (VALUES
    ('${uuid(20)}'::uuid, '${T}'::uuid, 'application-submit'), ('${uuid(21)}'::uuid, '${U}'::uuid, 'application-submit'),
    ('${uuid(22)}'::uuid, '${V}'::uuid, 'application-submit'), ('${uuid(23)}'::uuid, '${T}'::uuid, 'study-plan'),
    ('${uuid(24)}'::uuid, '${U}'::uuid, 'study-plan')),
  users (id, name) AS (VALUES (1, 'Staff')),
  step_records (id, task_step_id, task_id, journey_id, kind, outcome, details, staff_note, recorded_by, recorded_at) AS (VALUES
    ('${uuid(30)}'::uuid, '${uuid(20)}'::uuid, '${T}'::uuid, 'j1', 'application_sent', NULL::text, '{}'::jsonb, NULL::text, 1, '2026-11-02'::timestamptz),
    ('${uuid(31)}'::uuid, '${uuid(21)}'::uuid, '${U}'::uuid, 'j1', 'application_sent', NULL, '{}'::jsonb, NULL, 1, '2026-09-02'::timestamptz),
    ('${uuid(32)}'::uuid, '${uuid(22)}'::uuid, '${V}'::uuid, 'j1', 'application_sent', NULL, '{}'::jsonb, NULL, 1, '2026-08-02'::timestamptz)),
  submission (id, task_step_id, attempt, status, submitted_at) AS (VALUES
    ('${uuid(40)}'::uuid, '${uuid(23)}'::uuid, 1, 'submitted', '2026-11-03'::timestamptz),
    ('${uuid(41)}'::uuid, '${uuid(24)}'::uuid, 1, 'submitted', '2026-09-03'::timestamptz))`;

class Rollback extends Error {}

async function readOnly(query: import("./generated/prisma/client").Prisma.Sql): Promise<unknown[]> {
  let rows: unknown[] = [];
  await assert.rejects(
    m.db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      rows = await tx.$queryRaw<unknown[]>(m.Prisma.sql`${m.Prisma.raw(fixture)} SELECT * FROM (${query}) x`);
      throw new Rollback();
    }, { maxWait: 20_000 }),
    Rollback,
  );
  return rows;
}

const homes = (rows: unknown[]) =>
  Object.fromEntries(z.array(z.object({ id: z.string(), checklistId: z.string() })).parse(rows).map((r) => [r.id, r.checklistId]));

test("N2: a record's checklist is the active one, else the newest; never an arbitrary one", opts, async () => {
  assert.deepEqual(homes(await readOnly(m.steps.recordsSql("j1"))), { [uuid(30)]: A2, [uuid(31)]: B1, [uuid(32)]: B0 });
});

test("N2: an attempt's checklist follows the same rule", opts, async () => {
  assert.deepEqual(homes(await readOnly(m.steps.attemptsSql("j1"))), { [uuid(40)]: A2, [uuid(41)]: B1 });
});
