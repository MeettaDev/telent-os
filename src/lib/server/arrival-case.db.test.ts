// 12.1 flight details (arrival_itinerary) on the real database (Neon), inside one transaction that
// always rolls back (no rows remain). Only permanent test student 1111 is used: it has no checklist,
// so a minimal Visa + Arrival checklist is built inside the transaction (Issued, Arrival open). The
// staff action runs through the real SQL tx (journey lock, 09.0 core, step_records_writer trigger),
// each call in a savepoint like its own transaction. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const STUDENT = 1111;

type Mods = {
  db: typeof import("./db").db;
  records: typeof import("./step-records");
  arrival: typeof import("./arrival-case");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    records: await import("./step-records"),
    arrival: await import("./arrival-case"),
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
type RunSql = import("./sql").RunSql;
type Ctx = {
  run: RunSql;
  store: import("./step-records").StepRecordStore;
  journeyId: string;
  ids: { visaResult: string; bookFlight: string; issuedId: string };
};

async function rolledBack(body: (ctx: Ctx) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const sql = m.Prisma.sql;
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        let n = 0;
        const store: Ctx["store"] = {
          async transact(fn) {
            const sp = m.Prisma.raw(`arrival_sp_${++n}`);
            await tx.$executeRaw`SAVEPOINT ${sp}`;
            try {
              const out = await fn(m.records.sqlStepRecordTx(run));
              await tx.$executeRaw`RELEASE SAVEPOINT ${sp}`;
              return out;
            } catch (error) {
              await tx.$executeRaw`ROLLBACK TO SAVEPOINT ${sp}`;
              throw error;
            }
          },
        };

        // The test student's active journey and its completed consultation booking.
        const [found] = await run(sql`
          SELECT j.id AS "journeyId", b.id::text AS "bookingId" FROM student_journeys j
            JOIN users u ON u.id = j.student_id AND u.role = 'student'
            JOIN booking b ON b.journey_id = j.id AND b.purpose = 'consultation'
          WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'
          ORDER BY b.starts_at DESC LIMIT 1`);
        const { journeyId, bookingId } = z.object({ journeyId: z.string(), bookingId: z.string() }).parse(found);
        // Guard before any write: this journey is the test student's.
        const [owner] = await run(sql`SELECT student_id FROM student_journeys WHERE id = ${journeyId}`);
        assert.equal(z.object({ student_id: z.number() }).parse(owner).student_id, STUDENT, "journey belongs to the test student");

        const checklistId = randomUUID();
        const visaTask = randomUUID();
        const arrivalTask = randomUUID();
        const visaResult = randomUUID();
        const bookFlight = randomUUID();
        const [version] = await run(sql`
          SELECT COALESCE(max(plan_version), 0) + 1 AS v FROM student_checklists WHERE journey_id = ${journeyId}`);
        await run(sql`
          INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, template_revision,
            plan_snapshot, assigned_by, assignment_reason)
          VALUES (${checklistId}::uuid, ${journeyId}, ${bookingId}::uuid, ${z.object({ v: z.number() }).parse(version).v}::int,
            (SELECT id FROM routes ORDER BY id LIMIT 1), 1, '{}'::jsonb, ${staffId}::int, '12.1 db test (rolled back)')
          RETURNING id`);
        await run(sql`
          INSERT INTO tasks (id, journey_id, task_key, template_revision, stage, sort_order, actor, completion, required,
            content, config, prerequisites, status)
          VALUES
            (${visaTask}::uuid, ${journeyId}, 'visa-application', 1, 'visa', 1, 'student', 'children', true, '{}', '{}', '[]', 'completed'),
            (${arrivalTask}::uuid, ${journeyId}, 'arrival', 1, 'arrival', 2, 'student', 'children', true, '{}', '{}',
              '[{"key": "visa-result", "state": "completed", "outcome": "issued"}]', 'current')
          RETURNING id`);
        await run(sql`
          INSERT INTO task_steps (id, task_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
          VALUES
            (${visaResult}::uuid, ${visaTask}::uuid, 'visa-result', 1, 'external_milestone', 'meetta', 'recorded_outcome', true, '{}', '{}', 'completed'),
            (${bookFlight}::uuid, ${arrivalTask}::uuid, 'book-flight', 1, 'upload', 'student', 'submission', true, '{}', '{}', 'current')
          RETURNING id`);
        await run(sql`
          INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
          VALUES (${checklistId}::uuid, ${journeyId}, 'visa-application', ${visaTask}::uuid),
                 (${checklistId}::uuid, ${journeyId}, 'arrival', ${arrivalTask}::uuid)
          RETURNING checklist_id`);
        await run(sql`UPDATE student_journeys SET active_checklist_id = ${checklistId}::uuid WHERE id = ${journeyId} RETURNING id`);
        const [issued] = await run(sql`
          INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
          VALUES (${visaResult}::uuid, ${visaTask}::uuid, ${journeyId}, 'visa_result', 'issued',
            '{"issuedOn": "2027-02-20"}'::jsonb, ${staffId}::int, ${randomUUID()}::uuid)
          RETURNING id::text`);
        const issuedId = z.object({ id: z.string() }).parse(issued).id;

        await body({ run, store, journeyId, ids: { visaResult, bookFlight, issuedId } });
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

const getStaff = async () => ({ userId: staffId });
const save = (ctx: Ctx, over: Record<string, unknown>) =>
  m.records.recordStepOutcome(
    {
      stepId: ctx.ids.bookFlight, kind: "arrival_itinerary", outcome: null,
      details: { departOn: "2027-03-01", departTime: "23:35", landOn: "2027-03-02", landTime: "07:45" },
      requestId: randomUUID(), expectedLatestId: null, studentId: STUDENT, ...over,
    },
    { getStaff, store: ctx.store },
  );

test("staff arrival_itinerary passes the writer trigger with its staff note; the card's note comes only from staff rows", opts, () =>
  rolledBack(async (ctx) => {
    const staffSave = await save(ctx, { staffNote: "rolled back" });
    assert.ok(staffSave.ok, JSON.stringify(staffSave));
    const [stored] = await ctx.run(m.Prisma.sql`
      SELECT staff_note AS "staffNote", recorded_by AS "recordedBy" FROM step_records WHERE id = ${staffSave.record.id}::uuid`);
    assert.deepEqual(stored, { staffNote: "rolled back", recordedBy: staffId });

    // A save from the old view (expectedLatestId null) is refused.
    assert.deepEqual(await save(ctx, {}), { ok: false, code: "STALE" });

    // The student then saves (no note): the itinerary is the student's row, the note stays the staff one.
    const [student] = await ctx.run(m.Prisma.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, details, recorded_by, request_id)
      SELECT s.id, s.task_id, ${ctx.journeyId}, 'arrival_itinerary', '{"orientationOn": "2027-03-04"}'::jsonb,
        ${STUDENT}::int, ${randomUUID()}::uuid
      FROM task_steps s WHERE s.id = ${ctx.ids.bookFlight}::uuid
      RETURNING id::text`);
    const studentId = z.object({ id: z.string() }).parse(student).id;
    const loaded = await m.arrival.sqlArrivalCaseReader(ctx.run).load(STUDENT);
    assert.ok(loaded.facts);
    const card = m.arrival.buildArrivalCase(loaded.facts);
    assert.ok(card);
    assert.deepEqual(card.itinerary && { id: card.itinerary.id, details: card.itinerary.details, staffNote: card.itinerary.staffNote }, {
      id: studentId,
      details: { orientationOn: "2027-03-04" },
      staffNote: "rolled back",
    });
    assert.equal(card.steps.bookFlight?.status, "current");

    // A staff save on top of the student's row (latest id shown) clears the note.
    const cleared = await save(ctx, { details: {}, expectedLatestId: studentId });
    assert.ok(cleared.ok, JSON.stringify(cleared));
    const again = await m.arrival.sqlArrivalCaseReader(ctx.run).load(STUDENT);
    assert.ok(again.facts);
    const reloaded = m.arrival.buildArrivalCase(again.facts);
    assert.equal(reloaded?.itinerary?.staffNote, null);
    assert.deepEqual(reloaded?.itinerary?.details, {});
  }),
);

test("an itinerary row counts as Arrival activity: staff Change result → LOCKED_AFTER_ARRIVAL", opts, () =>
  rolledBack(async (ctx) => {
    const change = () =>
      m.records.recordStepOutcome(
        {
          stepId: ctx.ids.visaResult, kind: "visa_result", outcome: "refused", details: {},
          requestId: randomUUID(), expectedLatestId: ctx.ids.issuedId, studentId: STUDENT,
        },
        { getStaff, store: ctx.store },
      );
    const saved = await save(ctx, {});
    assert.ok(saved.ok, JSON.stringify(saved));
    assert.deepEqual(await change(), { ok: false, code: "LOCKED_AFTER_ARRIVAL" });
    const [count] = await ctx.run(m.Prisma.sql`
      SELECT count(*)::int AS n FROM step_records WHERE task_step_id = ${ctx.ids.visaResult}::uuid`);
    assert.deepEqual(count, { n: 1 });
  }),
);
