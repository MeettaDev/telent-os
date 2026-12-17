// 36.5 Staff bookings and plan on real Postgres: the four actions through sqlBookingTx, the open-booking
// indexes, the notification CHECKs and the decline of a logged request. Every test runs inside one
// transaction that always rolls back (nothing may stay); each action runs in a savepoint so its own throw
// (a refused move, a lock timeout) rolls back only itself, as its real transaction would. UAT Student 2
// (1286) only, its fixtures seeded inside the transaction. The held-lock tests run two connections and roll
// both back. Table counts are compared before and after the file.
// Run: REVIEW_DB_TEST=1 (skipped by npm test).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1", concurrency: false };
const STUDENT = 1286;
const UAT_ADMIN = 200;

type Mods = {
  db: typeof import("./db").db;
  sql: typeof import("./sql");
  b: typeof import("./staff-bookings");
  plan: typeof import("./student-plan");
  slots: typeof import("./consultation-slots");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
type RunSql = import("./sql").RunSql;
class Rollback extends Error {}

/** Whole-table counts of every table these actions write, plus the test student's step statuses. */
async function snapshot(run: RunSql) {
  const sql = m.Prisma.sql;
  const [row] = await run(sql`
    SELECT (SELECT count(*)::int FROM booking) AS booking, (SELECT count(*)::int FROM notifications) AS notifications,
      (SELECT count(*)::int FROM route_change_requests) AS requests, (SELECT count(*)::int FROM step_records) AS records,
      (SELECT count(*)::int FROM task_steps) AS steps, (SELECT count(*)::int FROM student_journeys) AS journeys,
      (SELECT md5(string_agg(s.id::text || s.status::text, ',' ORDER BY s.id)) FROM task_steps s JOIN tasks t ON t.id = s.task_id
        JOIN student_journeys j ON j.id = t.journey_id WHERE j.student_id = ${STUDENT}::int) AS student_steps,
      (SELECT md5(string_agg(b.id::text || b.status::text || b.starts_at::text, ',' ORDER BY b.id)) FROM booking b
        JOIN student_journeys j ON j.id = b.journey_id WHERE j.student_id = ${STUDENT}::int) AS student_bookings`);
  return row;
}
let start: unknown;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    sql: await import("./sql"),
    b: await import("./staff-bookings"),
    plan: await import("./student-plan"),
    slots: await import("./consultation-slots"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  start = await snapshot(m.sql.runDb);
  console.info("before", JSON.stringify(start));
});

after(async () => {
  if (!enabled) return;
  const end = await snapshot(m.sql.runDb);
  console.info("after", JSON.stringify(end));
  assert.deepEqual(end, start, "nothing stays");
});

async function rolledBack(body: (ctx: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (t) => {
        await body(await setup((query) => t.$queryRaw<unknown[]>(query), t));
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

let sp = 0;
/** The action's transaction as a savepoint of the test's: a throw rolls back only the action's writes. */
const savepointStore = (run: RunSql): import("./staff-bookings").BookingStore => ({
  async transact(fn) {
    const name = m.Prisma.raw(`a${++sp}`);
    await run(m.Prisma.sql`SAVEPOINT ${name}`);
    try {
      const out = await fn(m.b.sqlBookingTx(run));
      await run(m.Prisma.sql`RELEASE SAVEPOINT ${name}`);
      return out;
    } catch (error) {
      await run(m.Prisma.sql`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  },
});

async function setup(run: RunSql, client: Pick<typeof import("./db").db, "$queryRaw">) {
  const sql = m.Prisma.sql;
  const [otherRow] = await run(sql`
    SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL AND id <> ${UAT_ADMIN}::int
    ORDER BY id LIMIT 1`);
  const other = z.object({ id: z.number() }).parse(otherRow).id;
  const [j] = await run(sql`
    SELECT j.id, j.active_checklist_id::text AS "checklistId" FROM student_journeys j
    WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
  const journey = z.object({ id: z.string(), checklistId: z.string() }).parse(j);
  const [st] = await run(sql`
    SELECT s.id::text, s.task_id::text AS "taskId", COALESCE(t.stage_key, t.stage::text) AS "stageKey"
    FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id JOIN task_steps s ON s.task_id = t.id
    WHERE ct.checklist_id = ${journey.checklistId}::uuid AND s.step_key = 'school-interview'`);
  const step = z.object({ id: z.string(), taskId: z.string(), stageKey: z.string() }).parse(st);
  const setStep = async (status: string) => {
    await run(sql`UPDATE task_steps SET status = ${status}::workflow_status,
      completed_at = ${status === "completed" ? sql`now()` : sql`NULL`} WHERE id = ${step.id}::uuid RETURNING id`);
    await run(sql`UPDATE tasks SET status = 'current', completed_at = NULL WHERE id = ${step.taskId}::uuid AND status = 'locked' RETURNING id`);
  };
  await setStep("current");

  // Free grid slots from tomorrow on (Yangon), not held and not blocked.
  const now = Date.now();
  const free: { date: string; time: string; at: string }[] = [];
  for (const date of m.slots.consultationDates(now).slice(1)) {
    for (const time of m.slots.consultationTimes) {
      const at = m.slots.toStartsAt(date, time);
      const [busy] = await run(sql`
        SELECT EXISTS (SELECT 1 FROM booking o WHERE o.starts_at = ${at}::timestamptz AND o.status IN ('scheduled', 'delayed')
            AND o.purpose IN ('consultation', 'interview_practice'))
          OR EXISTS (SELECT 1 FROM consultation_blocks k WHERE k.removed_at IS NULL
            AND k.starts_at < ${at}::timestamptz + interval '45 minutes' AND k.ends_at > ${at}::timestamptz) AS busy`);
      if (!z.object({ busy: z.boolean() }).parse(busy).busy) free.push({ date, time, at: at.toISOString() });
    }
  }
  assert.ok(free.length >= 4, "four free slots");

  /** Seeds an open booking on the student's journey (raw insert: any start, the indexes still apply). */
  // created_at before the transaction's now(): a booking the action inserts later in this transaction sorts after it.
  let ago = 100;
  const seed = async (purpose: "consultation" | "interview_practice", at: string, status = "scheduled", mode = "online", journeyId = journey.id) => {
    const [row] = await run(sql`
      INSERT INTO booking (journey_id, mode, starts_at, timezone, purpose, status, created_at)
      VALUES (${journeyId}, ${mode}, ${at}::timestamptz, 'Asia/Yangon', ${purpose}, ${status}::booking_status,
        now() - make_interval(mins => ${--ago}::int))
      RETURNING id::text, starts_at AS "startsAt"`);
    const r = z.object({ id: z.string(), startsAt: z.date() }).parse(row);
    return { id: r.id, startsAt: r.startsAt.toISOString() };
  };
  /** A closed journey of the same student, to hold a slot with an open booking (per-slot index). */
  const holdSlot = async (at: string) => {
    await run(sql`INSERT INTO student_journeys (id, student_id, status) VALUES ('t365-closed', ${STUDENT}::int, 'closed') ON CONFLICT DO NOTHING RETURNING id`);
    return seed("consultation", at, "scheduled", "online", "t365-closed");
  };
  const bookingOf = async (id: string) =>
    z.object({ status: z.string(), startsAt: z.date() }).parse(
      (await run(sql`SELECT status::text, starts_at AS "startsAt" FROM booking WHERE id = ${id}::uuid AND purpose IN ('consultation', 'interview_practice')`))[0],
    );
  /** Notification rows written in this transaction (created_at = clock time, after the transaction start), any student. */
  const notes = async () =>
    z
      .array(z.object({ studentId: z.number(), actorId: z.number(), audience: z.string(), code: z.string(), payload: z.record(z.string(), z.unknown()), target: z.record(z.string(), z.unknown()), key: z.string(), notified: z.boolean() }))
      .parse(await run(sql`
        SELECT student_id AS "studentId", actor_id AS "actorId", audience, event_code AS code, payload, target, dedupe_key AS key, notified
        FROM notifications WHERE created_at >= now() AND (student_id = ${STUDENT}::int OR actor_id IN (${UAT_ADMIN}::int, ${other}::int))
        ORDER BY id`));
  const pushes: import("./student-push").StudentPush[] = [];
  const events: unknown[] = [];
  const deps = (staffId = UAT_ADMIN) => ({
    getStaff: async () => ({ userId: staffId }),
    store: savepointStore(run),
    push: (p: import("./student-push").StudentPush) => void pushes.push(p),
    postEvent: async (_s: number, e: unknown) => {
      events.push(e);
      return "sent" as const;
    },
    log: () => {},
  });
  return { run, client, sql, other, journey, step, setStep, free, seed, holdSlot, bookingOf, notes, pushes, events, deps };
}

const taskTarget = (c: { step: { taskId: string; stageKey: string } }) => ({
  kind: "task", id: c.step.taskId, stageKey: c.step.stageKey, stepKey: "school-interview",
});

// --- Cancel ---

test("cancel: a scheduled consultation and a delayed practice inside 2 hours, one row each for this student only", opts, async () => {
  await rolledBack(async (c) => {
    const soon = new Date(Math.ceil((Date.now() + 3_600_000) / 60_000) * 60_000).toISOString();
    const con = await c.seed("consultation", c.free[0].at);
    const r = await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: con.id, expectedStartsAt: con.startsAt }, c.deps());
    assert.deepEqual(r, { ok: true, booking: { id: con.id, startsAt: con.startsAt, mode: "online", status: "cancelled", purpose: "consultation" } });
    assert.equal((await c.bookingOf(con.id)).status, "cancelled");
    const pr = await c.seed("interview_practice", soon, "delayed", "office");
    assert.equal((await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: pr.id, expectedStartsAt: pr.startsAt }, c.deps())).ok, true);
    const rows = await c.notes();
    assert.deepEqual(rows.map((n) => [n.studentId, n.actorId, n.audience, n.code, n.key, n.notified]), [
      [STUDENT, UAT_ADMIN, "student", "booking_staff_cancelled", `booking-${con.id}-staff_cancelled`, true],
      [STUDENT, UAT_ADMIN, "student", "booking_staff_cancelled", `booking-${pr.id}-staff_cancelled`, true],
    ]);
    assert.deepEqual(rows[0].payload, { bookingId: con.id, startsAt: con.startsAt, mode: "online" });
    assert.deepEqual(rows[0].target, { kind: "booking", id: con.id });
    assert.deepEqual(rows[1].payload, { bookingId: pr.id, startsAt: pr.startsAt, mode: "office" });
    assert.deepEqual(rows[1].target, taskTarget(c));
    assert.equal(c.pushes.length, 2);
    assert.deepEqual(c.events, [{ kind: "consultation_cancelled", bookingId: con.id, startsAt: con.startsAt, mode: "online", actorId: UAT_ADMIN }]);
    // A retry after success.
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: con.id, expectedStartsAt: con.startsAt }, c.deps()), { ok: false, code: "NOT_CANCELLABLE" });
    assert.equal((await c.notes()).length, 2);
  });
});

test("cancel refusals: completed NOT_CANCELLABLE, another student's booking NOT_FOUND, deactivated STUDENT_DEACTIVATED; no row", opts, async () => {
  await rolledBack(async (c) => {
    const [done] = await c.run(c.sql`
      SELECT b.id::text, b.starts_at AS "startsAt" FROM booking b JOIN student_journeys j ON j.id = b.journey_id
      WHERE j.student_id = ${STUDENT}::int AND b.status = 'completed' AND b.purpose IN ('consultation', 'interview_practice') LIMIT 1`);
    const d = z.object({ id: z.string(), startsAt: z.date() }).parse(done);
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: d.id, expectedStartsAt: d.startsAt.toISOString() }, c.deps()), { ok: false, code: "NOT_CANCELLABLE" });
    const [foreign] = await c.run(c.sql`
      SELECT b.id::text, b.starts_at AS "startsAt" FROM booking b JOIN student_journeys j ON j.id = b.journey_id
      WHERE j.student_id <> ${STUDENT}::int AND b.purpose IN ('consultation', 'interview_practice') ORDER BY b.starts_at DESC LIMIT 1`);
    const f = z.object({ id: z.string(), startsAt: z.date() }).parse(foreign);
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: f.id, expectedStartsAt: f.startsAt.toISOString() }, c.deps()), { ok: false, code: "NOT_FOUND" });
    const pr = await c.seed("interview_practice", c.free[0].at);
    await c.run(c.sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${STUDENT} WHERE id = ${STUDENT} RETURNING id`);
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: pr.id, expectedStartsAt: pr.startsAt }, c.deps()), { ok: false, code: "STUDENT_DEACTIVATED" });
    assert.equal((await c.bookingOf(pr.id)).status, "scheduled");
    assert.deepEqual(await c.notes(), []);
  });
});

test("cancel after the student's own cancel (meetta-v3 cancelQuery) is NOT_CANCELLABLE; after a reschedule BOOKING_CHANGED; no staff row", opts, async () => {
  await rolledBack(async (c) => {
    const con = await c.seed("consultation", c.free[0].at);
    // meetta-v3 server/consultation/repository.ts cancelQuery (its staff note branch: booking_student_cancelled).
    await c.run(c.sql`
      WITH ins AS (
        UPDATE booking b SET status = 'cancelled' FROM student_journeys j
        WHERE b.id = ${con.id}::uuid AND j.id = b.journey_id AND j.student_id = ${STUDENT}
          AND b.status IN ('scheduled', 'delayed') AND b.starts_at > now() + interval '2 hours' AND b.purpose IN ('consultation', 'interview_practice')
          AND EXISTS (SELECT 1 FROM users u WHERE u.id = j.student_id AND u."deactivatedAt" IS NULL FOR SHARE)
        RETURNING b.*)
      SELECT id FROM ins`);
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: con.id, expectedStartsAt: con.startsAt }, c.deps()), { ok: false, code: "NOT_CANCELLABLE" });
    const pr = await c.seed("consultation", c.free[1].at);
    // consultation-outcome reschedule: a new start, back to scheduled.
    await c.run(c.sql`UPDATE booking SET starts_at = ${c.free[2].at}::timestamptz WHERE id = ${pr.id}::uuid AND purpose = 'consultation' RETURNING id`);
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: pr.id, expectedStartsAt: pr.startsAt }, c.deps()), { ok: false, code: "BOOKING_CHANGED" });
    assert.equal((await c.bookingOf(pr.id)).status, "scheduled");
    assert.deepEqual((await c.notes()).filter((n) => n.audience === "student"), []);
  });
});

// --- Book practice ---

test("book practice: inserted with its row (task target); a retry replays; another staff member BOOKING_EXISTS; the student's own is never replayed", opts, async () => {
  await rolledBack(async (c) => {
    const s = c.free[0];
    const input = { studentId: STUDENT, mode: "office", date: s.date, time: s.time };
    const r = await m.b.bookPracticeForStudent(input, c.deps());
    assert.ok(r.ok);
    assert.deepEqual(r.booking, { id: r.booking.id, startsAt: s.at, mode: "office", status: "scheduled", purpose: "interview_practice" });
    const rows = await c.notes();
    assert.deepEqual(rows.map((n) => [n.code, n.key, n.actorId]), [["booking_staff_practice", `booking-${r.booking.id}-staff_practice`, UAT_ADMIN]]);
    assert.deepEqual(rows[0].payload, { bookingId: r.booking.id, startsAt: s.at, mode: "office" });
    assert.deepEqual(rows[0].target, taskTarget(c));
    assert.deepEqual(await m.b.bookPracticeForStudent(input, c.deps()), { ...r, replayed: true });
    assert.equal(c.pushes.length, 2);
    assert.equal(c.pushes[0].notificationId, c.pushes[1].notificationId);
    const other = await m.b.bookPracticeForStudent(input, c.deps(c.other));
    assert.equal(!other.ok && other.code, "BOOKING_EXISTS");
    assert.equal((await c.notes()).length, 1);
    // The student's own practice at the same slot and mode (no staff row): BOOKING_EXISTS with it.
    await c.run(c.sql`UPDATE booking SET status = 'cancelled' WHERE id = ${r.booking.id}::uuid AND purpose = 'interview_practice' RETURNING id`);
    const own = await c.seed("interview_practice", c.free[1].at, "scheduled", "office");
    assert.deepEqual(await m.b.bookPracticeForStudent({ ...input, date: c.free[1].date, time: c.free[1].time }, c.deps()), {
      ok: false, code: "BOOKING_EXISTS", openBooking: { id: own.id, startsAt: own.startsAt, mode: "office", status: "scheduled", purpose: "interview_practice" },
    });
    assert.equal((await c.notes()).length, 1);
  });
});

test("book practice refusals: STEP_NOT_OPEN, PRACTICE_DONE, SLOT_TAKEN (another open booking holds the slot); nothing written", opts, async () => {
  await rolledBack(async (c) => {
    const s = c.free[0];
    const input = { studentId: STUDENT, mode: "online", date: s.date, time: s.time };
    await c.setStep("locked");
    assert.deepEqual(await m.b.bookPracticeForStudent(input, c.deps()), { ok: false, code: "STEP_NOT_OPEN" });
    await c.setStep("current");
    await c.holdSlot(s.at);
    assert.deepEqual(await m.b.bookPracticeForStudent(input, c.deps()), { ok: false, code: "SLOT_TAKEN" });
    await c.run(c.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
      VALUES (${c.step.id}::uuid, ${c.step.taskId}::uuid, ${c.journey.id}, 'practice_done', NULL, '{}'::jsonb, ${UAT_ADMIN}::int, gen_random_uuid())
      RETURNING id`);
    assert.deepEqual(await m.b.bookPracticeForStudent({ ...input, date: c.free[1].date, time: c.free[1].time }, c.deps()), { ok: false, code: "PRACTICE_DONE" });
    const [n] = await c.run(c.sql`
      SELECT count(*)::int AS n FROM booking b WHERE b.journey_id = ${c.journey.id} AND b.status IN ('scheduled', 'delayed') AND b.purpose IN ('consultation', 'interview_practice')`);
    assert.equal(z.object({ n: z.number() }).parse(n).n, 0);
    assert.deepEqual(await c.notes(), []);
  });
});

// --- Move practice ---

test("move practice: old cancelled and new inserted, one row for the new booking with fromStartsAt; a retried move replays", opts, async () => {
  await rolledBack(async (c) => {
    // A decoy: an earlier cancelled practice from the same start (security #1: never a replay of this move).
    const decoy = await c.seed("interview_practice", c.free[0].at, "cancelled");
    const old = await c.seed("interview_practice", c.free[0].at);
    const input = { studentId: STUDENT, bookingId: old.id, expectedStartsAt: old.startsAt, mode: "office", date: c.free[1].date, time: c.free[1].time };
    const r = await m.b.movePracticeForStudent(input, c.deps());
    assert.ok(r.ok);
    assert.equal((await c.bookingOf(old.id)).status, "cancelled");
    assert.equal((await c.bookingOf(r.booking.id)).status, "scheduled");
    const rows = await c.notes();
    assert.deepEqual(rows.map((n) => [n.code, n.key]), [["booking_staff_practice", `booking-${r.booking.id}-staff_practice`]]);
    assert.deepEqual(rows[0].payload, { bookingId: r.booking.id, startsAt: c.free[1].at, mode: "office", fromStartsAt: old.startsAt });
    assert.deepEqual(rows[0].target, taskTarget(c));
    assert.deepEqual(await m.b.movePracticeForStudent(input, c.deps()), { ...r, replayed: true });
    assert.deepEqual(await m.b.movePracticeForStudent({ ...input, bookingId: decoy.id }, c.deps()), { ok: false, code: "NOT_FOUND" });
    assert.equal((await c.notes()).length, 1);
    const late = await m.b.movePracticeForStudent(input, c.deps(c.other));
    assert.deepEqual(late, { ok: false, code: "NOT_FOUND" });
  });
});

test("move practice: the new slot taken rolls the cancel back whole (SLOT_TAKEN), a consultation is NOT_PRACTICE; nothing written", opts, async () => {
  await rolledBack(async (c) => {
    const old = await c.seed("interview_practice", c.free[0].at);
    await c.holdSlot(c.free[1].at);
    const input = { studentId: STUDENT, bookingId: old.id, expectedStartsAt: old.startsAt, mode: "online", date: c.free[1].date, time: c.free[1].time };
    assert.deepEqual(await m.b.movePracticeForStudent(input, c.deps()), { ok: false, code: "SLOT_TAKEN" });
    assert.equal((await c.bookingOf(old.id)).status, "scheduled");
    await c.run(c.sql`UPDATE booking SET status = 'cancelled' WHERE id = ${old.id}::uuid AND purpose = 'interview_practice' RETURNING id`);
    const con = await c.seed("consultation", c.free[2].at);
    assert.deepEqual(
      await m.b.movePracticeForStudent({ ...input, bookingId: con.id, expectedStartsAt: con.startsAt, date: c.free[3].date, time: c.free[3].time }, c.deps()),
      { ok: false, code: "NOT_PRACTICE" },
    );
    assert.equal((await c.bookingOf(con.id)).status, "scheduled");
    assert.deepEqual(await c.notes(), []);
  });
});

// --- practice.done in the staff detail read: the action's whole-run rule (edge-cases #1) ---

/**
 * Re-plans onto a copy of the active checklist (same program unless `program` is given): a new checklist,
 * a copy of the university-application task with its school-interview step, made active. Returns the old step.
 */
let replans = 0;
async function replan(c: Awaited<ReturnType<typeof setup>>, program?: null) {
  const sql = c.sql;
  const bump = 1000 + ++replans;
  const [nc] = await c.run(sql`
    INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, visa_id,
      university_program_id, template_revision, plan_snapshot, assigned_by, assignment_reason, assigned_at)
    SELECT gen_random_uuid(), journey_id, booking_id, plan_version + ${bump}::int, route_id, visa_id,
      ${program === null ? sql`NULL` : sql`university_program_id`}, template_revision, plan_snapshot, assigned_by, 'plan_replacement', now()
    FROM student_checklists WHERE id = ${c.journey.checklistId}::uuid
    RETURNING id::text`);
  const checklistId = z.object({ id: z.string() }).parse(nc).id;
  const [nt] = await c.run(sql`
    INSERT INTO tasks SELECT (jsonb_populate_record(NULL::tasks, to_jsonb(t) || jsonb_build_object('id', gen_random_uuid()))).*
    FROM tasks t WHERE t.id = ${c.step.taskId}::uuid RETURNING id::text, task_key AS "taskKey"`);
  const task = z.object({ id: z.string(), taskKey: z.string() }).parse(nt);
  await c.run(sql`
    INSERT INTO task_steps SELECT (jsonb_populate_record(NULL::task_steps, to_jsonb(s)
      || jsonb_build_object('id', gen_random_uuid(), 'task_id', ${task.id}::text))).*
    FROM task_steps s WHERE s.id = ${c.step.id}::uuid RETURNING id`);
  await c.run(sql`
    INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
    VALUES (${checklistId}::uuid, ${c.journey.id}, ${task.taskKey}, ${task.id}::uuid) RETURNING task_id`);
  await c.run(sql`
    UPDATE student_journeys SET previous_checklist_id = active_checklist_id, active_checklist_id = ${checklistId}::uuid
    WHERE id = ${c.journey.id} RETURNING id`);
}

const detailPractice = async (c: Awaited<ReturnType<typeof setup>>) => {
  const detail = await import("./student-detail");
  return detail.rawDetail.parse(await detail.sqlDetailStore(c.client).find(STUDENT)).practice;
};

test("detail practice.done: practice_done on an earlier checklist of the same program counts (as PRACTICE_DONE); a new program does not", opts, async () => {
  await rolledBack(async (c) => {
    assert.deepEqual(await detailPractice(c), { stepStatus: "current", done: false });
    // practice_done on the current (soon earlier) copy, then a re-plan onto the same program.
    await c.run(c.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
      VALUES (${c.step.id}::uuid, ${c.step.taskId}::uuid, ${c.journey.id}, 'practice_done', NULL, '{}'::jsonb, ${UAT_ADMIN}::int, gen_random_uuid())
      RETURNING id`);
    await replan(c);
    assert.deepEqual(await detailPractice(c), { stepStatus: "current", done: true });
    const s = c.free[0];
    assert.deepEqual(await m.b.bookPracticeForStudent({ studentId: STUDENT, mode: "online", date: s.date, time: s.time }, c.deps()), { ok: false, code: "PRACTICE_DONE" });
    // Another program breaks the run: the earlier record no longer counts, for the read and the action alike.
    await replan(c, null);
    assert.deepEqual(await detailPractice(c), { stepStatus: "current", done: false });
    assert.equal((await m.b.bookPracticeForStudent({ studentId: STUDENT, mode: "online", date: s.date, time: s.time }, c.deps())).ok, true);
  });
});

// --- Log a plan change request ---

test("log change: the student's request with logged_by staff, no staff or student notification; replay; refusals; the decline writes no student row", opts, async () => {
  await rolledBack(async (c) => {
    const [p] = await c.run(c.sql`SELECT version, status::text FROM student_plans WHERE journey_id = ${c.journey.id}`);
    const plan = z.object({ version: z.number(), status: z.string() }).parse(p);
    assert.ok(plan.status === "sent" || plan.status === "confirmed");
    const input = { studentId: STUDENT, category: "school", message: " t365 db test ", expectedPlanVersion: plan.version };
    assert.deepEqual(await m.b.logPlanChangeForStudent({ ...input, expectedPlanVersion: plan.version + 1 }, c.deps()), { ok: false, code: "STALE_PLAN" });
    assert.deepEqual(await m.b.logPlanChangeForStudent({ ...input, backupOptionKey: "no-such-backup" }, c.deps()), { ok: false, code: "UNKNOWN_BACKUP" });
    const r = await m.b.logPlanChangeForStudent(input, c.deps());
    assert.ok(r.ok && !r.replayed);
    const [row] = await c.run(c.sql`
      SELECT requested_by AS "requestedBy", logged_by AS "loggedBy", status::text, message, source_plan_version AS v
      FROM route_change_requests WHERE id = ${r.requestId}::uuid`);
    assert.deepEqual(row, { requestedBy: STUDENT, loggedBy: UAT_ADMIN, status: "pending", message: "t365 db test", v: plan.version });
    assert.deepEqual(await m.b.logPlanChangeForStudent(input, c.deps()), { ok: true, requestId: r.requestId, replayed: true });
    assert.deepEqual(await m.b.logPlanChangeForStudent(input, c.deps(c.other)), { ok: false, code: "CHANGE_PENDING" });
    assert.deepEqual(await c.notes(), []);
    // The staff panel reads it as logged.
    const store = m.plan.sqlPlanStore(c.client);
    const page = await store.find(STUDENT);
    assert.equal(z.object({ changeRequest: z.object({ loggedBy: z.boolean() }) }).parse(page).changeRequest.loggedBy, true);
    // Decline: resolved, no change_request_declined row for the student.
    const seen = await store.decline({ studentId: STUDENT, requestId: r.requestId, messageToStudent: "db test", notifyStudent: true, staffId: UAT_ADMIN });
    assert.equal(seen.declined, true);
    assert.equal(seen.notificationId, null);
    assert.equal(seen.loggedBy, true);
    assert.deepEqual(await c.notes(), []);
  });
});

test("log change: a plan not sent is PLAN_NOT_SENT; the student's own pending request is CHANGE_PENDING (never a replay)", opts, async () => {
  await rolledBack(async (c) => {
    const [p] = await c.run(c.sql`SELECT version FROM student_plans WHERE journey_id = ${c.journey.id}`);
    const version = z.object({ version: z.number() }).parse(p).version;
    const input = { studentId: STUDENT, category: "other", message: "t365", expectedPlanVersion: version };
    await c.run(c.sql`
      INSERT INTO route_change_requests (journey_id, source_plan_version, category, message, requested_by)
      VALUES (${c.journey.id}, ${version}, 'other', 't365', ${STUDENT}) RETURNING id`);
    assert.deepEqual(await m.b.logPlanChangeForStudent(input, c.deps()), { ok: false, code: "CHANGE_PENDING" });
    assert.deepEqual(await c.notes(), []);
  });
  await rolledBack(async (c) => {
    const [p] = await c.run(c.sql`SELECT version FROM student_plans WHERE journey_id = ${c.journey.id}`);
    const input = { studentId: STUDENT, category: "other", message: "t365", expectedPlanVersion: z.object({ version: z.number() }).parse(p).version };
    await c.run(c.sql`UPDATE student_plans SET status = 'draft' WHERE journey_id = ${c.journey.id} RETURNING version`);
    assert.deepEqual(await m.b.logPlanChangeForStudent(input, c.deps()), { ok: false, code: "PLAN_NOT_SENT" });
    assert.deepEqual(await c.notes(), []);
  });
});

// --- Held locks on a second connection ---

/** Connection A holds the student's journey lock (as the student's book-practice does) until released. */
async function holdJourney() {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let locked!: () => void;
  const lockedP = new Promise<void>((r) => (locked = r));
  const held = m.db.$transaction(
    async (t) => {
      await t.$queryRaw`SELECT id FROM student_journeys WHERE student_id = ${STUDENT}::int AND status = 'active' FOR UPDATE`;
      locked();
      await gate;
      throw new Rollback();
    },
    { maxWait: 30_000, timeout: 60_000 },
  );
  await lockedP;
  return { release, held };
}

/** Connection B: the action in its own real transaction, always rolled back. */
const rolledBackStore: () => import("./staff-bookings").BookingStore = () => ({
  async transact<T>(fn: (tx: import("./staff-bookings").BookingTx) => Promise<T>): Promise<T> {
    const out: T[] = [];
    try {
      await m.sql.dbTransact(async (run) => {
        out.push(await fn(m.b.sqlBookingTx(run)));
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
    if (out.length !== 1) throw new Error("no result");
    return out[0];
  },
});

test("held journey lock (a student action in flight): each staff action waits 5 s and answers BUSY, nothing written", opts, async () => {
  const before = await snapshot(m.sql.runDb);
  const { release, held } = await holdJourney();
  try {
    const d = { getStaff: async () => ({ userId: UAT_ADMIN }), store: rolledBackStore(), push: () => {}, postEvent: async () => "sent" as const, log: () => {} };
    const slot = m.slots.consultationDates(Date.now())[1];
    const any = "00000000-0000-4000-8000-000000000001";
    const t0 = Date.now();
    assert.deepEqual(await m.b.cancelBookingForStudent({ studentId: STUDENT, bookingId: any, expectedStartsAt: new Date().toISOString() }, d), { ok: false, code: "BUSY" });
    assert.ok(Date.now() - t0 >= 4_500, "it waited for the lock");
    assert.deepEqual(await m.b.bookPracticeForStudent({ studentId: STUDENT, mode: "online", date: slot, time: "10:00" }, d), { ok: false, code: "BUSY" });
    assert.deepEqual(await m.b.logPlanChangeForStudent({ studentId: STUDENT, category: "other", message: "x", expectedPlanVersion: 1 }, d), { ok: false, code: "BUSY" });
    assert.deepEqual(
      await m.b.movePracticeForStudent({ studentId: STUDENT, bookingId: any, expectedStartsAt: new Date().toISOString(), mode: "online", date: slot, time: "11:00" }, d),
      { ok: false, code: "BUSY" },
    );
  } finally {
    release();
    await assert.rejects(held, Rollback);
  }
  assert.deepEqual(await snapshot(m.sql.runDb), before);
});
