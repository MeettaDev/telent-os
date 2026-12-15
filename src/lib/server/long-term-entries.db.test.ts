// 28.2 staff entries on real Postgres, inside one transaction that always rolls back (step_records and
// bank_balance_reports are append-only: nothing may stay). UAT Student 4 (1868) only, TOPIK and Bank
// untouched. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };
const STUDENT = 1868;

type Mods = {
  db: typeof import("./db").db;
  entries: typeof import("./long-term-entries");
  goals: typeof import("./long-term-goals");
  side: typeof import("./review-side");
  confirm: typeof import("./plan-confirmation");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    entries: await import("./long-term-entries"),
    goals: await import("./long-term-goals"),
    side: await import("./review-side"),
    confirm: await import("./plan-confirmation"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;

test("staff entries on 1868 through the live triggers: held, retake, plan, reports, remove; reads skip removed; all rolled back", opts, async () => {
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
          SELECT j.id, j.active_checklist_id::text AS "checklistId", c.university_program_id AS "programId", c.route_id AS "routeId"
          FROM student_journeys j JOIN student_checklists c ON c.id = j.active_checklist_id
          WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
        const journey = z.object({ id: z.string(), checklistId: z.string(), programId: z.string().nullable(), routeId: z.string() }).parse(j);
        const store = { transact: <T>(fn: (t: import("./long-term-entries").LongTermEntriesTx) => Promise<T>) => fn(m.entries.sqlLongTermEntriesTx(run)) };
        const deps = { getStaff: async () => ({ userId: staff.id }), store, log: () => {} };
        const statusOf = async (key: string) => {
          const [row] = await run(sql`
            SELECT s.status::text AS status FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
            WHERE ct.checklist_id = ${journey.checklistId}::uuid AND s.step_key = ${key}`);
          return z.object({ status: z.string() }).parse(row).status;
        };
        const goals = async () => {
          const g = await m.goals.getLongTermGoals(STUDENT, { getStaff: deps.getStaff, reader: m.goals.sqlLongTermReader(run), logError: () => {} });
          assert.ok(g?.topik && g.bank);
          return { topik: g.topik, bank: g.bank };
        };
        assert.equal(await statusOf("topik:study"), "current", "1868 TOPIK untouched");
        // Plan may already be confirmed on 1868 (the 28.2 UAT confirms it); then the confirm part is skipped.
        const planOpen = (await statusOf("bank-balance:plan")) === "current";

        // TOPIK: already has a certificate (writer trigger accepts staff held + score), then a retake from Upload.
        const target = (await goals()).topik.target?.level ?? 1;
        const held = { studentId: STUDENT, level: Math.min(6, target), totalScore: 190, requestId: randomUUID() };
        assert.deepEqual(await m.entries.recordTopikHeld(held, deps), { ok: true });
        assert.deepEqual(await m.entries.recordTopikHeld(held, deps), { ok: true }, "replay");
        for (const key of ["topik:study", "topik:register", "topik:test", "topik:score"]) assert.equal(await statusOf(key), "completed", key);
        assert.equal(await statusOf("topik:upload"), "current");
        let g = await goals();
        assert.deepEqual(g.topik.steps.find((s) => s.key === "topik:study")?.doneBy, { role: "staff", name: staff.name });
        assert.ok(g.topik.currentScoreId);
        assert.deepEqual(await m.entries.retakeTopik({ studentId: STUDENT, stepKey: "topik:upload", requestId: randomUUID() }, deps), { ok: true });
        assert.deepEqual([await statusOf("topik:register"), await statusOf("topik:upload")], ["current", "locked"]);
        g = await goals();
        assert.equal(g.topik.steps.find((s) => s.key === "topik:test")?.doneBy, null, "a retake clears the cycle");
        assert.equal(g.topik.currentScoreId, null);

        // Bank: confirm Plan (step_confirmed by staff on plan only), reports, remove.
        const plan = await m.entries.confirmBankStep({ studentId: STUDENT, stepKey: "bank-balance:plan", requestId: randomUUID() }, deps);
        assert.deepEqual(plan, planOpen ? { ok: true } : { ok: false, error: "STALE" });
        assert.equal(await statusOf("bank-balance:plan"), "completed");
        // Done-by invariant: the completing record lands at or after the step's completed_at.
        const [order] = await run(sql`
          SELECT bool_and(r.recorded_at >= s.completed_at) AS ok FROM student_checklist_tasks ct
            JOIN task_steps s ON s.task_id = ct.task_id AND s.step_key IN ('bank-balance:plan', 'topik:study')
            JOIN step_records r ON r.task_step_id = s.id AND r.recorded_by = ${staff.id}::int
          WHERE ct.checklist_id = ${journey.checklistId}::uuid`);
        assert.deepEqual(order, { ok: true });
        const existing = (await goals()).bank.reports.map((r) => r.id);
        const add = (amountMmk: number, owner: "father" | "mine") =>
          m.entries.addBankReport({ studentId: STUDENT, amountMmk, owner, requestId: randomUUID() }, deps);
        assert.deepEqual(await add(1_000, "mine"), { ok: true });
        assert.deepEqual(await add(9_000_000_000_000, "father"), { ok: true });
        g = await goals();
        const [big, small] = g.bank.reports;
        assert.deepEqual([big.amountMmk, big.enteredBy, big.removable], [9_000_000_000_000, { role: "staff", name: staff.name }, true]);
        if (planOpen) assert.deepEqual(g.bank.steps.find((s) => s.key === "bank-balance:plan")?.doneBy, { role: "staff", name: staff.name });
        else assert.equal(g.bank.steps.find((s) => s.key === "bank-balance:plan")?.doneBy?.role, "staff");
        const saveDone = (await statusOf("bank-balance:save")) === "completed";
        if (g.bank.target) assert.ok(saveDone, "a report over the target completes Save");

        assert.deepEqual(await m.entries.removeBankReport({ studentId: STUDENT, reportId: big.id }, deps), { ok: true });
        assert.deepEqual(await m.entries.removeBankReport({ studentId: STUDENT, reportId: big.id }, deps), { ok: true }, "retry by the same staff");
        const [removed] = await run(sql`SELECT removed_by AS "by", removed_at IS NOT NULL AS removed FROM bank_balance_reports WHERE id = ${big.id}::uuid`);
        assert.deepEqual(removed, { by: staff.id, removed: true });
        g = await goals();
        assert.deepEqual(g.bank.reports.map((r) => r.id), [small.id, ...existing], "removed report left out");
        assert.equal(g.bank.reports[0].removable, existing.length > 0, "the last report left stays");
        assert.equal(await statusOf("bank-balance:save"), saveDone ? "completed" : "current", "removing never reopens Save");
        if (existing.length === 0)
          assert.deepEqual(await m.entries.removeBankReport({ studentId: STUDENT, reportId: small.id }, deps), { ok: false, error: "NOT_REMOVABLE" });

        const sideBox = z.object({ latest: z.object({ amountMmk: z.number() }).nullable() }).loose().parse(await m.side.readReviewSide(run, STUDENT, "bank-balance"));
        assert.equal(sideBox.latest?.amountMmk, 1_000, "side box skips the removed report");
        const facts = await m.confirm.sqlConfirmTx(run).carryFacts(journey.id, journey.checklistId, {
          universityProgramId: journey.programId,
          routeId: journey.routeId,
        } as never);
        assert.equal(facts.reportMmk, 1_000, "plan confirmation skips the removed report");

        // A report id that is not on 1868's journey → NOT_FOUND.
        assert.deepEqual(await m.entries.removeBankReport({ studentId: STUDENT, reportId: randomUUID() }, deps), { ok: false, error: "NOT_FOUND" });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
});
