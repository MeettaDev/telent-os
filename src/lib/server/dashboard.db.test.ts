// 20.1 real-database checks of the dashboard SQL on Neon. Every case runs inside one transaction
// that always rolls back, on students it seeds there (no real student is touched).
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { Dashboard, DashboardRow } from "@/features/dashboard/types";
import type { RunSql } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  dashboard: typeof import("./dashboard");
  students: typeof import("./students");
  intake: typeof import("./student-intake-actions");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    dashboard: await import("./dashboard"),
    students: await import("./students"),
    intake: await import("./student-intake-actions"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

const rowsOf = (rows: unknown[]) => z.array(z.record(z.string(), z.unknown())).parse(rows);
class Rollback extends Error {}
type Ctx = { tx: Tx; run: RunSql; staffId: number; seed: () => Promise<{ studentId: number; journeyId: string }> };

/** Seeds a staff user, runs `fn`, then rolls back. `seed` adds an owned student with an active journey. */
async function rolledBack(fn: (ctx: Ctx) => Promise<void>) {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const [staff] = rowsOf(
          await run(sql`
            INSERT INTO users (name, email, role, "emailVerified")
            VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, 'admin', false) RETURNING id`),
        );
        const staffId = Number(staff.id);
        const seed = async () => {
          const studentId = await m.intake.sqlStore(tx).create({
            name: "DB Test Student",
            email: `db-test-${randomUUID()}@meetta.test`,
            createdById: staffId,
            ownerId: staffId,
            phone: null,
            contactChannel: "viber",
            contactPerson: "student",
            cameInBy: "office",
            heardFrom: null,
            firstNote: null,
            nextActor: "meetta",
          });
          assert.ok(studentId);
          const [journey] = rowsOf(await run(sql`SELECT id FROM student_journeys WHERE student_id = ${studentId}`));
          return { studentId, journeyId: String(journey.id) };
        };
        await fn({ tx, run, staffId, seed });
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 60_000 },
    ),
    Rollback,
  );
}

async function read(tx: Tx): Promise<Dashboard> {
  const response = await m.dashboard.dashboardResponse({
    getStaff: async () => ({ userId: 1 }),
    reader: m.dashboard.sqlDashboardReader(tx),
    students: m.students.sqlStudentReader(tx),
    threads: async () => [],
  });
  assert.equal(response.status, 200);
  return (await response.json()) as Dashboard;
}

const rowsFor = (d: Dashboard, studentId: number) => d.rows.filter((r) => r.student.id === studentId);
const kinds = (rows: DashboardRow[]) => rows.map((r) => r.kind).sort();

async function deactivate(run: RunSql, studentId: number) {
  await run(m.Prisma.sql`
    UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${studentId} WHERE id = ${studentId}`);
}

test("db: tiles equal their rows on the real data (reviews, plans = plan + change-request rows, no next action)", opts, async () => {
  await rolledBack(async ({ tx }) => {
    const d = await read(tx);
    const count = (kind: DashboardRow["kind"]) => d.rows.filter((r) => r.kind === kind).length;
    assert.equal(d.counts.reviews, count("review"));
    assert.equal(d.counts.plans, count("plan") + count("changeRequest"));
    assert.equal(d.counts.noNextAction, count("noNextAction"));
    assert.equal(
      d.counts.queue,
      d.rows.filter((r) => r.group === "overdue" || r.group === "today" || r.group === "noNextAction").length,
    );
    // One row per student per kind (bookings aside, keyed by booking).
    assert.equal(new Set(d.rows.map((r) => r.key)).size, d.rows.length);
  });
});

test("db: a consultation done after Yangon midnight promises the plan 2 Yangon days later; deactivating drops every row and count", opts, async () => {
  await rolledBack(async ({ tx, run, staffId, seed }) => {
    const sql = m.Prisma.sql;
    const { studentId, journeyId } = await seed();
    const before = await read(tx);
    // 17:45 UTC on Dec 7 is 00:15 on Dec 8 in Yangon.
    await run(sql`
      INSERT INTO booking (journey_id, mode, starts_at, status, purpose, completed_at, completed_by)
      VALUES (${journeyId}, 'office', '2026-12-07T17:45:00Z', 'completed', 'consultation', now(), ${staffId}::int)
      RETURNING id`);
    const after = await read(tx);
    const plan = rowsFor(after, studentId).find((r) => r.kind === "plan");
    assert.ok(plan);
    assert.equal(plan.dueDay, "2026-12-10");
    assert.equal(plan.at, "2026-12-07T17:45:00.000Z");
    assert.equal(plan.journey?.owner?.id, staffId);
    assert.equal(after.counts.plans, before.counts.plans + 1);
    assert.equal(after.counts.students, before.counts.students);

    await deactivate(run, studentId);
    const gone = await read(tx);
    assert.deepEqual(rowsFor(gone, studentId), []);
    assert.equal(gone.counts.plans, before.counts.plans);
    // Seeded with no next action, so `before` already counted it there.
    assert.equal(gone.counts.noNextAction, before.counts.noNextAction - 1);
    assert.equal(gone.counts.students, before.counts.students - 1);
  });
});

test("db: review n and oldest follow WAITING_REVIEW (two Legalized attempts count, an old Passport attempt behind a newer one doesn't)", opts, async () => {
  await rolledBack(async ({ tx, run, staffId, seed }) => {
    const sql = m.Prisma.sql;
    const { studentId, journeyId } = await seed();
    const [booking] = rowsOf(
      await run(sql`
        INSERT INTO booking (journey_id, mode, starts_at, status, purpose, completed_at, completed_by)
        VALUES (${journeyId}, 'office', '2026-11-01T04:00:00Z', 'completed', 'consultation', now(), ${staffId}::int)
        RETURNING id::text`),
    );
    const checklistId = randomUUID();
    const [legalTask, passTask, legalStep, passStep] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await run(sql`
      INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, template_revision,
        plan_snapshot, assigned_by, assignment_reason)
      VALUES (${checklistId}::uuid, ${journeyId}, ${String(booking.id)}::uuid, 1, (SELECT id FROM routes ORDER BY id LIMIT 1), 1,
        '{"university": "Seoul Uni"}'::jsonb, ${staffId}::int, '20.1 db test (rolled back)')
      RETURNING id`);
    await run(sql`
      INSERT INTO tasks (id, journey_id, task_key, template_revision, stage, sort_order, actor, completion, required,
        content, config, prerequisites, status)
      VALUES
        (${legalTask}::uuid, ${journeyId}, 'legalized-papers', 1, 'documents', 1, 'student', 'children', true,
          '{"title": {"en": "Legalized papers", "mm": ""}}', '{}', '[]', 'current'),
        (${passTask}::uuid, ${journeyId}, 'passport-copy', 1, 'documents', 2, 'student', 'children', true,
          '{"title": {"en": "Passport", "mm": ""}}', '{}', '[]', 'current')
      RETURNING id`);
    await run(sql`
      INSERT INTO task_steps (id, task_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
      VALUES
        (${legalStep}::uuid, ${legalTask}::uuid, 'legalized-papers:stage-notary', 1, 'upload', 'student', 'submission', true,
          '{"title": {"en": "Notary for {{school}}", "mm": ""}}', '{}', 'submitted'),
        (${passStep}::uuid, ${passTask}::uuid, 'passport-copy:upload', 1, 'upload', 'student', 'submission', true,
          '{"title": {"en": "Upload", "mm": ""}}', '{}', 'current')
      RETURNING id`);
    await run(sql`
      INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
      VALUES (${checklistId}::uuid, ${journeyId}, 'legalized-papers', ${legalTask}::uuid),
             (${checklistId}::uuid, ${journeyId}, 'passport-copy', ${passTask}::uuid)
      RETURNING checklist_id`);
    await run(sql`UPDATE student_journeys SET active_checklist_id = ${checklistId}::uuid WHERE id = ${journeyId} RETURNING id`);
    // Passport: an old open attempt (Dec 1) behind a newer decided one: not waiting.
    // Legalized: two submitted attempts (Dec 7 23:30 UTC = Dec 8 06:00 Yangon, and Dec 8 03:00 UTC): both count.
    await run(sql`
      INSERT INTO submission (task_id, task_step_id, attempt, status, request_id, submitted_by, submitted_at)
      VALUES
        (${passTask}::uuid, ${passStep}::uuid, 1, 'submitted', gen_random_uuid(), ${studentId}::int, '2026-12-01T03:00:00Z'),
        (${passTask}::uuid, ${passStep}::uuid, 2, 'changes_requested', gen_random_uuid(), ${studentId}::int, '2026-12-02T03:00:00Z'),
        (${legalTask}::uuid, ${legalStep}::uuid, 1, 'submitted', gen_random_uuid(), ${studentId}::int, '2026-12-07T23:30:00Z'),
        (${legalTask}::uuid, ${legalStep}::uuid, 2, 'submitted', gen_random_uuid(), ${studentId}::int, '2026-12-08T03:00:00Z')
      RETURNING id`);

    const d = await read(tx);
    const review = rowsFor(d, studentId).filter((r) => r.kind === "review");
    assert.equal(review.length, 1);
    assert.deepEqual(review[0].detail, {
      count: 2,
      documentId: "legalized-papers",
      stepTitle: { en: "Notary for Seoul Uni", mm: "" },
      taskTitle: { en: "Legalized papers", mm: "" },
    });
    assert.equal(review[0].at, "2026-12-07T23:30:00.000Z");
    assert.equal(review[0].dueDay, "2026-12-10");
    // The student is also on /students?review=waiting.
    const { total } = await m.students.sqlStudentReader(tx).list({
      offset: 0, limit: 0, q: "DB Test Student", turn: undefined, attention: false, changes: false, review: true, owner: staffId,
    });
    assert.equal(total, 1);
  });
});

test("db: open bookings today are Consultation rows (and the Consultations count); an older open one is Outcome to record; deactivated students keep only the count", opts, async () => {
  await rolledBack(async ({ tx, run, seed }) => {
    const sql = m.Prisma.sql;
    const a = await seed();
    const b = await seed();
    const [free] = rowsOf(
      await run(sql`
        SELECT ((now() AT TIME ZONE 'Asia/Yangon')::date + make_interval(hours => h))::timestamp AT TIME ZONE 'Asia/Yangon' AS at
        FROM generate_series(9, 20) AS h
        WHERE NOT EXISTS (SELECT 1 FROM booking o WHERE o.status IN ('scheduled', 'delayed')
          AND o.starts_at = ((now() AT TIME ZONE 'Asia/Yangon')::date + make_interval(hours => h))::timestamp AT TIME ZONE 'Asia/Yangon')
        LIMIT 1`),
    );
    assert.ok(free, "needs a free grid hour today");
    const slot = z.date().parse(free.at);
    const before = await read(tx);
    await run(sql`
      INSERT INTO booking (journey_id, mode, starts_at, purpose)
      VALUES (${a.journeyId}, 'online', ${slot}, 'interview_practice'),
             -- 10:00 Yangon on 2020-01-01, never recorded.
             (${b.journeyId}, 'office', '2020-01-01T03:30:00Z', 'consultation')
      RETURNING id`);
    const d = await read(tx);
    assert.equal(d.counts.consultations, before.counts.consultations + 1);
    const [call] = rowsFor(d, a.studentId).filter((r) => r.kind === "consultation");
    assert.equal(call.group, "today");
    assert.equal(call.dueDay, d.today);
    assert.deepEqual(call.detail, { mode: "online", purpose: "interview_practice" });
    const [outcome] = rowsFor(d, b.studentId).filter((r) => r.kind === "outcome");
    assert.equal(outcome.group, "overdue");
    assert.equal(outcome.dueDay, "2020-01-01");
    assert.deepEqual(kinds(rowsFor(d, b.studentId)), ["noNextAction", "outcome"]);

    // The row's journey is the student's active one, not the booking's (archived) journey.
    const newJourney = randomUUID();
    await run(sql`UPDATE student_journeys SET status = 'archived' WHERE id = ${b.journeyId} RETURNING id`);
    await run(sql`
      INSERT INTO student_journeys (id, student_id, owner_id, status) VALUES (${newJourney}, ${b.studentId}::int, NULL, 'active')
      RETURNING id`);
    const moved = await read(tx);
    const [movedOutcome] = rowsFor(moved, b.studentId).filter((r) => r.kind === "outcome");
    assert.equal(movedOutcome.journey?.id, newJourney);
    assert.equal(movedOutcome.journey?.owner, null);

    await deactivate(run, a.studentId);
    const gone = await read(tx);
    assert.deepEqual(rowsFor(gone, a.studentId), []);
    // 16: the Consultations count keeps a deactivated student's open booking, like its page.
    assert.equal(gone.counts.consultations, d.counts.consultations);
  });
});
