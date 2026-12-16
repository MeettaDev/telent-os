// 35.4 staff-added item records on real Postgres: the item actions through sqlStepRecordTx and the
// step_records_writer trigger, inside a transaction that always rolls back (no rows remain). Seeds a
// throwaway Documents task with an appointment and a confirmation step on UAT student 1240's active
// checklist (the student the review db test uses). Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql } from "./sql";
import type { StepRecordStore } from "./step-records";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const STUDENT = 1240;

type Mods = {
  sql: typeof import("./sql");
  records: typeof import("./step-records");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    sql: await import("./sql"),
    records: await import("./step-records"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const [row] = rowsOf(
    await m.sql.runDb(m.Prisma.sql`SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`),
  );
  staffId = Number(row.id);
});

const rowsOf = (rows: unknown[]) => z.array(z.record(z.string(), z.unknown())).parse(rows);

class Rollback extends Error {}

type Fixture = { appt: string; confirm: string; task: string; passportStep: string };

async function rolledBack(fn: (run: RunSql, store: StepRecordStore, fx: Fixture) => Promise<void>) {
  await assert.rejects(
    m.sql.dbTransact(async (run) => {
      const store: StepRecordStore = { transact: (f) => f(m.records.sqlStepRecordTx(run)) };
      await fn(run, store, await fixture(run));
      throw new Rollback();
    }),
    Rollback,
  );
}

async function fixture(run: RunSql): Promise<Fixture> {
  const sql = m.Prisma.sql;
  const [j] = rowsOf(
    await run(sql`
      SELECT j.id, j.active_checklist_id::text AS checklist,
        (SELECT s.id::text FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
          WHERE ct.checklist_id = j.active_checklist_id AND s.step_key = 'passport-copy:upload') AS "passportStep"
      FROM student_journeys j WHERE j.student_id = ${STUDENT} AND j.status = 'active' AND j.active_checklist_id IS NOT NULL`),
  );
  assert.ok(j, "student 1240 needs an active checklist");
  const title = JSON.stringify({ title: { en: "UAT 35 db test", mm: "" } });
  const [task] = rowsOf(
    await run(sql`
      INSERT INTO tasks (journey_id, task_key, template_revision, stage, sort_order, actor, completion, required, content, config, status)
      VALUES (${String(j.id)}, 'uat35-dbtest', 1, 'documents', 99, 'student', 'children', false, ${title}::jsonb, '{}'::jsonb, 'current')
      RETURNING id::text`),
  );
  const step = async (key: string, kind: string, completion: string, order: number) => {
    const [row] = rowsOf(
      await run(sql`
        INSERT INTO task_steps (task_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
        VALUES (${String(task.id)}::uuid, ${key}, ${order}, ${kind}::workflow_kind, 'student', ${completion}::completion_mode,
          true, ${title}::jsonb, '{}'::jsonb, 'current')
        RETURNING id::text`),
    );
    return String(row.id);
  };
  const appt = await step("uat35-dbtest-appt", "appointment", "recorded_outcome", 0);
  const confirm = await step("uat35-dbtest-confirm", "confirmation", "manual", 1);
  await run(sql`
    INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
    VALUES (${String(j.checklist)}::uuid, ${String(j.id)}, 'uat35-dbtest', ${String(task.id)}::uuid)`);
  return { appt, confirm, task: String(task.id), passportStep: String(j.passportStep) };
}

const status = async (run: RunSql, id: string, table: "task_steps" | "tasks") =>
  String(rowsOf(await run(m.Prisma.sql`SELECT status::text AS s FROM ${m.Prisma.raw(table)} WHERE id = ${id}::uuid`))[0].s);

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(900000 + n++).padStart(12, "0")}`;

test("db 35.4: Set appointment, Mark done, Undo done through the trigger; stale across kinds", opts, async () => {
  await rolledBack(async (run, store, fx) => {
    const deps = { getStaff: async () => ({ userId: staffId }), store };
    const base = (stepId: string, expectedLatestId: string | null) => ({ studentId: STUDENT, stepId, requestId: uuid(), expectedLatestId });
    const set = await m.records.setItemAppointment({ ...base(fx.appt, null), date: "2026-12-20", time: "14:30", place: "Office" }, deps);
    assert.ok(set.ok, JSON.stringify(set));
    assert.equal(await status(run, fx.appt, "task_steps"), "current");
    // Stale: the appointment is the newest record now.
    assert.deepEqual(await m.records.markItemDone({ ...base(fx.appt, null), doneOn: "2026-12-01" }, deps), { ok: false, code: "STALE" });
    const done = await m.records.markItemDone({ ...base(fx.appt, set.record.id), doneOn: "2026-12-01" }, deps);
    assert.ok(done.ok, JSON.stringify(done));
    assert.equal(await status(run, fx.appt, "task_steps"), "completed");
    const undo = await m.records.undoItemDone(base(fx.appt, done.record.id), deps);
    assert.ok(undo.ok, JSON.stringify(undo));
    assert.equal(await status(run, fx.appt, "task_steps"), "current");
    // Mark done isn't for a confirmation step; a protected step takes no item record.
    assert.deepEqual(await m.records.markItemDone({ ...base(fx.confirm, null), doneOn: "2026-12-01" }, deps), { ok: false, code: "INVALID" });
    assert.deepEqual(await m.records.undoItemDone(base(fx.passportStep, null), deps), { ok: false, code: "INVALID" });
  });
});

test("db 35.4: the trigger refuses an item record on a protected step even when the server is bypassed", opts, async () => {
  await rolledBack(async (run, _store, fx) => {
    const sql = m.Prisma.sql;
    await assert.rejects(
      run(sql`
        INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
        SELECT s.id, s.task_id, t.journey_id, 'item_done', 'undone', '{}'::jsonb, ${staffId}::int, gen_random_uuid()
        FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE s.id = ${fx.passportStep}::uuid`),
      /staff-added steps only/,
    );
  });
});
