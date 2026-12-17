// 27.2 Remind on the real database (Neon): the actions on the SQL store, inside one transaction that
// always rolls back, on a staff user, students, checklists and notifications rows it seeds there (no
// real student is touched). The SQL CHECK and trigger accept the rows the action writes. No push is
// sent: push is a recorder. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql } from "./sql";
import type { StudentPush } from "./student-push";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  intake: typeof import("./student-intake-actions");
  reminders: typeof import("./task-reminders");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
let m: Mods;
before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    intake: await import("./student-intake-actions"),
    reminders: await import("./task-reminders"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
const idRows = z.array(z.object({ id: z.union([z.number(), z.bigint(), z.string()]).transform(String) }));

type Seeded = { id: number; todo: string; bare: string; sent: string; old: string };
type Ctx = {
  run: RunSql;
  staffId: number;
  /** A student with an active checklist (To do with steps, To do without, Checking) and an old one. */
  student: () => Promise<Seeded>;
  actions: ReturnType<Mods["reminders"]["createTaskReminderActions"]>;
  pushes: StudentPush[];
};

async function rolledBack(fn: (ctx: Ctx) => Promise<void>) {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx: Tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const staffId = Number(
          idRows.parse(
            await run(sql`INSERT INTO users (name, email, role, "emailVerified")
              VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, 'admin', false) RETURNING id`),
          )[0].id,
        );
        const checklist = async (journeyId: string, bookingId: string, version: number, tasks: [string, string, string][]) => {
          const id = randomUUID();
          await run(sql`
            INSERT INTO student_checklists (id, journey_id, booking_id, plan_version, route_id, template_revision,
              plan_snapshot, assigned_by, assignment_reason)
            VALUES (${id}::uuid, ${journeyId}, ${bookingId}::uuid, ${version}::int, (SELECT id FROM routes ORDER BY id LIMIT 1), 1,
              '{"university": "Seoul Uni"}'::jsonb, ${staffId}::int, '27.2 db test (rolled back)')
            RETURNING id`);
          for (const [taskId, key, status] of tasks) {
            await run(sql`
              INSERT INTO tasks (id, journey_id, task_key, template_revision, stage, sort_order, actor, completion, required,
                content, config, prerequisites, status)
              VALUES (${taskId}::uuid, ${journeyId}, ${key}, 1, 'documents', 1, 'student', 'children', true,
                jsonb_build_object('title', jsonb_build_object('en', ${`${key} for {{school}}`}::text, 'mm', '')), '{}', '[]',
                ${status}::workflow_status)
              RETURNING id`);
            await run(sql`
              INSERT INTO student_checklist_tasks (checklist_id, journey_id, task_key, task_id)
              VALUES (${id}::uuid, ${journeyId}, ${key}, ${taskId}::uuid) RETURNING checklist_id`);
          }
          return id;
        };
        const student = async (): Promise<Seeded> => {
          const id = await m.intake.sqlStore(tx).create({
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
          assert.ok(id);
          const [journey] = idRows.parse(await run(sql`SELECT id FROM student_journeys WHERE student_id = ${id}`));
          const [booking] = idRows.parse(
            await run(sql`
              INSERT INTO booking (journey_id, mode, starts_at, status, purpose, completed_at, completed_by)
              VALUES (${journey.id}, 'office', '2026-11-01T04:00:00Z', 'completed', 'consultation', now(), ${staffId}::int)
              RETURNING id::text AS id`),
          );
          const [todo, bare, sent, old] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
          await checklist(journey.id, booking.id, 1, [[old, "old-task", "current"]]);
          const active = await checklist(journey.id, booking.id, 2, [
            [todo, "passport-copy", "current"],
            [bare, "photo", "current"],
            [sent, "legalized-papers", "submitted"],
          ]);
          await run(sql`
            INSERT INTO task_steps (id, task_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
            VALUES
              (gen_random_uuid(), ${todo}::uuid, 'passport-copy:scan', 1, 'upload', 'student', 'submission', true,
                '{"title": {"en": "Scan", "mm": ""}}', '{}', 'completed'),
              (gen_random_uuid(), ${todo}::uuid, 'passport-copy:upload', 2, 'upload', 'student', 'submission', true,
                '{"title": {"en": "Upload", "mm": ""}}', '{}', 'current')
            RETURNING id`);
          await run(sql`UPDATE student_journeys SET active_checklist_id = ${active}::uuid WHERE id = ${journey.id} RETURNING id`);
          return { id, todo, bare, sent, old };
        };
        const pushes: StudentPush[] = [];
        const actions = m.reminders.createTaskReminderActions({
          getStaff: async () => ({ userId: staffId }),
          store: m.reminders.sqlTaskReminderStore(tx),
          push: (p) => void pushes.push(p),
          log: (line) => assert.fail(line),
        });
        await fn({ run, staffId, student, actions, pushes });
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 60_000 },
    ),
    Rollback,
  );
}

const storedRow = z.object({
  actor_id: z.number(),
  notified: z.boolean(),
  payload: z.unknown(),
  target: z.unknown(),
});

test("db: a reminder writes one row the CHECK accepts, pushes it once; a retry or double click writes none", opts, () =>
  rolledBack(async ({ run, staffId, student, actions, pushes }) => {
    const sql = m.Prisma.sql;
    const s = await student();
    const requestKey = randomUUID();
    assert.deepEqual(await actions.taskReminderInfo({ studentId: s.id, taskId: s.todo }), {
      ok: true,
      lastAt: null,
      lastByName: null,
      notifyTasks: true,
    });
    assert.deepEqual(await actions.remindTask({ studentId: s.id, taskId: s.todo, requestKey }), { ok: true });
    const rows = await run(sql`SELECT id::text AS id, actor_id, notified, payload, target FROM notifications
      WHERE student_id = ${s.id} AND event_code = 'task_reminder'`);
    assert.equal(rows.length, 1);
    const row = storedRow.parse(rows[0]);
    assert.equal(row.actor_id, staffId);
    assert.equal(row.notified, true);
    // The title as the page shows it (placeholders filled), from the database.
    assert.deepEqual(row.payload, { taskId: s.todo, title: { en: "passport-copy for Seoul Uni", mm: "" } });
    assert.deepEqual(row.target, { kind: "task", id: s.todo, stageKey: "documents", stepKey: "passport-copy:upload" });
    assert.deepEqual(pushes, [{ studentId: s.id, notificationId: idRows.parse(rows)[0].id, actorId: staffId }]);

    // Retry, and the student sent the task meanwhile: still ok, no second row or push.
    await run(sql`UPDATE tasks SET status = 'submitted' WHERE id = ${s.todo}::uuid RETURNING id`);
    assert.deepEqual(await actions.remindTask({ studentId: s.id, taskId: s.todo, requestKey }), { ok: true });
    assert.deepEqual(await actions.remindTask({ studentId: s.id, taskId: s.bare, requestKey }), {
      ok: false,
      error: "INVALID",
    });
    assert.equal((await run(sql`SELECT 1 FROM notifications WHERE student_id = ${s.id}`)).length, 1);
    assert.equal(pushes.length, 1);

    const info = await actions.taskReminderInfo({ studentId: s.id, taskId: s.todo });
    assert.ok(info.ok);
    assert.equal(info.lastByName, "DB test");
    assert.ok(info.lastAt && Date.now() - Date.parse(info.lastAt) < 10 * 60_000);
    // Another task has no reminder; Task updates off shows.
    await run(sql`INSERT INTO user_preferences (user_id, notify_tasks) VALUES (${s.id}, false)`);
    assert.deepEqual(await actions.taskReminderInfo({ studentId: s.id, taskId: s.bare }), {
      ok: true,
      lastAt: null,
      lastByName: null,
      notifyTasks: false,
    });
  }));

test("db: a task with no steps targets its stage (no stepKey); a title over 200 is cut so the CHECK passes", opts, () =>
  rolledBack(async ({ run, student, actions }) => {
    const s = await student();
    await run(m.Prisma.sql`UPDATE tasks SET content = jsonb_build_object('title',
      jsonb_build_object('en', ${"t".repeat(150)} || ' {{school}} ' || ${"u".repeat(60)}::text, 'mm', ${"😀".repeat(250)}::text))
      WHERE id = ${s.bare}::uuid RETURNING id`);
    assert.deepEqual(await actions.remindTask({ studentId: s.id, taskId: s.bare, requestKey: randomUUID() }), { ok: true });
    const [row] = await run(m.Prisma.sql`SELECT actor_id, notified, payload, target FROM notifications WHERE student_id = ${s.id}`);
    const stored = storedRow.parse(row);
    assert.deepEqual(stored.target, { kind: "task", id: s.bare, stageKey: "documents" });
    const title = z.object({ title: z.object({ en: z.string(), mm: z.string() }) }).parse(stored.payload).title;
    assert.equal(title.en, `${"t".repeat(150)} Seoul Uni ${"u".repeat(38)}…`);
    assert.equal(title.mm, "😀".repeat(199) + "…");
  }));

test("db: Checking is NOT_TODO; an old checklist's or another student's task is NOT_FOUND; deactivated refuses", opts, () =>
  rolledBack(async ({ run, staffId, student, actions, pushes }) => {
    const sql = m.Prisma.sql;
    const a = await student();
    const b = await student();
    const remind = (studentId: number, taskId: string) =>
      actions.remindTask({ studentId, taskId, requestKey: randomUUID() });
    assert.deepEqual(await remind(a.id, a.sent), { ok: false, error: "NOT_TODO" });
    assert.deepEqual(await remind(a.id, a.old), { ok: false, error: "NOT_FOUND" });
    assert.deepEqual(await remind(a.id, b.todo), { ok: false, error: "NOT_FOUND" });
    assert.deepEqual(await remind(staffId, a.todo), { ok: false, error: "NOT_FOUND" });
    await run(sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${staffId} WHERE id = ${a.id} RETURNING id`);
    assert.deepEqual(await remind(a.id, a.todo), { ok: false, error: "STUDENT_DEACTIVATED" });
    assert.deepEqual(await run(sql`SELECT 1 FROM notifications WHERE student_id IN (${a.id}, ${b.id})`), []);
    assert.deepEqual(pushes, []);
  }));

test("db (38.1): a step reminder names and targets the step; replays, refusals and the step's last reminder", opts, () =>
  rolledBack(async ({ run, staffId, student, actions, pushes }) => {
    const sql = m.Prisma.sql;
    const a = await student();
    const b = await student();
    const stepOf = async (taskId: string, stepKey: string) =>
      idRows.parse(await run(sql`SELECT id::text AS id FROM task_steps WHERE task_id = ${taskId}::uuid AND step_key = ${stepKey}`))[0].id;
    const addStep = async (taskId: string, stepKey: string, parent: string | null = null, kind = "upload") =>
      idRows.parse(
        await run(sql`
          INSERT INTO task_steps (id, task_id, parent_step_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
          VALUES (gen_random_uuid(), ${taskId}::uuid, ${parent}::uuid, ${stepKey}, 9, ${kind}::workflow_kind, 'student', ${kind === "checklist" ? "children" : "submission"}::completion_mode, true,
            jsonb_build_object('title', jsonb_build_object('en', ${`${stepKey} title`}::text, 'mm', '')), '{}', 'current')
          RETURNING id::text AS id`),
      )[0].id;
    const upload = await stepOf(a.todo, "passport-copy:upload");
    const scan = await stepOf(a.todo, "passport-copy:scan");
    const atStage = (studentId: number, stage: string) =>
      run(sql`UPDATE student_journeys SET current_stage = ${stage}::journey_stage WHERE student_id = ${studentId} RETURNING id`);
    await atStage(a.id, "documents");
    await atStage(b.id, "documents");
    const remind = (studentId: number, taskId: string, stepId: string, requestKey = randomUUID()) =>
      actions.remindTask({ studentId, taskId, stepId, requestKey });
    const rowsOf = (studentId: number) =>
      run(sql`SELECT id::text AS id, actor_id, notified, payload, target FROM notifications WHERE student_id = ${studentId}`);

    // Refusals first: none writes a row.
    const otherTask = await addStep(a.bare, "photo-extra", null, "checklist");
    const nestedBuiltIn = await addStep(a.bare, "photo-x2:upload", otherTask);
    const long = await addStep(a.todo, "k".repeat(65));
    const old = await addStep(a.old, "old-step");
    const theirs = await stepOf(b.todo, "passport-copy:upload");
    for (const [taskId, stepId, error] of [
      [a.todo, otherTask, "NOT_FOUND"], // another task of the student
      [a.todo, theirs, "NOT_FOUND"], // another student's checklist
      [a.todo, old, "NOT_FOUND"], // the student's previous checklist
      [a.bare, nestedBuiltIn, "NOT_TODO"], // a nested built-in sub-step
      [a.todo, long, "NOT_TODO"], // a step key over 64
      [a.todo, scan, "NOT_TODO"], // completed
    ] as const)
      assert.deepEqual(await remind(a.id, taskId, stepId), { ok: false, error }, stepId);
    // A staff item in a stage the student hasn't reached.
    const staffItem = await addStep(a.bare, "photo-staff-item");
    await atStage(a.id, "consultation");
    assert.deepEqual(await remind(a.id, a.bare, staffItem), { ok: false, error: "NOT_TODO" });
    await atStage(a.id, "documents");
    assert.deepEqual(await rowsOf(a.id), []);

    // The send: one row naming the step, pushed once.
    const requestKey = randomUUID();
    assert.deepEqual(await remind(a.id, a.todo, upload, requestKey), { ok: true });
    const rows = await rowsOf(a.id);
    assert.equal(rows.length, 1);
    const row = storedRow.parse(rows[0]);
    assert.deepEqual(row.payload, { taskId: a.todo, title: { en: "Upload", mm: "" } });
    assert.deepEqual(row.target, { kind: "task", id: a.todo, stageKey: "documents", stepKey: "passport-copy:upload" });
    assert.deepEqual(pushes, [{ studentId: a.id, notificationId: idRows.parse(rows)[0].id, actorId: staffId }]);

    // Double click after the student sent the step: ok, no row. The key on another step of the task: INVALID.
    await run(sql`UPDATE task_steps SET status = 'submitted' WHERE id = ${upload}::uuid RETURNING id`);
    assert.deepEqual(await remind(a.id, a.todo, upload, requestKey), { ok: true });
    assert.deepEqual(await remind(a.id, a.todo, scan, requestKey), { ok: false, error: "INVALID" });
    assert.deepEqual(await actions.remindTask({ studentId: a.id, taskId: a.todo, requestKey }), { ok: true });
    assert.equal((await rowsOf(a.id)).length, 1);
    assert.equal(pushes.length, 1);

    // A staff item at any depth can be reminded (nested in a built-in task).
    const nestedItem = await addStep(a.todo, "passport-extra", upload);
    assert.deepEqual(await remind(a.id, a.todo, nestedItem), { ok: true });
    assert.equal((await rowsOf(a.id)).length, 2);

    // The last reminder per step; any step without one.
    const info = (stepKey?: string) => actions.taskReminderInfo({ studentId: a.id, taskId: a.todo, stepKey });
    const forUpload = await info("passport-copy:upload");
    assert.ok(forUpload.ok && forUpload.lastAt && forUpload.lastByName === "DB test");
    const forScan = await info("passport-copy:scan");
    assert.ok(forScan.ok && forScan.lastAt === null);
    const forTask = await info();
    assert.ok(forTask.ok && forTask.lastAt);
  }));
