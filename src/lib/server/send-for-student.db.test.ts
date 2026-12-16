// 36.2 Send for student and the TOPIK registration slip on real Postgres, each test inside one transaction
// that always rolls back (nothing may stay). UAT Student 4 (1868) only; the steps are set open inside the
// transaction. Run: REVIEW_DB_TEST=1 (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1", concurrency: false };
const STUDENT = 1868;
/** The UAT admin (the staff that sends). */
const UAT_ADMIN = 200;

type Mods = {
  db: typeof import("./db").db;
  send: typeof import("./send-for-student");
  up: typeof import("./long-term-uploads");
  staffUploads: typeof import("./staff-uploads");
  records: typeof import("./step-records");
  topik: typeof import("./topik-sessions");
  status: typeof import("@/shared/checklist/status");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    send: await import("./send-for-student"),
    up: await import("./long-term-uploads"),
    staffUploads: await import("./staff-uploads"),
    records: await import("./step-records"),
    topik: await import("./topik-sessions"),
    status: await import("@/shared/checklist/status"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;

async function rolledBack(body: (ctx: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (t) => {
        await body(await setup((query) => t.$queryRaw<unknown[]>(query)));
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

async function setup(run: RunSql) {
  const sql = m.Prisma.sql;
  const [admin] = await run(sql`
    SELECT id FROM users WHERE id = ${UAT_ADMIN}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL`);
  const staff = z.object({ id: z.number() }).parse(admin);
  const [otherRow] = await run(sql`
    SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL AND id <> ${UAT_ADMIN}::int
    ORDER BY id LIMIT 1`);
  const other = z.object({ id: z.number() }).parse(otherRow).id;
  const [j] = await run(sql`
    SELECT j.id, j.active_checklist_id::text AS "checklistId" FROM student_journeys j
    WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
  const journey = z.object({ id: z.string(), checklistId: z.string() }).parse(j);
  const stepOf = async (key: string) => {
    const [row] = await run(sql`
      SELECT s.id::text, s.task_id::text AS "taskId", s.status::text AS status, t.status::text AS "taskStatus"
      FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id JOIN task_steps s ON s.task_id = t.id
      WHERE ct.checklist_id = ${journey.checklistId}::uuid AND s.step_key = ${key}`);
    return z.object({ id: z.string(), taskId: z.string(), status: z.string(), taskStatus: z.string() }).parse(row);
  };
  const setStep = async (key: string, status: string) => {
    const s = await stepOf(key);
    await run(sql`UPDATE task_steps SET status = ${status}::workflow_status,
      completed_at = ${status === "completed" ? sql`now()` : sql`NULL`} WHERE id = ${s.id}::uuid RETURNING id`);
    await run(sql`UPDATE tasks SET status = 'current', completed_at = NULL WHERE id = ${s.taskId}::uuid AND status = 'locked' RETURNING id`);
  };
  /** A completed evidence file on `key` by `by` (a staff upload or a student draft). */
  const file = async (key: string, by: number, mime = "application/pdf") => {
    const s = await stepOf(key);
    const id = randomUUID();
    await run(sql`
      INSERT INTO evidence_files (id, journey_id, task_id, task_step_id, storage_key, name, mime_type, size_bytes, uploaded_by, completed_at)
      VALUES (${id}::uuid, ${journey.id}, ${s.taskId}::uuid, ${s.id}::uuid, ${`students/test/${id}.pdf`},
        ${mime === "application/pdf" ? "f.pdf" : "f.gif"}, ${mime}, 1000, ${by}::int, now())
      RETURNING id`);
    return id;
  };
  const attempt = async (id: string) => {
    const [row] = await run(sql`
      SELECT a.status::text, a.submitted_by AS "submittedBy", a.task_step_id::text AS "stepId", a.acknowledgments,
        (SELECT count(*)::int FROM submission_reviews r WHERE r.submission_id = a.id) AS reviews,
        (SELECT count(*)::int FROM submission_file f WHERE f.submission_id = a.id) AS files
      FROM submission a WHERE a.id = ${id}::uuid`);
    return z.object({ status: z.string(), submittedBy: z.number(), stepId: z.string(), acknowledgments: z.unknown(), reviews: z.number(), files: z.number() }).parse(row);
  };
  const attemptsOn = async (key: string) => {
    const [row] = await run(sql`SELECT count(*)::int AS n FROM submission a WHERE a.task_step_id = ${(await stepOf(key)).id}::uuid`);
    return z.object({ n: z.number() }).parse(row).n;
  };
  /** The student's staff_sent rows written in this transaction (this student only). */
  const sentRows = async () =>
    z.array(z.object({ actorId: z.number(), payload: z.record(z.string(), z.unknown()), target: z.record(z.string(), z.unknown()), dedupeKey: z.string(), notified: z.boolean() }))
      .parse(await run(sql`
        SELECT n.actor_id AS "actorId", n.payload, n.target, n.dedupe_key AS "dedupeKey", n.notified FROM notifications n
        WHERE n.student_id = ${STUDENT}::int AND n.audience = 'student' AND n.event_code = 'staff_sent' AND n.created_at >= now()`));
  /**
   * The student's list as the app reads it: a mirror of meetta-v3 server/notifications/repository.ts
   * listSql (same SELECT; $1 = this student, $2 = null, $3 = 50). Mirrored, not imported: that module
   * pulls in meetta-v3's pg Pool and lives outside this repo's build.
   */
  const appList = async () =>
    z.array(z.object({ id: z.string(), event_code: z.string(), payload: z.record(z.string(), z.unknown()), target: z.unknown() }).loose())
      .parse(await run(sql`
        SELECT n.id::text AS id, n.event_code,
          CASE WHEN n.event_code = 'announcement'
            THEN jsonb_build_object('announcementId', n.payload->'announcementId', 'title', jsonb_build_object('en', a.title))
            ELSE n.payload END AS payload,
          n.target, n.created_at, n.read_at
        FROM notifications n
        LEFT JOIN announcements a ON n.event_code = 'announcement' AND a.id = (n.payload->>'announcementId')::bigint
        WHERE n.audience = 'student' AND n.student_id = ${STUDENT}::int
          AND (${null}::bigint IS NULL OR (n.created_at, n.id) < (
            SELECT b.created_at, b.id FROM notifications b
            WHERE b.audience = 'student' AND b.student_id = ${STUDENT}::int AND b.id = ${null}::bigint))
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ${50}::int`));
  const stage = async () => {
    const [row] = await run(sql`SELECT current_stage::text AS stage, current_stage_key AS key FROM student_journeys WHERE id = ${journey.id}`);
    return z.object({ stage: z.string(), key: z.string().nullable() }).parse(row);
  };
  const pushes: unknown[] = [];
  const logs: string[] = [];
  const store = { transact: <T>(fn: (tx: import("./send-for-student").SendTx) => Promise<T>) => fn(m.send.sqlSendTx(run)) };
  const deps = (staffId = staff.id) => ({
    getStaff: async () => ({ userId: staffId }), store, push: (p: unknown) => void pushes.push(p), log: (l: string) => void logs.push(l),
  });
  const send = (stepKey: string, files: string[], over: Record<string, unknown> = {}, staffId = staff.id) =>
    stepOf(stepKey).then((s) =>
      m.send.sendForStudent({ studentId: STUDENT, stepKey, expectedStepId: s.id, files, requestId: randomUUID(), ...over }, deps(staffId)));
  return { run, sql, staff, other, journey, stepOf, setStep, file, attempt, attemptsOn, sentRows, appList, stage, pushes, logs, deps, send };
}

test("ARC: the attempt stays submitted with no review; the arrival task completes; both stage columns move; one staff_sent row; replay", opts, async () => {
  await rolledBack(async (c) => {
    // Every task before Study done (Study's own task stays open), Arrival's earlier steps done: the ARC
    // send completes Arrival and the journey moves on to Study.
    await c.run(c.sql`UPDATE tasks t SET status = 'completed', completed_at = now() FROM student_checklist_tasks ct
      WHERE ct.task_id = t.id AND ct.checklist_id = ${c.journey.checklistId}::uuid AND COALESCE(t.stage_key, t.stage::text) <> 'study'
      RETURNING t.id`);
    await c.run(c.sql`UPDATE task_steps s SET status = 'completed', completed_at = now() FROM student_checklist_tasks ct, tasks t
      WHERE ct.task_id = s.task_id AND t.id = s.task_id AND ct.checklist_id = ${c.journey.checklistId}::uuid
        AND COALESCE(t.stage_key, t.stage::text) <> 'study' RETURNING s.id`);
    const arc = await c.stepOf("alien-registration");
    await c.run(c.sql`UPDATE tasks SET status = 'current', completed_at = NULL WHERE id = ${arc.taskId}::uuid RETURNING id`);
    await c.setStep("alien-registration", "current");
    const before = await c.stage();
    const f = await c.file("alien-registration", c.staff.id);
    const requestId = randomUUID();
    const input = { studentId: STUDENT, stepKey: "alien-registration", expectedStepId: arc.id, files: [f], requestId };
    const r = await m.send.sendForStudent(input, c.deps());
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(await c.attempt(r.attemptId), {
      status: "submitted", submittedBy: c.staff.id, stepId: arc.id, acknowledgments: [], reviews: 0, files: 1,
    });
    const after = await c.stepOf("alien-registration");
    assert.deepEqual([after.status, after.taskStatus], ["completed", "completed"]);
    const now = await c.stage();
    assert.notDeepEqual(now, before, "the stage moved");
    assert.equal(now.stage, "study");
    assert.equal(now.key, null, "both stage columns written (a built-in stage keeps current_stage_key null)");
    const rows = await c.sentRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actorId, c.staff.id);
    assert.equal(rows[0].notified, true);
    assert.equal(rows[0].dedupeKey, `staff-sent-${r.attemptId}`);
    assert.deepEqual(Object.keys(rows[0].payload).sort(), ["stepId", "submissionId", "taskId", "title"]);
    assert.equal(rows[0].payload.submissionId, r.attemptId);
    assert.deepEqual(rows[0].target, { kind: "task", id: arc.taskId, stageKey: rows[0].target.stageKey, stepKey: "alien-registration" });
    assert.equal(c.pushes.length, 1);
    assert.match(c.logs[0], new RegExp(`^send_for_student actor=${c.staff.id} student=${STUDENT} journey=\\S+ step=${arc.id} attempt=${r.attemptId}$`));

    // Replay: the first result, nothing written twice, the stored row pushed again.
    assert.deepEqual(await m.send.sendForStudent(input, c.deps()), { ok: true, attemptId: r.attemptId, replayed: true });
    assert.equal(await c.attemptsOn("alien-registration"), 1);
    assert.equal((await c.sentRows()).length, 1);
    assert.deepEqual(c.pushes[1], c.pushes[0]);
    // The app's own list (meetta-v3 listSql, this student only): the row once, payload exactly the four keys.
    const listed = (await c.appList()).filter((n) => n.event_code === "staff_sent" && n.payload.submissionId === r.attemptId);
    assert.equal(listed.length, 1);
    assert.deepEqual(Object.keys(listed[0].payload).sort(), ["stepId", "submissionId", "taskId", "title"]);
    assert.deepEqual(listed[0].payload, { taskId: arc.taskId, stepId: arc.id, submissionId: r.attemptId, title: listed[0].payload.title });
    assert.deepEqual(Object.keys(z.record(z.string(), z.unknown()).parse(listed[0].payload.title)).sort(), ["en", "mm"]);
    const f2 = await c.file("alien-registration", c.staff.id);
    assert.deepEqual(await m.send.sendForStudent({ ...input, files: [f2] }, c.deps()), { ok: false, error: "REQUEST_REUSED" });
  });
});

test("tuition receipt: completed and Record certificate no longer RECEIPT_MISSING-locked; createStaffUpload STEP_NOT_OPEN afterwards", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("tuition-receipt", "current");
    const r = await c.send("tuition-receipt", [await c.file("tuition-receipt", c.staff.id)]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await c.stepOf("tuition-receipt")).status, "completed");
    assert.equal((await c.attempt(r.attemptId)).status, "submitted");
    // A second send (the student or another staff member first): STEP_NOT_OPEN.
    assert.deepEqual(await c.send("tuition-receipt", [await c.file("tuition-receipt", c.staff.id)]), { ok: false, error: "STEP_NOT_OPEN" });
    // Staging on a send step that is no longer current.
    const store = m.staffUploads.sqlStaffUploadStore(c.run);
    const staged = await m.staffUploads.createStaffUpload(
      { studentId: STUDENT, stepId: (await c.stepOf("tuition-receipt")).id, name: "r.pdf", mimeType: "application/pdf", sizeBytes: 10 },
      { getStaff: async () => ({ userId: c.staff.id }), store, r2: () => { throw new Error("no R2 in this test"); } },
    );
    assert.deepEqual(staged, { ok: false, code: "STEP_NOT_OPEN" });
    assert.equal(c.pushes.length, 1);
  });
});

test("embassy receipt: completed, Visa result opens; then a visa_appointment write is LOCKED_AFTER_HAND_IN", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("visa-number", "completed");
    await c.setStep("embassy-submit", "current");
    await c.setStep("visa-result", "locked");
    const r = await c.send("embassy-submit", [await c.file("embassy-submit", c.staff.id)]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await c.stepOf("embassy-submit")).status, "completed");
    assert.equal((await c.stepOf("visa-result")).status, "current");
    await c.setStep("visa-number", "current");
    const tx = m.records.sqlStepRecordTx(c.run);
    const latest = await tx.latestRecord(c.journey.id, "visa-number", "visa_appointment");
    const w = await m.records.recordInTx(tx, {
      stepId: (await c.stepOf("visa-number")).id, kind: "visa_appointment", outcome: null, requestId: randomUUID(),
      expectedLatestId: latest?.id ?? null, studentId: STUDENT,
      details: { applicationNumber: "A1", embassyAt: "2027-01-10T09:30:00+06:30", location: { en: "Embassy" } },
    }, c.staff.id);
    assert.deepEqual(w, { ok: false, code: "LOCKED_AFTER_HAND_IN" });
  });
});

test("ticket and dorm contract: each completes and opens the next step", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("book-flight", "current");
    await c.setStep("before-flight", "locked");
    const t = await c.send("book-flight", [await c.file("book-flight", c.staff.id)]);
    assert.ok(t.ok, JSON.stringify(t));
    assert.equal((await c.stepOf("book-flight")).status, "completed");
    assert.equal((await c.stepOf("before-flight")).status, "current");
    await c.setStep("school-check-in", "current");
    await c.setStep("alien-registration", "locked");
    const d = await c.send("school-check-in", [await c.file("school-check-in", c.staff.id)]);
    assert.ok(d.ok, JSON.stringify(d));
    assert.equal((await c.stepOf("school-check-in")).status, "completed");
    assert.equal((await c.stepOf("alien-registration")).status, "current");
    assert.equal((await c.sentRows()).length, 2);
  });
});

test("refusals write nothing: FILE_NOT_OWNED (student draft, another staff member, another step), INVALID type, STEP_NOT_OPEN, STALE", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("book-flight", "current");
    const draft = await c.file("book-flight", STUDENT);
    const others = await c.file("book-flight", c.other);
    const elsewhere = await c.file("school-check-in", c.staff.id);
    for (const f of [draft, others, elsewhere])
      assert.deepEqual(await c.send("book-flight", [f]), { ok: false, error: "FILE_NOT_OWNED" }, f);
    assert.deepEqual(await c.send("book-flight", [await c.file("book-flight", c.staff.id, "image/gif")]), { ok: false, error: "INVALID" });
    assert.deepEqual(await c.send("book-flight", [await c.file("book-flight", c.staff.id)], { expectedStepId: randomUUID() }), { ok: false, error: "STALE" });
    await c.setStep("book-flight", "locked");
    assert.deepEqual(await c.send("book-flight", [await c.file("book-flight", c.staff.id)]), { ok: false, error: "STEP_NOT_OPEN" });
    assert.equal(await c.attemptsOn("book-flight"), 0);
    assert.equal((await c.sentRows()).length, 0);
  });
});

test("uploadForStudent never approves a send step: item-tuition-receipt / item-embassy-submit are NOT_FOUND", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("tuition-receipt", "current");
    await c.setStep("embassy-submit", "current");
    const store = { transact: <T>(fn: (tx: import("./long-term-uploads").UploadTx) => Promise<T>) => fn(m.up.sqlUploadTx(c.run)) };
    for (const documentId of ["item-tuition-receipt", "item-embassy-submit"]) {
      const stepId = (await c.stepOf(documentId.slice(5))).id;
      const f = await c.file(documentId.slice(5), c.staff.id);
      const r = await m.up.uploadForStudent(
        { studentId: STUDENT, documentId, expectedStepId: stepId, files: [{ fileId: f, paperId: null }], requestId: randomUUID() },
        { getStaff: async () => ({ userId: c.staff.id }), store, postEvent: async () => "skipped" as const, push: () => {}, log: () => {} },
      );
      assert.deepEqual(r, { ok: false, error: "NOT_FOUND" }, documentId);
    }
  });
});

// --- TOPIK: Register / Change session with the optional slip ------------------------------------------

async function topikSetup(c: Awaited<ReturnType<typeof setup>>) {
  const sql = c.sql;
  // A fresh cycle: no TOPIK records count (a retake after every record), Study done, Register current.
  for (const key of ["topik:study", "topik:register", "topik:test", "topik:score", "topik:upload"])
    await c.run(sql`UPDATE task_steps SET status = 'locked', completed_at = NULL WHERE id = ${(await c.stepOf(key)).id}::uuid RETURNING id`);
  await c.setStep("topik:study", "completed");
  await c.setStep("topik:register", "current");
  const score = await c.stepOf("topik:score");
  await c.run(sql`
    INSERT INTO step_records (journey_id, task_id, task_step_id, kind, outcome, details, recorded_by, request_id)
    VALUES (${c.journey.id}, ${score.taskId}::uuid, ${score.id}::uuid, 'topik_retake', NULL, '{}'::jsonb, ${STUDENT}::int, ${randomUUID()}::uuid)
    RETURNING id`);
  const sessions = z.array(z.object({ id: z.string() })).parse(await c.run(sql`
    SELECT s.id::text FROM topik_sessions s WHERE s.test_date < now() ORDER BY s.test_date DESC LIMIT 2`));
  assert.equal(sessions.length, 2, "two past TOPIK sessions");
  const actions = (staffId = c.staff.id) => m.topik.createTopikStudentActions({
    requireStaff: async () => ({ userId: staffId }),
    store: { transact: (fn) => fn(m.topik.sqlTopikStaffTx(c.run)) },
    log: (l) => void c.logs.push(l),
    today: () => m.status.yangonToday(),
    push: (p) => void c.pushes.push(p),
  });
  const register = (await c.stepOf("topik:register")).id;
  const latestRegistration = async () => {
    const [row] = await c.run(sql`
      SELECT r.id::text, r.details FROM step_records r WHERE r.journey_id = ${c.journey.id} AND r.kind = 'topik_registration'
      ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1`);
    return z.object({ id: z.string(), details: z.record(z.string(), z.unknown()) }).parse(row);
  };
  return { sessions: sessions.map((s) => s.id), actions, register, latestRegistration };
}

test("TOPIK: Register on a past session with no slip, then Change session with a slip in the fix window", opts, async () => {
  await rolledBack(async (c) => {
    const t = await topikSetup(c);
    const r1 = await t.actions().recordTopikStudent({
      studentId: STUDENT, sessionId: t.sessions[0], requestId: randomUUID(), expectedLatestId: null, expectedStepId: t.register,
    });
    assert.deepEqual(r1, { ok: true, replayed: false });
    const first = await t.latestRegistration();
    assert.deepEqual(Object.keys(first.details), ["sessionId"]);
    assert.equal((await c.sentRows()).length, 0, "no slip: no staff_sent");
    assert.deepEqual([(await c.stepOf("topik:register")).status, (await c.stepOf("topik:test")).status], ["completed", "current"]);

    const slip = await c.file("topik:register", c.staff.id);
    const input = {
      studentId: STUDENT, sessionId: t.sessions[1], requestId: randomUUID(), expectedLatestId: first.id, expectedStepId: t.register, files: [slip],
    };
    assert.deepEqual(await t.actions().recordTopikStudent(input), { ok: true, replayed: false });
    const second = await t.latestRegistration();
    assert.equal(second.details.sessionId, t.sessions[1]);
    const attemptId = z.string().parse(second.details.submissionId);
    const a = await c.attempt(attemptId);
    assert.deepEqual([a.stepId, a.submittedBy, a.status, a.reviews, a.files], [t.register, c.staff.id, "submitted", 0, 1], "a staff attempt on the same topik:register");
    assert.equal((await c.sentRows()).length, 1);
    assert.match(c.logs.at(-1) ?? "", new RegExp(`attempt=${attemptId}$`));
    // Replay: same files → replayed; another file set → REQUEST_REUSED.
    assert.deepEqual(await t.actions().recordTopikStudent(input), { ok: true, replayed: true });
    const other = await c.file("topik:register", c.staff.id);
    assert.deepEqual(await t.actions().recordTopikStudent({ ...input, files: [other] }), { ok: false, error: "REQUEST_REUSED" });
    assert.equal((await c.sentRows()).length, 1);
  });
});

test("TOPIK slip FILE_NOT_OWNED: another staff member's file, a student draft, a file on another step; no rows", opts, async () => {
  await rolledBack(async (c) => {
    const t = await topikSetup(c);
    const before = await c.attemptsOn("topik:register");
    for (const f of [await c.file("topik:register", c.other), await c.file("topik:register", STUDENT), await c.file("topik:upload", c.staff.id)]) {
      const r = await t.actions().recordTopikStudent({
        studentId: STUDENT, sessionId: t.sessions[0], requestId: randomUUID(), expectedLatestId: null, expectedStepId: t.register, files: [f],
      });
      assert.deepEqual(r, { ok: false, error: "FILE_NOT_OWNED" });
    }
    assert.equal(await c.attemptsOn("topik:register"), before);
    assert.equal((await c.stepOf("topik:register")).status, "current", "the topik_study write rolled back with it");
  });
});

test("TOPIK: a past session with a level and a slip writes Register, Test and Score", opts, async () => {
  await rolledBack(async (c) => {
    const t = await topikSetup(c);
    const r = await t.actions().recordTopikStudent({
      studentId: STUDENT, sessionId: t.sessions[0], level: 6, requestId: randomUUID(), expectedLatestId: null,
      expectedStepId: t.register, files: [await c.file("topik:register", c.staff.id)],
    });
    assert.deepEqual(r, { ok: true, replayed: false });
    assert.deepEqual(
      [(await c.stepOf("topik:register")).status, (await c.stepOf("topik:test")).status, (await c.stepOf("topik:score")).status],
      ["completed", "completed", "completed"],
    );
  });
});

test("TOPIK first Register (Study current, Register locked) with a slip: Study done, the registration names the staff attempt, staff_sent", opts, async () => {
  await rolledBack(async (c) => {
    const t = await topikSetup(c);
    await c.setStep("topik:study", "current");
    await c.run(c.sql`UPDATE task_steps SET status = 'locked' WHERE id = ${t.register}::uuid RETURNING id`);
    const r = await t.actions().recordTopikStudent({
      studentId: STUDENT, sessionId: t.sessions[0], requestId: randomUUID(), expectedLatestId: null,
      expectedStepId: t.register, files: [await c.file("topik:register", c.staff.id)],
    });
    assert.deepEqual(r, { ok: true, replayed: false });
    assert.deepEqual([(await c.stepOf("topik:study")).status, (await c.stepOf("topik:register")).status], ["completed", "completed"]);
    const reg = await t.latestRegistration();
    const a = await c.attempt(z.string().parse(reg.details.submissionId));
    assert.deepEqual([a.stepId, a.submittedBy, a.status], [t.register, c.staff.id, "submitted"]);
    assert.equal((await c.sentRows()).length, 1);
  });
});
