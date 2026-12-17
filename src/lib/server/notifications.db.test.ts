// 19.1 real-database checks for the staff bell and the booking rows. Every case runs inside one
// transaction that always rolls back, on users, a student and bookings it seeds there.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  intake: typeof import("./student-intake-actions");
  notifications: typeof import("./notifications");
  bookings: typeof import("./consultation-actions");
  plan: typeof import("./student-plan");
  outcome: typeof import("./consultation-outcome");
  bookCall: typeof import("./inbox-book-call");
  decide: typeof import("./evidence-review-tx");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
let m: Mods;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    intake: await import("./student-intake-actions"),
    notifications: await import("./notifications"),
    bookings: await import("./consultation-actions"),
    plan: await import("./student-plan"),
    outcome: await import("./consultation-outcome"),
    bookCall: await import("./inbox-book-call"),
    decide: await import("./evidence-review-tx"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
const idRows = z.array(z.object({ id: z.union([z.number(), z.bigint(), z.string()]).transform(String) }));

type Seeded = { tx: Tx; run: RunSql; staff: [number, number, number]; studentId: number; journeyId: string };

/** Seeds three admins (A owns the student) and a student with an active journey; rolls back. */
async function rolledBack(fn: (ctx: Seeded) => Promise<void>) {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const admin = async () =>
          Number(
            idRows.parse(
              await run(sql`
                INSERT INTO users (name, email, role, "emailVerified")
                VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, 'admin', false) RETURNING id`),
            )[0].id,
          );
        const staff: [number, number, number] = [await admin(), await admin(), await admin()];
        const studentId = await m.intake.sqlStore(tx).create({
          name: "DB Test Student",
          email: `db-test-${randomUUID()}@meetta.test`,
          createdById: staff[0],
          ownerId: staff[0],
          phone: null,
          contactChannel: "viber",
          contactPerson: "student",
          cameInBy: "office",
          heardFrom: null,
          firstNote: null,
          nextActor: "meetta",
        });
        assert.ok(studentId);
        const [journey] = idRows.parse(await run(sql`SELECT id FROM student_journeys WHERE student_id = ${studentId}`));
        await fn({ tx, run, staff, studentId, journeyId: journey.id });
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 20_000 },
    ),
    Rollback,
  );
}

test("db: recipients follow the 1286 worked example; mark read stays inside the recipient set", opts, async () => {
  await rolledBack(async ({ run, staff: [a, b, c], studentId, journeyId }) => {
    const sql = m.Prisma.sql;
    const [row] = idRows.parse(
      await run(sql`
        INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key)
        VALUES (${studentId}, ${studentId}, 'staff', 'evidence_received', '{}'::jsonb,
          '{"kind":"review","id":"x"}'::jsonb, ${`evidence-${randomUUID()}`}) RETURNING id`),
    );
    const store = m.notifications.sqlNotificationStore(run);
    const sees = async (staffId: number, unreadOnly = false) =>
      z
        .array(z.object({ id: z.string(), read: z.boolean() }))
        .parse(await store.page(staffId, null, 1000, unreadOnly))
        .find((r) => r.id === row.id);

    // Owner A sees it; B and C don't.
    assert.ok(await sees(a));
    assert.equal(await sees(b), undefined);
    assert.equal(await sees(c), undefined);
    // B can't create read state on it.
    await store.markRead(b, [row.id]);
    await store.markAll(b, row.id);
    assert.deepEqual(await run(sql`SELECT 1 FROM notification_reads WHERE notification_id = ${row.id}::bigint`), []);

    // A deactivated → every active staff member.
    await run(sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${b} WHERE id = ${a}`);
    assert.ok(await sees(b));
    assert.ok(await sees(c));

    // B claims → only B.
    await run(sql`UPDATE student_journeys SET owner_id = ${b} WHERE id = ${journeyId}`);
    assert.ok(await sees(b));
    assert.equal(await sees(c), undefined);

    // Mark read: once, idempotent; Mark all below the row leaves it unread.
    await store.markAll(b, String(Number(row.id) - 1));
    assert.equal((await sees(b))?.read, false);
    assert.ok(await sees(b, true), "Unread tab lists it");
    await store.markRead(b, [row.id]);
    await store.markRead(b, [row.id]);
    assert.equal((await sees(b))?.read, true);
    // Unread tab: gone for B once read; All still lists it.
    assert.equal(await sees(b, true), undefined);
    assert.ok(await sees(b));

    // A deactivated student is left out.
    await run(sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${studentId} WHERE id = ${studentId}`);
    assert.equal(await sees(b), undefined);
  });
});

test("db: Complete writes one booking_completed row; on a deactivated student's past booking it still records, with no row", opts, async () => {
  await rolledBack(async ({ tx, run, staff: [a], studentId, journeyId }) => {
    const sql = m.Prisma.sql;
    const bookingAt = async () =>
      idRows.parse(
        await run(sql`
          INSERT INTO booking (journey_id, mode, starts_at, timezone, purpose)
          VALUES (${journeyId}, 'online', now() - interval '1 hour', 'Asia/Yangon', 'consultation') RETURNING id`),
      )[0].id;
    const rowsFor = async (bookingId: string) =>
      z
        .array(z.object({ payload: z.unknown(), target: z.unknown(), notified: z.boolean() }))
        .parse(await run(sql`SELECT payload, target, notified FROM notifications
          WHERE student_id = ${studentId} AND dedupe_key = ${`booking-${bookingId}-completed`}`));
    const store = m.bookings.sqlStore(tx);

    const first = await bookingAt();
    assert.ok(await store.update("complete", first, a, null, true));
    const [written] = await rowsFor(first);
    assert.equal(written.notified, true);
    assert.deepEqual(written.target, { kind: "booking", id: first });
    assert.deepEqual(Object.keys(z.record(z.string(), z.unknown()).parse(written.payload)).sort(), ["bookingId", "mode", "startsAt"]);

    const second = await bookingAt();
    await run(sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${studentId} WHERE id = ${studentId}`);
    assert.ok(await store.update("complete", second, a, null, true), "the booking still completes");
    assert.deepEqual(await rowsFor(second), []);
  });
});

test("db: plan send writes exactly one plan_sent row; decline writes one change_request_declined row; replays write none", opts, async () => {
  await rolledBack(async ({ tx, run, staff: [a], studentId, journeyId }) => {
    const sql = m.Prisma.sql;
    await run(sql`
      INSERT INTO booking (journey_id, mode, starts_at, timezone, purpose, status, completed_at, completed_by)
      VALUES (${journeyId}, 'online', now() - interval '1 day', 'Asia/Yangon', 'consultation', 'completed', now(), ${a})`);
    const store = m.plan.sqlPlanStore(tx);
    const options = z
      .object({ programs: z.array(z.object({ id: z.string(), routeId: z.string(), visaId: z.string().nullable() })) })
      .parse(await store.options());
    const program = options.programs.find((p) => p.visaId !== null);
    assert.ok(program, "a live program with a visa in the catalog");
    const send = () =>
      store.send({
        studentId, journeyId, expectedPlanVersion: null, routeId: program.routeId, universityProgramId: program.id,
        visaId: program.visaId!, schedule: "2027-03", topik: "TOPIK 3", why: "db test", backupProgramIds: [],
        switchIf: "", note: "", replace: false, staffId: a,
      });
    assert.equal((await send()).version, 1);
    assert.equal((await send()).version, null, "a replay at the same expected version writes nothing");
    const rows = (code: string) =>
      run(sql`SELECT payload, target, notified, dedupe_key AS key FROM notifications
        WHERE student_id = ${studentId} AND audience = 'student' AND event_code = ${code}`);
    assert.deepEqual(await rows("plan_sent"), [
      { payload: { planVersion: 1 }, target: { kind: "plan", id: journeyId }, notified: true, key: `plan-${journeyId.toLowerCase()}-v1` },
    ]);

    const [request] = idRows.parse(
      await run(sql`
        INSERT INTO route_change_requests (journey_id, source_plan_version, category, message, requested_by)
        VALUES (${journeyId}, 1, 'other', 'db test', ${studentId}) RETURNING id`),
    );
    const decline = () => store.decline({ studentId, requestId: request.id, messageToStudent: "db test", notifyStudent: true, staffId: a });
    assert.equal((await decline()).declined, true);
    assert.equal((await decline()).declined, false);
    assert.deepEqual(await rows("change_request_declined"), [
      { payload: { requestId: request.id }, target: { kind: "plan", id: journeyId }, notified: true, key: `cr-${request.id}-declined` },
    ]);
  });
});

test("db: Book a call and Move write their rows in their transactions (move keyed on the outcome row); the review notify statement runs", opts, async () => {
  await rolledBack(async ({ run, staff: [a], studentId, journeyId }) => {
    const sql = m.Prisma.sql;
    // The first free grid hour tomorrow (Yangon) whose next hour is free too (the move's slot); live bookings hold some.
    const [{ at }] = z.array(z.object({ at: z.date() })).parse(
      await run(sql`
        SELECT s.at FROM generate_series(9, 19) h,
          LATERAL (SELECT (((now() AT TIME ZONE 'Asia/Yangon')::date + 1) + make_interval(hours => h)) AT TIME ZONE 'Asia/Yangon' AS at) s
        WHERE NOT EXISTS (SELECT 1 FROM booking o WHERE o.starts_at IN (s.at, s.at + interval '1 hour')
            AND o.status IN ('scheduled', 'delayed') AND o.purpose IN ('consultation', 'interview_practice'))
          AND NOT EXISTS (SELECT 1 FROM consultation_blocks k WHERE k.removed_at IS NULL
            AND k.starts_at < s.at + interval '105 minutes' AND k.ends_at > s.at)
        ORDER BY h LIMIT 1`),
    );
    const booked = await m.bookCall.sqlBookCallStore(run).book(studentId, "online", at, a);
    assert.ok(booked && booked !== "CONFLICT");
    const tx = m.outcome.sqlOutcomeTx(run);
    const moved = new Date(at.getTime() + 3_600_000).toISOString();
    await tx.setBooking(booked.id, { startsAt: moved });
    const moveId = await tx.insertOutcome({
      bookingId: booked.id, journeyId, result: "moved", outcome: null, routeId: null, notes: null,
      previousStartsAt: booked.startsAt, newStartsAt: moved, recordedBy: a,
    });
    await tx.notify({ bookingId: booked.id, event: "booking_staff_moved", actorId: a, notified: true, move: { id: moveId, fromStartsAt: booked.startsAt } });
    const rows = z
      .array(z.object({ code: z.string(), key: z.string(), payload: z.record(z.string(), z.unknown()), notified: z.boolean() }))
      .parse(await run(sql`SELECT event_code AS code, dedupe_key AS key, payload, notified FROM notifications
        WHERE student_id = ${studentId} AND audience = 'student' ORDER BY id`));
    assert.deepEqual(rows.map((r) => [r.code, r.key, r.notified]), [
      ["booking_staff_booked", `booking-${booked.id}-booked`, true],
      ["booking_staff_moved", `move-${moveId}`, true],
    ]);
    assert.equal(rows[1].payload.fromStartsAt, booked.startsAt);
    assert.equal(rows[1].payload.startsAt, moved);
    // No submission with this id: the statement must parse and insert nothing.
    await m.decide.sqlDecideTx(run).notify({
      attemptId: randomUUID(), eventCode: "papers_closed", actorId: a, notified: true, dedupeKey: "attempt-x-close-1",
      payload: { title: { en: "T", mm: "" }, attempt: 1, approved: 1, fix: 0 },
    });
  });
});
