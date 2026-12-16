// 35.5 confirm on real Postgres, inside one transaction that always rolls back: the stages snapshot,
// stage_key copied with the host enum, and the current stage by the new order (never back; a removed
// current staff stage counts at its host). UAT Student 4 (1868) only; the published tree is read for
// real and given a staff stage in memory (no publish). Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };
const STUDENT = 1868;
const STAFF_STAGE = "stage-uat-35-db";

type Mods = {
  db: typeof import("./db").db;
  confirm: typeof import("./plan-confirmation");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    confirm: await import("./plan-confirmation"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;
const BUILT_INS = ["consultation", "documents", "application", "visa", "arrival", "study"];

test("35.5 confirm on 1868 with a staff stage: snapshot, stage_key + host, never back, a removed current staff stage at its host; rolled back", opts, async () => {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const [j] = await run(sql`
          SELECT j.id, j.current_stage::text AS stage, sp.version
          FROM student_journeys j JOIN student_plans sp ON sp.journey_id = j.id
          WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
        const journey = z.object({ id: z.string(), stage: z.string(), version: z.number() }).parse(j);
        assert.equal(journey.stage, "application", "1868 sits in Application");
        // A re-sent plan (rolled back) and a current staff stage the new order won't have.
        const version = journey.version + 1;
        await run(sql`UPDATE student_plans SET version = ${version}::int, status = 'sent' WHERE journey_id = ${journey.id}`);
        await run(sql`UPDATE student_journeys SET current_stage_key = 'stage-gone' WHERE id = ${journey.id}`);

        // The live tree with a staff stage after Documents holding University application.
        const order = ["consultation", "documents", STAFF_STAGE, "application", "visa", "arrival", "study"];
        const real = m.confirm.sqlConfirmTx(run);
        let moved = "";
        const store = {
          transact: <T>(fn: (t: import("./plan-confirmation").ConfirmTx) => Promise<T>) =>
            fn({
              ...real,
              async published() {
                const p = await real.published();
                const tree = z.object({ tasks: z.array(z.object({ key: z.string(), stage: z.string() }).loose()) }).loose().parse(p.tree);
                const target = tree.tasks.find((t) => t.key === "university-application");
                assert.ok(target, "revision has university-application");
                target.stage = STAFF_STAGE;
                moved = target.key;
                const stages = order.map((key) =>
                  key === STAFF_STAGE ? { key, custom: { title: { en: "UAT 35 db", mm: "" }, icon: "book-open" } } : { key, custom: null },
                );
                return { revision: p.revision, tree: { ...tree, stages } };
              },
            }),
        };
        const result = await m.confirm.confirmPlan(
          { journeyId: journey.id, expectedPlanVersion: version, studentId: STUDENT, method: "student_acceptance", confirmerId: STUDENT },
          store,
        );
        assert.equal(result.ok && result.created, true, JSON.stringify(result.ok ? "" : result.code));

        const [c] = await run(sql`
          SELECT c.stages, j.current_stage::text AS stage, j.current_stage_key AS "stageKey"
          FROM student_journeys j JOIN student_checklists c ON c.id = j.active_checklist_id WHERE j.id = ${journey.id}`);
        const after = z.object({ stages: z.array(z.object({ key: z.string(), title: z.unknown(), icon: z.unknown() })), stage: z.string(), stageKey: z.string().nullable() }).parse(c);
        assert.deepEqual(after.stages.map((s) => s.key), order);
        assert.deepEqual(after.stages[2], { key: STAFF_STAGE, title: { en: "UAT 35 db", mm: "" }, icon: "book-open" });
        // stage-gone counts at its host, Application; University application now sits earlier, so never back.
        assert.deepEqual([after.stage, after.stageKey], ["application", null]);

        const tasks = z.array(z.object({ key: z.string(), stage: z.string(), stageKey: z.string().nullable() })).parse(
          await run(sql`
            SELECT t.task_key AS key, t.stage::text AS stage, t.stage_key AS "stageKey"
            FROM student_journeys j JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
              JOIN tasks t ON t.id = ct.task_id WHERE j.id = ${journey.id}`),
        );
        for (const t of tasks)
          assert.deepEqual(
            [t.stage, t.stageKey],
            t.key === moved ? ["documents", STAFF_STAGE] : [t.stage, null],
            t.key,
          );
        assert.ok(tasks.every((t) => BUILT_INS.includes(t.stage)));
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
});
