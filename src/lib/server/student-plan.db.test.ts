// 09.0b withdraw on the real database (Neon), inside a transaction that is always rolled back (no
// rows remain). UAT student 13's plan is made a sent replacement over the active checklist inside
// the transaction. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const STUDENT = 13;

type Mods = {
  db: typeof import("./db").db;
  plan: typeof import("./student-plan");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    plan: await import("./student-plan"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  const [row] = z
    .array(z.object({ id: z.number() }))
    .parse(
      await m.db.$queryRaw`SELECT id FROM users WHERE role IN ('admin', 'super_admin')
        AND "deactivatedAt" IS NULL ORDER BY id LIMIT 1`,
    );
  assert.ok(row, "needs an active staff user");
  staffId = row.id;
});

class Rollback extends Error {}

type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];

/** Seeds the replacement (sent, active checklist's plan_version + 1) and returns its version. */
async function seedReplacement(tx: Tx) {
  const [row] = z
    .array(z.object({ journeyId: z.string(), version: z.number() }))
    .parse(
      await tx.$queryRaw`
        UPDATE student_plans sp SET status = 'sent', version = c.plan_version + 1,
            confirmed_at = NULL, confirmed_by = NULL, confirmation_method = NULL
          FROM student_journeys j JOIN student_checklists c ON c.id = j.active_checklist_id
          WHERE j.student_id = ${STUDENT}::int AND j.status = 'active' AND sp.journey_id = j.id
          RETURNING sp.journey_id AS "journeyId", sp.version`,
    );
  assert.ok(row, "student 13 needs an active journey with a checklist and a plan");
  return row;
}

const withdrawals = async (tx: Tx, journeyId: string) =>
  z
    .array(
      z.object({
        withdrawnBy: z.number(),
        withdrawnVersion: z.number(),
        restoredVersion: z.number(),
        planVersion: z.number(),
        recent: z.boolean(),
      }),
    )
    .parse(
      await tx.$queryRaw`
        SELECT withdrawn_by AS "withdrawnBy", withdrawn_version AS "withdrawnVersion",
          restored_version AS "restoredVersion", (withdrawn_plan->>'version')::int AS "planVersion",
          withdrawn_at > now() - interval '1 minute' AND withdrawn_at <= clock_timestamp() AS recent
        FROM plan_withdrawals WHERE journey_id = ${journeyId} ORDER BY withdrawn_at DESC, id DESC`,
    );

async function rolledBack(fn: (tx: Tx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        await fn(tx);
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 60_000 },
    ),
    Rollback,
  );
}

test("withdraw: a stale version writes neither the plan nor a plan_withdrawals row", opts, async () => {
  await rolledBack(async (tx) => {
    const { journeyId, version } = await seedReplacement(tx);
    const before = (await withdrawals(tx, journeyId)).length;
    const seen = await m.plan
      .sqlPlanStore(tx)
      .withdraw({ studentId: STUDENT, expectedPlanVersion: version + 5, staffId });
    assert.deepEqual(seen, { version: null, replacement: true, planVersion: version, withdrawn: false });
    assert.equal((await withdrawals(tx, journeyId)).length, before);
  });
});

test("withdraw: the restore logs the staff id, the time and the withdrawn version", opts, async () => {
  await rolledBack(async (tx) => {
    const { journeyId, version } = await seedReplacement(tx);
    const seen = await m.plan
      .sqlPlanStore(tx)
      .withdraw({ studentId: STUDENT, expectedPlanVersion: version, staffId });
    assert.equal(seen.version, version + 1);
    const [latest] = await withdrawals(tx, journeyId);
    assert.deepEqual(latest, {
      withdrawnBy: staffId,
      withdrawnVersion: version,
      restoredVersion: version + 1,
      planVersion: version,
      recent: true,
    });
  });
});

const counts = async (tx: Tx | typeof m.db) =>
  z.array(z.object({ withdrawals: z.number(), plans: z.string() })).parse(
    await tx.$queryRaw`
      SELECT (SELECT count(*)::int FROM plan_withdrawals) AS withdrawals,
        (SELECT md5(string_agg(sp.journey_id || sp.version || sp.status::text, ',' ORDER BY sp.journey_id))
         FROM student_plans sp) AS plans`,
  )[0];

test("withdraw retry: ok only when a plan_withdrawals row restored N+1; N+1 from a student confirm → STALE_VERSION", opts, async () => {
  const before = await counts(m.db);
  const actions = (tx: Tx) =>
    m.plan.createPlanActions({ getStaff: async () => ({ userId: staffId }), store: m.plan.sqlPlanStore(tx), log: () => {} });

  // Withdrawn, then retried with the same expected version.
  await rolledBack(async (tx) => {
    const { version } = await seedReplacement(tx);
    const first = await actions(tx).withdrawPlanReplacement({ studentId: STUDENT, expectedPlanVersion: version });
    assert.deepEqual(first, { ok: true, version: version + 1 });
    const seen = await m.plan.sqlPlanStore(tx).withdraw({ studentId: STUDENT, expectedPlanVersion: version, staffId });
    assert.deepEqual(seen, { version: null, replacement: false, planVersion: version + 1, withdrawn: true });
    const retry = await actions(tx).withdrawPlanReplacement({ studentId: STUDENT, expectedPlanVersion: version });
    assert.deepEqual(retry, { ok: true, version: version + 1 });
  });

  // The student confirmed the replacement instead: the plan is at N+1, but nothing was withdrawn.
  await rolledBack(async (tx) => {
    const { journeyId, version } = await seedReplacement(tx);
    await tx.$executeRaw`
      UPDATE student_plans SET status = 'confirmed', version = version + 1, confirmed_at = now(),
          confirmed_by = ${STUDENT}::int, confirmation_method = 'student_acceptance'
        WHERE journey_id = ${journeyId}`;
    const seen = await m.plan.sqlPlanStore(tx).withdraw({ studentId: STUDENT, expectedPlanVersion: version, staffId });
    assert.deepEqual(seen, { version: null, replacement: false, planVersion: version + 1, withdrawn: false });
    const retry = await actions(tx).withdrawPlanReplacement({ studentId: STUDENT, expectedPlanVersion: version });
    assert.deepEqual(retry, { ok: false, code: "STALE_VERSION" });
  });

  assert.deepEqual(await counts(m.db), before);
});
