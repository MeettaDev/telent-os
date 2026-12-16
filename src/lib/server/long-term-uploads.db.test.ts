// 28.3 staff uploads on real Postgres, each test inside one transaction that always rolls back (the
// evidence tables are append-only: nothing may stay). UAT Student 4 (1868) only; the upload steps are set
// open inside the transaction. Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };
const STUDENT = 1868;
/** The UAT admin (the staff that uploads). */
const UAT_ADMIN = 200;

type Mods = {
  db: typeof import("./db").db;
  up: typeof import("./long-term-uploads");
  review: typeof import("./evidence-review");
  tx: typeof import("./evidence-review-tx");
  steps: typeof import("./staff-upload-steps");
  actions: typeof import("./evidence-review-actions");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    up: await import("./long-term-uploads"),
    review: await import("./evidence-review"),
    tx: await import("./evidence-review-tx"),
    steps: await import("./staff-upload-steps"),
    actions: await import("./evidence-review-actions"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
type RunSql = import("./sql").RunSql;

/** Runs `body` in a transaction that is always rolled back, with 1868's journey and an active staff. */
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
    SELECT id, name::text AS name FROM users
    WHERE id = ${UAT_ADMIN}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL`);
  const staff = z.object({ id: z.number(), name: z.string() }).parse(admin);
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
  const open = async (key: string) =>
    run(sql`UPDATE task_steps SET status = 'current' WHERE id = ${(await stepOf(key)).id}::uuid RETURNING id`);
  /** A completed evidence file on `key` by `by` (staff upload or a student draft). */
  const file = async (key: string, by: number) => {
    const s = await stepOf(key);
    const id = randomUUID();
    await run(sql`
      INSERT INTO evidence_files (id, journey_id, task_id, task_step_id, storage_key, name, mime_type, size_bytes, uploaded_by, completed_at)
      VALUES (${id}::uuid, ${journey.id}, ${s.taskId}::uuid, ${s.id}::uuid, ${`students/test/${id}.pdf`}, 'f.pdf',
        'application/pdf', 1000, ${by}::int, now())
      RETURNING id`);
    return id;
  };
  const papers = async () => {
    const rows = await run(sql`
      SELECT p.paper_code AS code, p.id::text FROM task_papers p WHERE p.task_step_id = ${(await stepOf("bank-balance:upload")).id}::uuid`);
    return Object.fromEntries(z.array(z.object({ code: z.string(), id: z.string() })).parse(rows).map((r) => [r.code, r.id]));
  };
  /** A student's bank-paper send (as the mobile send writes it), step submitted. */
  const studentSend = async (codes: string[]) => {
    const s = await stepOf("bank-balance:upload");
    const ids = await papers();
    const [ins] = await run(sql`
      INSERT INTO submission (task_id, task_step_id, attempt, acknowledgments, request_id, submitted_by)
      SELECT ${s.taskId}::uuid, ${s.id}::uuid, COALESCE(MAX(attempt), 0) + 1, '[]'::jsonb, ${randomUUID()}::uuid, ${STUDENT}::int
      FROM submission WHERE task_step_id = ${s.id}::uuid RETURNING id::text`);
    const attemptId = z.object({ id: z.string() }).parse(ins).id;
    for (const [i, code] of codes.entries()) {
      const f = await file("bank-balance:upload", STUDENT);
      await run(sql`INSERT INTO submission_file (submission_id, task_id, journey_id, evidence_file_id, sort_order)
        VALUES (${attemptId}::uuid, ${s.taskId}::uuid, ${journey.id}, ${f}::uuid, ${i}) RETURNING id`);
      await run(sql`INSERT INTO submission_papers (submission_id, task_step_id, task_id, paper_id)
        VALUES (${attemptId}::uuid, ${s.id}::uuid, ${s.taskId}::uuid, ${ids[code]}::uuid) RETURNING paper_id`);
      await run(sql`INSERT INTO submission_file_paper (submission_file_id, submission_id, task_id, paper_id, side)
        SELECT sf.id, sf.submission_id, sf.task_id, ${ids[code]}::uuid, NULL FROM submission_file sf
        WHERE sf.submission_id = ${attemptId}::uuid AND sf.evidence_file_id = ${f}::uuid RETURNING submission_file_id`);
    }
    await run(sql`UPDATE task_steps SET status = 'submitted' WHERE id = ${s.id}::uuid RETURNING id`);
    return attemptId;
  };
  /** A bank report owned by `owner` (parent-support rule). */
  const report = (owner: string) =>
    run(sql`INSERT INTO bank_balance_reports (journey_id, amount_mmk, owner, reported_by, request_id)
      VALUES (${journey.id}, 1000::bigint, ${owner}, ${STUDENT}::int, ${randomUUID()}::uuid) RETURNING id`);
  const notes = async () =>
    z.array(z.object({ code: z.string(), notified: z.boolean() })).parse(await run(sql`
      SELECT n.event_code AS code, n.notified FROM notifications n
      WHERE n.student_id = ${STUDENT}::int AND n.audience = 'student' AND n.created_at >= now() ORDER BY n.event_code`));
  const attempts = async (key: string) => {
    const reader = m.review.sqlReviewReader(run);
    return z
      .array(z.object({ id: z.string(), attempt: z.number(), status: z.string(), replaced: z.boolean(), submittedBy: z.object({ role: z.string(), name: z.string() }) }).loose())
      .parse(await reader.attempts((await stepOf(key)).id));
  };
  const store = { transact: <T>(fn: (tx: import("./long-term-uploads").UploadTx) => Promise<T>) => fn(m.up.sqlUploadTx(run)) };
  const deps = { getStaff: async () => ({ userId: staff.id }), store, postEvent: async () => "skipped" as const, push: () => {}, log: () => {} };
  return { run, sql, staff, journey, stepOf, open, file, papers, studentSend, report, notes, attempts, deps };
}

test("TOPIK: FILE_NOT_OWNED for a student draft and another step's file; the upload completes TOPIK with one review_approved; replay; an attached file", opts, async () => {
  await rolledBack(async (c) => {
    await c.open("topik:upload");
    const mine = await c.file("topik:upload", c.staff.id);
    const draft = await c.file("topik:upload", STUDENT);
    const other = await c.file("topik:register", c.staff.id);
    const input = (fileId: string) => ({ studentId: STUDENT, taskKey: "topik", files: [{ fileId, paperId: null }], requestId: randomUUID() });
    assert.deepEqual(await m.up.uploadForStudent(input(draft), c.deps), { ok: false, error: "FILE_NOT_OWNED" }, "student draft");
    assert.deepEqual(await m.up.uploadForStudent(input(other), c.deps), { ok: false, error: "FILE_NOT_OWNED" }, "another step");
    const first = input(mine);
    const done = await m.up.uploadForStudent(first, c.deps);
    assert.equal(done.ok, true);
    assert.deepEqual(await m.up.uploadForStudent(first, c.deps), done, "replay");
    const upload = await c.stepOf("topik:upload");
    assert.equal(upload.status, "completed", "the task completes with its other steps (unit test)");
    const [staffAttempt] = await c.attempts("topik:upload");
    assert.deepEqual([staffAttempt.status, staffAttempt.submittedBy, staffAttempt.replaced], ["approved", { role: "staff", name: c.staff.name }, false]);
    assert.deepEqual(await c.notes(), [{ code: "review_approved", notified: true }]);
    // Reopened (as Request a new copy leaves it): the already-attached file is refused.
    await c.open("topik:upload");
    assert.deepEqual(await m.up.uploadForStudent(input(mine), c.deps), { ok: false, error: "FILE_NOT_OWNED" }, "already attached");
  });
});

test("Bank: waiting send → STUDENT_SEND_WAITING, then the confirm replaces only its undecided papers; issued_on on the certificate only; no row for the replacement", opts, async () => {
  await rolledBack(async (c) => {
    await c.report("mine");
    const ids = await c.papers();
    const waiting = await c.studentSend(["bank-certificate", "bank-statement"]);
    // Staff approved her certificate first (an ordinary decision), the statement still undecided.
    const s = await c.stepOf("bank-balance:upload");
    await c.run(c.sql`INSERT INTO submission_reviews (submission_id, task_step_id, task_id, sequence, status, checks, reasons, reviewer_id, paper_id)
      VALUES (${waiting}::uuid, ${s.id}::uuid, ${s.taskId}::uuid, 1, 'approved', '{}'::jsonb, '[]'::jsonb, ${c.staff.id}::int, ${ids["bank-certificate"]}::uuid) RETURNING id`);
    const statement = await c.file("bank-balance:upload", c.staff.id);
    const input = {
      studentId: STUDENT, taskKey: "bank-balance", files: [{ fileId: statement, paperId: ids["bank-statement"] }], requestId: randomUUID(),
    };
    assert.deepEqual(await m.up.uploadForStudent(input, c.deps), { ok: false, error: "STUDENT_SEND_WAITING", waitingAttemptId: waiting });
    assert.deepEqual(await m.up.uploadForStudent({ ...input, replaceAttemptId: randomUUID() }, c.deps), { ok: false, error: "STALE" });
    const before = await c.notes();
    assert.equal((await m.up.uploadForStudent({ ...input, replaceAttemptId: waiting }, c.deps)).ok, true);
    const [staffAttempt, hers] = await c.attempts("bank-balance:upload");
    assert.deepEqual([hers.id, hers.status, hers.replaced, hers.submittedBy.role], [waiting, "changes_requested", true, "student"]);
    assert.deepEqual([staffAttempt.status, staffAttempt.replaced, staffAttempt.submittedBy.role], ["approved", false, "staff"]);
    const reviews = z.array(z.object({ paper: z.string(), status: z.string(), checks: z.unknown(), notify: z.boolean() })).parse(await c.run(c.sql`
      SELECT p.paper_code AS paper, r.status::text, r.checks, r.notify_student AS notify FROM submission_reviews r
      JOIN task_papers p ON p.id = r.paper_id WHERE r.submission_id = ${waiting}::uuid ORDER BY r.sequence`));
    assert.deepEqual(reviews, [
      { paper: "bank-certificate", status: "approved", checks: {}, notify: false },
      { paper: "bank-statement", status: "changes_requested", checks: {}, notify: false },
    ], "only the undecided paper closed");
    // 28.4: the replacement review (only it) points at the staff attempt.
    const by = await c.run(c.sql`
      SELECT r.replaced_by_submission_id::text AS by FROM submission_reviews r WHERE r.submission_id = ${waiting}::uuid ORDER BY r.sequence`);
    assert.deepEqual(by, [{ by: null }, { by: staffAttempt.id }]);
    assert.deepEqual(await c.notes(), [...before, { code: "review_approved", notified: true }], "no row for the replacement");
    // The 05 carry and the paper rules (PAPER_ATTEMPTS / LATEST_PAPER_REVIEWS) skip the replacement review.
    const { attempts: carried } = await m.tx.sqlDecideTx(c.run).paperStep(s.id);
    assert.deepEqual(carried.find((a) => a.id === waiting)?.reviews, [{ paperCode: "bank-certificate", status: "approved" }]);
    const upload = await c.stepOf("bank-balance:upload");
    assert.equal(upload.status, "completed");
    assert.equal((await c.stepOf("bank-balance:certificate")).status, "completed");
  });
});

test("Bank: PAPER_MISSING without a required parent-support; issued_on lands on the certificate's files only", opts, async () => {
  await rolledBack(async (c) => {
    await c.report("father");
    const ids = await c.papers();
    // Independent of 1868's live papers: her send, Fix on both (as the review page writes it), so both are to upload again.
    const sent = await c.studentSend(["bank-certificate", "bank-statement"]);
    const s = await c.stepOf("bank-balance:upload");
    for (const [i, code] of ["bank-certificate", "bank-statement"].entries())
      await m.tx.sqlDecideTx(c.run).write({
        journeyId: c.journey.id, attempt: { id: sent, taskId: s.taskId, stepId: s.id },
        review: { sequence: i + 1, paperId: ids[code], status: "changes_requested", checks: {}, reasons: ["other"], feedback: "Fix", staffNote: null, reviewerId: c.staff.id, notifyStudent: false },
        attemptStatus: i === 1 ? "changes_requested" : null, stepStatus: i === 1 ? "changes_requested" : null,
        tasks: [], steps: [], currentStage: null, issuedOn: null,
      });
    await c.open("bank-balance:upload");
    const [cert, statement, parent] = [await c.file("bank-balance:upload", c.staff.id), await c.file("bank-balance:upload", c.staff.id), await c.file("bank-balance:upload", c.staff.id)];
    const base = { studentId: STUDENT, taskKey: "bank-balance", issuedOn: null as string | null, requestId: randomUUID() };
    const two = [{ fileId: cert, paperId: ids["bank-certificate"] }, { fileId: statement, paperId: ids["bank-statement"] }];
    const today = m.tx.sqlDecideTx(c.run).today();
    assert.deepEqual(await m.up.uploadForStudent({ ...base, files: two, issuedOn: today }, c.deps), { ok: false, error: "PAPER_MISSING" });
    const all = [...two, { fileId: parent, paperId: ids["parent-support"] }];
    assert.deepEqual(await m.up.uploadForStudent({ ...base, files: all }, c.deps), { ok: false, error: "ISSUE_DATE_REQUIRED" });
    assert.equal((await m.up.uploadForStudent({ ...base, files: all, issuedOn: today }, c.deps)).ok, true);
    const dated = z.array(z.object({ id: z.string(), d: z.string().nullable() })).parse(await c.run(c.sql`
      SELECT e.id::text, e.issued_on::text AS d FROM evidence_files e WHERE e.id = ANY(${[cert, statement, parent]}::uuid[])`));
    assert.deepEqual(Object.fromEntries(dated.map((r) => [r.id, r.d])), { [cert]: today, [statement]: null, [parent]: null });
    const [req] = await c.run(c.sql`SELECT requirement::text AS r FROM task_papers WHERE id = ${ids["parent-support"]}::uuid`);
    assert.deepEqual(req, { r: "required" }, "decision persisted as the mobile send");
  });
});

test("an ordinary Fix with notify unticked (even the same feedback text), then a staff upload: not replaced, paper status unchanged", opts, async () => {
  await rolledBack(async (c) => {
    await c.report("mine");
    const ids = await c.papers();
    const sent = await c.studentSend(["bank-certificate", "bank-statement"]);
    // The review page's Fix on both papers (tx.write: reviewed_at clock_timestamp()), notify unticked.
    const decide = m.tx.sqlDecideTx(c.run);
    const s = await c.stepOf("bank-balance:upload");
    for (const [i, code] of ["bank-certificate", "bank-statement"].entries())
      await decide.write({
        journeyId: c.journey.id, attempt: { id: sent, taskId: s.taskId, stepId: s.id },
        review: { sequence: i + 1, paperId: ids[code], status: "changes_requested", checks: {}, reasons: ["other"], feedback: m.up.REPLACED_FEEDBACK, staffNote: null, reviewerId: c.staff.id, notifyStudent: false },
        attemptStatus: i === 1 ? "changes_requested" : null, stepStatus: i === 1 ? "changes_requested" : null,
        tasks: [], steps: [], currentStage: null, issuedOn: null,
      });
    const statement = await c.file("bank-balance:upload", c.staff.id);
    const cert = await c.file("bank-balance:upload", c.staff.id);
    assert.equal(
      (await m.up.uploadForStudent({
        studentId: STUDENT, taskKey: "bank-balance", issuedOn: decide.today(), requestId: randomUUID(),
        files: [{ fileId: cert, paperId: ids["bank-certificate"] }, { fileId: statement, paperId: ids["bank-statement"] }],
      }, c.deps)).ok,
      true,
    );
    const [, hers] = await c.attempts("bank-balance:upload");
    assert.deepEqual([hers.id, hers.replaced], [sent, false]);
    // Her attempt's paper reviews still count (LATEST_PAPER_REVIEWS keeps them).
    const { attempts } = await decide.paperStep(s.id);
    assert.deepEqual(attempts.find((a) => a.id === sent)?.reviews.map((r) => r.status), ["changes_requested", "changes_requested"]);
  });
});

test("28.4: the exact old replaced pattern (text, notify false, the uploading staff, same now()) with a null column: not replaced, paper status counts it", opts, async () => {
  await rolledBack(async (c) => {
    await c.report("mine");
    const ids = await c.papers();
    const sent = await c.studentSend(["bank-certificate", "bank-statement"]);
    const s = await c.stepOf("bank-balance:upload");
    for (const [i, code] of ["bank-certificate", "bank-statement"].entries())
      await c.run(c.sql`INSERT INTO submission_reviews (submission_id, task_step_id, task_id, sequence, status, checks, reasons,
          feedback, reviewer_id, paper_id, notify_student)
        VALUES (${sent}::uuid, ${s.id}::uuid, ${s.taskId}::uuid, ${i + 1}::int, 'changes_requested', '{}'::jsonb, '[]'::jsonb,
          ${m.up.REPLACED_FEEDBACK}, ${c.staff.id}::int, ${ids[code]}::uuid, false) RETURNING id`);
    await c.run(c.sql`UPDATE submission SET status = 'changes_requested' WHERE id = ${sent}::uuid RETURNING id`);
    await c.run(c.sql`UPDATE task_steps SET status = 'changes_requested' WHERE id = ${s.id}::uuid RETURNING id`);
    const [cert, statement] = [await c.file("bank-balance:upload", c.staff.id), await c.file("bank-balance:upload", c.staff.id)];
    const decide = m.tx.sqlDecideTx(c.run);
    const done = await m.up.uploadForStudent({
      studentId: STUDENT, taskKey: "bank-balance", issuedOn: decide.today(), requestId: randomUUID(),
      files: [{ fileId: cert, paperId: ids["bank-certificate"] }, { fileId: statement, paperId: ids["bank-statement"] }],
    }, c.deps);
    assert.equal(done.ok, true);
    const [, hers] = await c.attempts("bank-balance:upload");
    assert.deepEqual([hers.id, hers.replaced], [sent, false]);
    const { attempts } = await decide.paperStep(s.id);
    assert.deepEqual(attempts.find((a) => a.id === sent)?.reviews.map((r) => r.status), ["changes_requested", "changes_requested"]);
  });
});

test("carried copies (fixture CTEs over the real review read): a replaced original carried to a new plan's step stays replaced", opts, async () => {
  const sql = m.Prisma.sql;
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const [OLD, NEW, A1, A2, C1, C2] = [id(1), id(2), id(11), id(12), id(21), id(22)];
  const at = (h: number) => `2027-01-01T0${h}:00:00Z`;
  // Old plan: her send A1 replaced by the staff upload A2 (both at 2). New plan: C1, C2 carried from them.
  const fixture = sql`
    submission (id, attempt, status, submitted_at, acknowledgments, carried_from_id, task_step_id, submitted_by) AS (VALUES
      (${A1}::uuid, 1, 'changes_requested', ${at(1)}::timestamptz, '[]'::jsonb, NULL::uuid, ${OLD}::uuid, ${STUDENT}),
      (${A2}::uuid, 2, 'approved', ${at(2)}::timestamptz, '[]'::jsonb, NULL::uuid, ${OLD}::uuid, ${UAT_ADMIN}),
      (${C1}::uuid, 1, 'changes_requested', ${at(3)}::timestamptz, '[]'::jsonb, ${A1}::uuid, ${NEW}::uuid, ${STUDENT}),
      (${C2}::uuid, 2, 'approved', ${at(3)}::timestamptz, '[]'::jsonb, ${A2}::uuid, ${NEW}::uuid, ${UAT_ADMIN})),
    submission_reviews (id, submission_id, sequence, status, checks, reasons, feedback, staff_note, reviewer_id, reviewed_at, paper_id, notify_student, replaced_by_submission_id) AS (VALUES
      (${id(31)}::uuid, ${A1}::uuid, 1, 'changes_requested', '{}'::jsonb, '[]'::jsonb, ${m.up.REPLACED_FEEDBACK}, NULL::text, ${UAT_ADMIN}, ${at(2)}::timestamptz, NULL::uuid, false, ${A2}::uuid),
      (${id(32)}::uuid, ${A2}::uuid, 1, 'approved', '{}'::jsonb, '[]'::jsonb, NULL::text, NULL::text, ${UAT_ADMIN}, ${at(2)}::timestamptz, NULL::uuid, true, NULL::uuid)),
    users (id, role, name) AS (VALUES (${STUDENT}, 'student', 'Student'), (${UAT_ADMIN}, 'admin', 'Staff')),
    task_papers (id, paper_code, config) AS (SELECT NULL::uuid, NULL::text, NULL::jsonb WHERE false),
    submission_papers (submission_id, paper_id) AS (SELECT NULL::uuid, NULL::uuid WHERE false),
    submission_file (id, submission_id, evidence_file_id, journey_id, sort_order) AS (SELECT NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, 0 WHERE false),
    evidence_files (id, journey_id, name, mime_type, size_bytes, storage_key) AS (SELECT NULL::uuid, NULL::text, NULL::text, NULL::text, 0, NULL::text WHERE false),
    submission_file_paper (submission_file_id, paper_id, side) AS (SELECT NULL::uuid, NULL::uuid, NULL::text WHERE false)`;
  await assert.rejects(
    m.db.$transaction(async (t) => {
      const run: RunSql = (query) => t.$queryRaw<unknown[]>(sql`WITH ${fixture} SELECT * FROM (${query}) q`);
      const rows = z.array(z.object({ id: z.string(), replaced: z.boolean() }).loose()).parse(await m.review.sqlReviewReader(run).attempts(NEW));
      assert.deepEqual(rows.map((r) => [r.id, r.replaced]), [[C2, false], [C1, true]]);
      const old = z.array(z.object({ id: z.string(), replaced: z.boolean() }).loose()).parse(await m.review.sqlReviewReader(run).attempts(OLD));
      assert.deepEqual(old.map((r) => [r.id, r.replaced]), [[A2, false], [A1, true]]);
      throw new Rollback();
    }),
    Rollback,
  );
});

test("inbox ask-for-a-file: an optional paper closed by a replacement review on a reopened step is not offered as Fix needed", opts, async () => {
  const sql = m.Prisma.sql;
  const fx = await import("./inbox-file-request.fixtures");
  const { stepAttempts } = await import("./inbox-file-request-sql");
  const { requestableFiles } = await import("./inbox-file-request-rules");
  const [A1, A2] = ["00000000-0000-4000-8000-000000000041", "00000000-0000-4000-8000-000000000042"];
  const at = (h: number) => `2026-12-0${h}T04:00:00Z`;
  // Her send (your-nrc, fathers-nrc) replaced by a staff upload of your-nrc only (fathers-nrc optional).
  const fixture = sql`
    submission (id, attempt, status, submitted_at, carried_from_id, task_step_id, submitted_by) AS (VALUES
      (${A1}::uuid, 1, 'changes_requested', ${at(1)}::timestamptz, NULL::uuid, ${fx.S_ORIG}::uuid, ${STUDENT}),
      (${A2}::uuid, 2, 'approved', ${at(2)}::timestamptz, NULL::uuid, ${fx.S_ORIG}::uuid, ${UAT_ADMIN})),
    task_papers (id, paper_code, config) AS (VALUES
      (${fx.P_YOUR}::uuid, 'your-nrc', '{}'::jsonb), (${fx.P_FATHER}::uuid, 'fathers-nrc', '{}'::jsonb)),
    submission_papers (submission_id, paper_id) AS (VALUES
      (${A1}::uuid, ${fx.P_YOUR}::uuid), (${A1}::uuid, ${fx.P_FATHER}::uuid), (${A2}::uuid, ${fx.P_YOUR}::uuid)),
    submission_reviews (submission_id, sequence, status, reviewer_id, paper_id, feedback, notify_student, reviewed_at, replaced_by_submission_id) AS (VALUES
      (${A1}::uuid, 1, 'changes_requested', ${UAT_ADMIN}, ${fx.P_YOUR}::uuid, ${m.up.REPLACED_FEEDBACK}, false, ${at(2)}::timestamptz, ${A2}::uuid),
      (${A1}::uuid, 2, 'changes_requested', ${UAT_ADMIN}, ${fx.P_FATHER}::uuid, ${m.up.REPLACED_FEEDBACK}, false, ${at(2)}::timestamptz, ${A2}::uuid),
      (${A2}::uuid, 1, 'approved', ${UAT_ADMIN}, ${fx.P_YOUR}::uuid, NULL::text, true, ${at(3)}::timestamptz, NULL::uuid)),
    users (id, role) AS (VALUES (${STUDENT}, 'student'), (${UAT_ADMIN}, 'admin'))`;
  await assert.rejects(
    m.db.$transaction(async (t) => {
      const run: RunSql = (query) => t.$queryRaw<unknown[]>(sql`WITH ${fixture} SELECT * FROM (${query}) q`);
      const attempts = (await stepAttempts(run, [fx.S_ORIG])).get(fx.S_ORIG) ?? [];
      assert.deepEqual(attempts.map((a) => a.reviews), [[{ paperCode: "your-nrc", status: "approved" }], []], "replacement reviews left out");
      const rows = fx.fixture();
      const c = rows.checklist;
      assert.ok(c);
      c.steps = c.steps.map((s) => (s.id === fx.S_ORIG ? { ...s, status: "current" } : s));
      c.papers = c.papers.map((p) => (p.id === fx.P_FATHER ? { ...p, requirement: "optional" } : p));
      c.attempts[fx.S_ORIG] = attempts;
      const father = fx.byCode(requestableFiles(rows).files, fx.S_ORIG, "fathers-nrc");
      assert.notEqual(father?.state, "needs_fix");
      assert.equal(father?.state, "to_send");
      throw new Rollback();
    }),
    Rollback,
  );
});

// --- 36.1: staff upload from a review page (documentId) -------------------------------------------

/** A student's attempt-scope send on `key` (as the mobile send writes it), step submitted. */
async function attemptSend(c: Awaited<ReturnType<typeof setup>>, key: string) {
  const s = await c.stepOf(key);
  const [ins] = await c.run(c.sql`
    INSERT INTO submission (task_id, task_step_id, attempt, acknowledgments, request_id, submitted_by)
    SELECT ${s.taskId}::uuid, ${s.id}::uuid, COALESCE(MAX(attempt), 0) + 1, '[]'::jsonb, ${randomUUID()}::uuid, ${STUDENT}::int
    FROM submission WHERE task_step_id = ${s.id}::uuid RETURNING id::text`);
  const attemptId = z.object({ id: z.string() }).parse(ins).id;
  const f = await c.file(key, STUDENT);
  await c.run(c.sql`INSERT INTO submission_file (submission_id, task_id, journey_id, evidence_file_id, sort_order)
    VALUES (${attemptId}::uuid, ${s.taskId}::uuid, ${c.journey.id}, ${f}::uuid, 0) RETURNING id`);
  await c.run(c.sql`UPDATE task_steps SET status = 'submitted' WHERE id = ${s.id}::uuid RETURNING id`);
  return attemptId;
}

const docUpload = async (c: Awaited<ReturnType<typeof setup>>, documentId: string, key: string, over: Record<string, unknown> = {}) => ({
  studentId: STUDENT, documentId, expectedStepId: (await c.stepOf(key)).id,
  files: [{ fileId: await c.file(key, c.staff.id), paperId: null }], requestId: randomUUID(), ...over,
});
const block = async (c: Awaited<ReturnType<typeof setup>>, documentId: string) => {
  const facts = await m.steps.readReviewUploadFacts(c.run, STUDENT, documentId);
  return facts && m.steps.reviewUploadBlock(facts);
};

test("36.1 Passport over a waiting send: block, STUDENT_SEND_WAITING, Upload anyway replaces her send; a Request fix on it is STALE_ATTEMPT and writes nothing", opts, async () => {
  await rolledBack(async (c) => {
    await c.open("passport-copy:upload");
    const waiting = await attemptSend(c, "passport-copy:upload");
    const shown = await block(c, "passport");
    assert.deepEqual([shown?.stepId, shown?.waitingAttemptId, shown?.canUpload, shown?.refusal], [(await c.stepOf("passport-copy:upload")).id, waiting, true, null]);
    const input = await docUpload(c, "passport", "passport-copy:upload");
    assert.deepEqual(await m.up.uploadForStudent(input, c.deps), { ok: false, error: "STUDENT_SEND_WAITING", waitingAttemptId: waiting });
    const done = await m.up.uploadForStudent({ ...input, replaceAttemptId: waiting }, c.deps);
    assert.equal(done.ok, true);
    assert.deepEqual(await m.up.uploadForStudent({ ...input, replaceAttemptId: waiting }, c.deps), done, "replay");
    const [staffAttempt, hers] = await c.attempts("passport-copy:upload");
    assert.deepEqual([hers.id, hers.status, hers.replaced], [waiting, "changes_requested", true]);
    assert.deepEqual([staffAttempt.status, staffAttempt.submittedBy.role], ["approved", "staff"]);
    assert.equal((await c.stepOf("passport-copy:upload")).status, "completed");
    assert.equal((await block(c, "passport"))?.canUpload, false, "completed: hidden");

    // The same staff's stale Request fix on her replaced send (page opened before or after the upload).
    const state = async () => c.run(c.sql`
      SELECT (SELECT count(*)::int FROM submission_reviews r JOIN submission a ON a.id = r.submission_id
          WHERE a.task_step_id = s.id) AS reviews,
        (SELECT count(*)::int FROM notifications n WHERE n.student_id = ${STUDENT}::int) AS notes,
        s.status::text AS step, (SELECT a.status::text FROM submission a WHERE a.id = ${waiting}::uuid) AS hers
      FROM task_steps s WHERE s.id = ${(await c.stepOf("passport-copy:upload")).id}::uuid`);
    const before = await state();
    const store = { transact: <T>(fn: (tx: import("./evidence-review-tx").DecideTx) => Promise<T>) => fn(m.tx.sqlDecideTx(c.run)) };
    for (const expectedSequence of [0, 1]) {
      const r = await m.actions.decideSubmission(
        {
          studentId: STUDENT, submissionId: waiting, expectedSequence, decision: "changes_requested",
          checks: { "guidance-1": "fix" }, reasons: ["guidance-1"], feedback: "Please send it again.",
        },
        { getStaff: async () => ({ userId: c.staff.id }), store, postEvent: async () => "skipped" as const, push: () => {} },
      );
      assert.deepEqual(r, { ok: false, code: "STALE_ATTEMPT" }, `expectedSequence ${expectedSequence}`);
    }
    assert.deepEqual(await state(), before, "no review, notification or status change");
  });
});

for (const [documentId, key] of [["self-introduction", "self-introduction"], ["study-plan", "study-plan"], ["topik", "topik:upload"]] as const) {
  test(`36.1 ${documentId} from its review page: a stale step id is STALE, then approved at once`, opts, async () => {
    await rolledBack(async (c) => {
      await c.open(key);
      assert.equal((await block(c, documentId))?.canUpload, true);
      const input = await docUpload(c, documentId, key);
      assert.deepEqual(await m.up.uploadForStudent({ ...input, expectedStepId: randomUUID() }, c.deps), { ok: false, error: "STALE" });
      assert.equal((await m.up.uploadForStudent(input, c.deps)).ok, true);
      assert.equal((await c.stepOf(key)).status, "completed");
      const [staffAttempt] = await c.attempts(key);
      assert.deepEqual([staffAttempt.status, staffAttempt.submittedBy.role], ["approved", "staff"]);
    });
  });
}

test("36.1 TB: without a tb_hospital record the block refuses and the upload is HOSPITAL_REQUIRED; with one it is approved", opts, async () => {
  await rolledBack(async (c) => {
    await c.open("tb-test");
    assert.deepEqual([(await block(c, "tb-test"))?.canUpload, (await block(c, "tb-test"))?.refusal], [false, "HOSPITAL_REQUIRED"]);
    const input = await docUpload(c, "tb-test", "tb-test");
    assert.deepEqual(await m.up.uploadForStudent(input, c.deps), { ok: false, error: "HOSPITAL_REQUIRED" });
    const s = await c.stepOf("tb-test");
    await c.run(c.sql`
      INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id)
      VALUES (${s.id}::uuid, ${s.taskId}::uuid, ${c.journey.id}, 'tb_hospital', NULL, '{"hospitalId":"nine-star"}'::jsonb,
        ${STUDENT}::int, gen_random_uuid())
      RETURNING id`);
    assert.deepEqual([(await block(c, "tb-test"))?.canUpload, (await block(c, "tb-test"))?.refusal], [true, null]);
    assert.equal((await m.up.uploadForStudent(input, c.deps)).ok, true);
    assert.equal((await c.stepOf("tb-test")).status, "completed");
  });
});

test("36.1 staff-added upload step (item-): approved; a duplicate key on two tasks, paper scope or not review: NOT_FOUND and no block", opts, async () => {
  await rolledBack(async (c) => {
    const passport = await c.stepOf("passport-copy:upload");
    const topik = await c.stepOf("topik:upload");
    const add = (taskId: string, key: string, completion: string, config: object) =>
      c.run(c.sql`
        INSERT INTO task_steps (task_id, step_key, sort_order, kind, actor, completion, required, content, config, status)
        VALUES (${taskId}::uuid, ${key}, 90, 'upload', 'student', ${completion}::completion_mode, true,
          '{"title":{"en":"UAT36 letter"}}'::jsonb, ${JSON.stringify(config)}::jsonb, 'current')
        RETURNING id::text`);
    await add(passport.taskId, "uat36-dbtest-letter", "review", { formats: ["pdf"] });
    await c.run(c.sql`
      INSERT INTO task_papers (task_step_id, task_id, paper_code, requirement, config)
      SELECT s.id, s.task_id, 'letter', 'required', '{"title":{"en":"Letter"}}'::jsonb FROM task_steps s
      WHERE s.task_id = ${passport.taskId}::uuid AND s.step_key = 'uat36-dbtest-letter' RETURNING id`);
    const shown = await block(c, "item-uat36-dbtest-letter");
    assert.deepEqual([shown?.canUpload, shown?.formats, shown?.papers], [true, ["pdf"], [{ code: "letter", title: { en: "Letter", mm: "Letter" }, required: true }]]);
    const input = await docUpload(c, "item-uat36-dbtest-letter", "uat36-dbtest-letter");
    assert.equal((await m.up.uploadForStudent(input, c.deps)).ok, true);
    assert.equal((await c.stepOf("uat36-dbtest-letter")).status, "completed");

    await add(passport.taskId, "uat36-dbtest-twice", "review", { formats: ["pdf"] });
    await add(topik.taskId, "uat36-dbtest-twice", "review", { formats: ["pdf"] });
    await add(passport.taskId, "uat36-dbtest-paper", "review", { formats: ["pdf"], reviewScope: "paper" });
    await add(passport.taskId, "uat36-dbtest-send", "submission", { formats: ["pdf"] });
    for (const key of ["uat36-dbtest-twice", "uat36-dbtest-paper", "uat36-dbtest-send"]) {
      assert.equal(await block(c, `item-${key}`), null, key);
      assert.equal(await m.steps.resolveUploadStep(c.run, c.journey.checklistId, `item-${key}`), null, key);
      assert.deepEqual(
        await m.up.uploadForStudent({ ...input, documentId: `item-${key}`, requestId: randomUUID() }, c.deps),
        { ok: false, error: "NOT_FOUND" },
        key,
      );
    }
    for (const documentId of ["bank-balance", "legalized-papers", "embassy-receipt", "item-passport-copy:upload"])
      assert.equal(await block(c, documentId), null, documentId);
  });
});
