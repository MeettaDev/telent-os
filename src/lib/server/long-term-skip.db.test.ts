// 28.1 Skip for now on real Postgres, inside one transaction that always rolls back (task_skip_events
// is append-only: nothing may stay). UAT Student 4 (1868) only. Run: npm run review:db-test (skipped
// by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };
const STUDENT = 1868;

type Mods = {
  db: typeof import("./db").db;
  skip: typeof import("./long-term-skip");
  records: typeof import("./step-records");
  checklist: typeof import("./student-checklist");
  detail: typeof import("./student-detail");
  confirm: typeof import("./plan-confirmation");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    skip: await import("./long-term-skip"),
    records: await import("./step-records"),
    checklist: await import("./student-checklist"),
    detail: await import("./student-detail"),
    confirm: await import("./plan-confirmation"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;

test("skip, replay, reads (checklist, Activity, carry facts) and undo on 1868; all rolled back", opts, async () => {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const [admin] = await run(sql`
          SELECT id, name::text AS name FROM users
          WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`);
        const staff = z.object({ id: z.number(), name: z.string() }).parse(admin);
        const [j] = await run(sql`
          SELECT j.id, j.active_checklist_id::text AS "checklistId", j.current_stage::text AS stage,
            c.university_program_id AS "programId", c.route_id AS "routeId",
            (SELECT t.id::text FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
              WHERE ct.checklist_id = j.active_checklist_id AND t.task_key = 'topik' AND t.status <> 'completed') AS topik
          FROM student_journeys j JOIN student_checklists c ON c.id = j.active_checklist_id
          WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
        const journey = z
          .object({ id: z.string(), checklistId: z.string(), stage: z.string(), programId: z.string(), routeId: z.string(), topik: z.string().nullable() })
          .parse(j);
        assert.ok(journey.topik, "1868 needs an open TOPIK task on its active checklist");
        const store = { transact: <T>(fn: (t: import("./long-term-skip").LongTermSkipTx) => Promise<T>) => fn(m.skip.sqlLongTermSkipTx(run)) };
        const deps = { getStaff: async () => ({ userId: staff.id }), store };
        const lastId = async () => {
          const [row] = await run(sql`
            SELECT id::text FROM task_skip_events WHERE journey_id = ${journey.id} AND task_key = 'topik'
            ORDER BY acted_at DESC, id DESC LIMIT 1`);
          return row ? z.object({ id: z.string() }).parse(row).id : null;
        };
        const count = async () =>
          z.object({ n: z.number() }).parse((await run(sql`SELECT count(*)::int AS n FROM task_skip_events WHERE journey_id = ${journey.id}`))[0]).n;

        const before = await count();
        const input = { studentId: STUDENT, taskId: journey.topik, expectedEventId: await lastId(), requestId: randomUUID() };
        assert.deepEqual(await m.skip.skipLongTermTask(input, deps), { ok: true });
        assert.deepEqual(await m.skip.skipLongTermTask(input, deps), { ok: true }, "replay");
        assert.equal(await count(), before + 1);
        assert.deepEqual(
          await m.skip.skipLongTermTask({ ...input, requestId: randomUUID(), expectedEventId: await lastId() }, deps),
          { ok: false, error: "ALREADY_SKIPPED" },
        );
        assert.deepEqual(await m.skip.undoLongTermSkip({ ...input, studentId: 1111 }, deps), { ok: false, error: "NOT_FOUND" });

        // Every reader sees it.
        assert.ok((await m.records.readChecklist(run, journey.checklistId)).skipped?.includes("topik"));
        const tree = await m.checklist.sqlChecklistStore(tx).tree(journey.checklistId, journey.id);
        const ev = tree.skipEvents?.find((e) => e.task_key === "topik");
        assert.equal(ev?.action, "skip");
        assert.equal(ev?.by_name, staff.name);
        assert.ok(Math.abs(new Date(ev?.acted_at ?? 0).getTime() - Date.now()) < 120_000, "acted_at is the write time");
        const detail = z.object({ activity: z.array(z.object({ kind: z.string(), taskKey: z.string().nullable(), byName: z.string().nullable() }).loose()) }).loose()
          .parse(await m.detail.sqlDetailStore(tx).find(STUDENT));
        assert.ok(detail.activity.some((a) => a.kind === "task_skipped" && a.taskKey === "topik" && a.byName === staff.name));
        const facts = await m.confirm.sqlConfirmTx(run).carryFacts(journey.id, journey.checklistId, {
          universityProgramId: journey.programId,
          routeId: journey.routeId,
        });
        assert.ok(facts.skipped.includes("topik"));

        // Undo: the key is no longer skipped; the stage never moved back.
        assert.deepEqual(await m.skip.undoLongTermSkip({ ...input, requestId: randomUUID(), expectedEventId: await lastId() }, deps), { ok: true });
        assert.ok(!(await m.records.readChecklist(run, journey.checklistId)).skipped?.includes("topik"));
        const [after] = await run(sql`SELECT current_stage::text AS stage FROM student_journeys WHERE id = ${journey.id}`);
        const stages = ["consultation", "documents", "application", "visa", "arrival", "study"];
        assert.ok(stages.indexOf(z.object({ stage: z.string() }).parse(after).stage) >= stages.indexOf(journey.stage));
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
});
