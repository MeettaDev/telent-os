// 36.3 staff upload on per-paper steps on real Postgres, each test inside one transaction that always
// rolls back (the evidence tables are append-only: nothing may stay). UAT Student 4 (1868) only; each
// test builds its stage inside the transaction (fresh papers, statuses, records). Run: npm run
// review:db-test (skipped by npm test).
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
  papers: typeof import("./paper-uploads");
  up: typeof import("./long-term-uploads");
  review: typeof import("./evidence-review");
  actions: typeof import("./evidence-review-actions");
  Prisma: typeof import("./generated/prisma/client").Prisma;
  today: typeof import("@/shared/checklist/status").yangonToday;
};
let m: Mods;
before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    papers: await import("./paper-uploads"),
    up: await import("./long-term-uploads"),
    review: await import("./evidence-review"),
    actions: await import("./evidence-review-actions"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
    today: (await import("@/shared/checklist/status")).yangonToday,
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

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function setup(run: RunSql) {
  const sql = m.Prisma.sql;
  const [admin] = await run(sql`
    SELECT id FROM users WHERE id = ${UAT_ADMIN}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL`);
  const staff = z.object({ id: z.number() }).parse(admin);
  const [j] = await run(sql`
    SELECT j.id, j.active_checklist_id::text AS "checklistId" FROM student_journeys j
    WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`);
  const journey = z.object({ id: z.string(), checklistId: z.string() }).parse(j);
  const stepOf = async (key: string) => {
    const [row] = await run(sql`
      SELECT s.id::text, s.task_id::text AS "taskId", s.status::text AS status
      FROM student_checklist_tasks ct JOIN task_steps s ON s.task_id = ct.task_id
      WHERE ct.checklist_id = ${journey.checklistId}::uuid AND s.step_key = ${key}`);
    return z.object({ id: z.string(), taskId: z.string(), status: z.string() }).parse(row);
  };
  const setStep = async (key: string, status: string) =>
    run(sql`UPDATE task_steps SET status = ${status}::workflow_status,
        completed_at = ${status === "completed" ? sql`COALESCE(completed_at, now())` : sql`NULL`}
      WHERE id = ${(await stepOf(key)).id}::uuid RETURNING id`);
  const paperIds = async (key: string) => {
    const rows = await run(sql`SELECT p.paper_code AS code, p.id::text FROM task_papers p WHERE p.task_step_id = ${(await stepOf(key)).id}::uuid`);
    return Object.fromEntries(z.array(z.object({ code: z.string(), id: z.string() })).parse(rows).map((r) => [r.code, r.id]));
  };
  /** Every paper of the step not_required, then fresh papers (no attempts: To do). */
  const freshPapers = async (key: string, add: { code: string; requirement?: string; slots?: string[] }[], keep: string[] = []) => {
    const s = await stepOf(key);
    await run(sql`UPDATE task_papers SET requirement = 'not_required' WHERE task_step_id = ${s.id}::uuid
      AND NOT (paper_code = ANY(${keep}::text[])) RETURNING id`);
    for (const p of add)
      await run(sql`INSERT INTO task_papers (task_id, task_step_id, paper_code, requirement, config)
        VALUES (${s.taskId}::uuid, ${s.id}::uuid, ${p.code}, ${p.requirement ?? "required"}::paper_requirement,
          ${JSON.stringify({ title: { en: p.code }, ...(p.slots ? { slots: p.slots } : {}) })}::jsonb) RETURNING id`);
    return paperIds(key);
  };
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
  /** A student send holding `codes` (one file each), as the mobile send writes it. */
  const studentSend = async (key: string, codes: string[]) => {
    const s = await stepOf(key);
    const ids = await paperIds(key);
    const [ins] = await run(sql`
      INSERT INTO submission (task_id, task_step_id, attempt, acknowledgments, request_id, submitted_by)
      SELECT ${s.taskId}::uuid, ${s.id}::uuid, COALESCE(MAX(attempt), 0) + 1, '[]'::jsonb, ${randomUUID()}::uuid, ${STUDENT}::int
      FROM submission WHERE task_step_id = ${s.id}::uuid RETURNING id::text`);
    const attemptId = z.object({ id: z.string() }).parse(ins).id;
    for (const [i, code] of codes.entries()) {
      const f = await file(key, STUDENT);
      await run(sql`INSERT INTO submission_file (submission_id, task_id, journey_id, evidence_file_id, sort_order)
        VALUES (${attemptId}::uuid, ${s.taskId}::uuid, ${journey.id}, ${f}::uuid, ${i}) RETURNING id`);
      await run(sql`INSERT INTO submission_papers (submission_id, task_step_id, task_id, paper_id)
        VALUES (${attemptId}::uuid, ${s.id}::uuid, ${s.taskId}::uuid, ${ids[code]}::uuid) RETURNING paper_id`);
      await run(sql`INSERT INTO submission_file_paper (submission_file_id, submission_id, task_id, paper_id, side)
        SELECT sf.id, sf.submission_id, sf.task_id, ${ids[code]}::uuid, NULL FROM submission_file sf
        WHERE sf.submission_id = ${attemptId}::uuid AND sf.evidence_file_id = ${f}::uuid RETURNING submission_file_id`);
    }
    return attemptId;
  };
  /** A staff paper review on `attemptId` (next sequence). */
  const decideRow = async (key: string, attemptId: string, code: string, status: string) => {
    const s = await stepOf(key);
    const ids = await paperIds(key);
    const fix = status === "changes_requested";
    await run(sql`INSERT INTO submission_reviews (submission_id, task_step_id, task_id, sequence, status, checks, reasons, feedback, reviewer_id, paper_id)
      SELECT ${attemptId}::uuid, ${s.id}::uuid, ${s.taskId}::uuid, count(*)::int + 1, ${status}::review_status, '{}'::jsonb,
        ${JSON.stringify(fix ? ["other"] : [])}::jsonb, ${fix ? "Please fix" : null},
        ${staff.id}::int, ${ids[code]}::uuid FROM submission_reviews WHERE submission_id = ${attemptId}::uuid RETURNING id`);
  };
  const record = async (key: string, kind: string, outcome: string | null, details: object) => {
    const s = await stepOf(key);
    // Recorded before this transaction's now() (the staff attempt's submitted_at), as in real use.
    await run(sql`INSERT INTO step_records (task_step_id, task_id, journey_id, kind, outcome, details, recorded_by, request_id, recorded_at)
      VALUES (${s.id}::uuid, ${s.taskId}::uuid, ${journey.id}, ${kind}, ${outcome}, ${JSON.stringify(details)}::jsonb,
        ${staff.id}::int, ${randomUUID()}::uuid, now() - interval '1 minute') RETURNING id`);
  };
  /** Submissions and reviews on the step (a refusal writes none). */
  const rowCount = async (key: string) => {
    const [row] = await run(sql`
      SELECT (SELECT count(*)::int FROM submission a WHERE a.task_step_id = s.id) AS a,
        (SELECT count(*)::int FROM submission_reviews r WHERE r.task_step_id = s.id) AS r
      FROM task_steps s WHERE s.id = ${(await stepOf(key)).id}::uuid`);
    return z.object({ a: z.number(), r: z.number() }).parse(row);
  };
  const notes = async () =>
    z.array(z.object({ code: z.string() })).parse(await run(sql`
      SELECT n.event_code AS code FROM notifications n
      WHERE n.student_id = ${STUDENT}::int AND n.audience = 'student' AND n.created_at >= now()`)).map((n) => n.code);
  /** The review page as staff read it (no R2 calls: files are not signed here). */
  const read = async (documentId: "legalized-papers" | "visa-papers" | "bank-balance", stage?: string) => {
    const r2 = () => ({ exists: async () => false, presignGet: async () => ({ url: "", expiresAt: "" }) });
    const body = await m.review.readDocumentReview(STUDENT, documentId, { reader: m.review.sqlReviewReader(run), r2, logError: () => {} }, stage);
    assert.ok(body && body.scope === "paper" && body.step);
    return { papers: new Map(body.step.papers.map((p) => [p.code, p])), step: body.step, body };
  };
  const store = { transact: <T>(fn: (tx: import("./paper-uploads").PaperUploadTx) => Promise<T>) => fn(m.papers.sqlPaperUploadTx(run)) };
  const deps = { getStaff: async () => ({ userId: staff.id }), store, postEvent: async () => "skipped" as const, push: () => {}, log: () => {} };
  const upload = async (documentId: "legalized-papers" | "visa-papers", stepKey: string, paperId: string, files: { id: string; side: "front" | "back" | null }[], over: object = {}) =>
    m.papers.uploadPaperForStudent({
      studentId: STUDENT, documentId, stepKey, paperId, expectedStepId: (await stepOf(stepKey)).id, files, requestId: randomUUID(), ...over,
    }, deps);
  return { run, sql, staff, journey, stepOf, setStep, paperIds, freshPapers, file, studentSend, decideRow, record, rowCount, notes, read, upload, deps, store };
}

const MOFA = "legalized-papers:stage-mofa";
const EMBASSY = "legalized-papers:stage-embassy";

/** MOFA current with fresh To do papers (a slot NRC, two required, one optional); Embassy locked with one To do paper. */
async function legalizedStage(c: Awaited<ReturnType<typeof setup>>) {
  await c.setStep(MOFA, "current");
  await c.setStep(EMBASSY, "locked");
  const ids = await c.freshPapers(MOFA, [{ code: "t-nrc", slots: ["front", "back"] }, { code: "t-a" }, { code: "t-b" }, { code: "t-opt", requirement: "optional" }]);
  await c.freshPapers(EMBASSY, [{ code: "t-x" }]);
  return ids;
}

test("Legalized: a slot paper with front and back is approved with its sides; the stage stays current; the read hides its pill", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await legalizedStage(c);
    const before = await c.read("legalized-papers", MOFA);
    assert.deepEqual(
      [before.papers.get("t-nrc")?.upload?.slots, before.papers.get("t-nrc")?.upload?.minFiles, before.papers.get("t-a")?.upload?.maxFiles],
      [["front", "back"], 2, 3],
    );
    const front = await c.file(MOFA, c.staff.id);
    const back = await c.file(MOFA, c.staff.id);
    const r = await c.upload("legalized-papers", MOFA, ids["t-nrc"], [{ id: front, side: "front" }, { id: back, side: "back" }]);
    assert.ok(r.ok, JSON.stringify(r));
    const sides = await c.run(c.sql`
      SELECT sf.evidence_file_id::text AS f, fp.side FROM submission_file sf JOIN submission_file_paper fp ON fp.submission_file_id = sf.id
      WHERE sf.submission_id = ${r.attemptId}::uuid ORDER BY fp.side`);
    assert.deepEqual(sides, [{ f: back, side: "back" }, { f: front, side: "front" }]);
    const reviews = await c.run(c.sql`SELECT r.status::text, r.paper_id::text AS p, r.notify_student AS n FROM submission_reviews r WHERE r.submission_id = ${r.attemptId}::uuid`);
    assert.deepEqual(reviews, [{ status: "approved", p: ids["t-nrc"], n: true }]);
    assert.equal((await c.stepOf(MOFA)).status, "current");
    assert.deepEqual(await c.notes(), ["review_approved"]);
    const after = await c.read("legalized-papers", MOFA);
    assert.deepEqual([after.papers.get("t-nrc")?.status, after.papers.get("t-nrc")?.upload], ["approved", null]);
    // Another staff upload of the same paper.
    const again = await c.file(MOFA, c.staff.id);
    assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-nrc"], [{ id: again, side: "front" }, { id: await c.file(MOFA, c.staff.id), side: "back" }]),
      { ok: false, error: "PAPER_ALREADY_APPROVED" });
    // issuedOn on a Legalized paper.
    assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-a"], [{ id: again, side: null }], { issuedOn: m.today() }), { ok: false, error: "INVALID" });
    assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-a"], [{ id: again, side: "front" }]), { ok: false, error: "INVALID" }, "side on a non-slot paper");
  });
});

test("Legalized: the last required paper completes the stage and unlocks the next (optional To do doesn't block)", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await legalizedStage(c);
    for (const code of ["t-a", "t-b"]) {
      const r = await c.upload("legalized-papers", MOFA, ids[code], [{ id: await c.file(MOFA, c.staff.id), side: null }]);
      assert.ok(r.ok, JSON.stringify(r));
    }
    assert.equal((await c.stepOf(MOFA)).status, "current", "t-nrc still To do");
    const r = await c.upload("legalized-papers", MOFA, ids["t-nrc"], [
      { id: await c.file(MOFA, c.staff.id), side: "back" }, { id: await c.file(MOFA, c.staff.id), side: "front" },
    ]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await c.stepOf(MOFA)).status, "completed");
    assert.equal((await c.stepOf(EMBASSY)).status, "current");
  });
});

test("Legalized: last To do paper with another Checking → submitted, no unlock; a Checking paper, also one decided Fix on an open send → PAPER_CHECKING, no rows", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await legalizedStage(c);
    const send = await c.studentSend(MOFA, ["t-a", "t-b"]);
    await c.setStep(MOFA, "submitted");
    // Fix on t-b while the send is still open (t-a undecided): still Checking for the student.
    await c.decideRow(MOFA, send, "t-b", "changes_requested");
    const read = await c.read("legalized-papers", MOFA);
    assert.equal(read.papers.get("t-b")?.upload, null);
    const before = await c.rowCount(MOFA);
    const mine = await c.file(MOFA, c.staff.id);
    assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-b"], [{ id: mine, side: null }]), { ok: false, error: "PAPER_CHECKING" });
    assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-a"], [{ id: mine, side: null }]), { ok: false, error: "PAPER_CHECKING" });
    assert.deepEqual(await c.rowCount(MOFA), before, "no rows");
    const r = await c.upload("legalized-papers", MOFA, ids["t-nrc"], [
      { id: await c.file(MOFA, c.staff.id), side: "front" }, { id: await c.file(MOFA, c.staff.id), side: "back" },
    ]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await c.stepOf(MOFA)).status, "submitted");
    assert.equal((await c.stepOf(EMBASSY)).status, "locked");
  });
});

test("Legalized: replay returns the first attempt with no new rows; front/back swapped or another paper → REQUEST_REUSED; FILE_NOT_OWNED; STALE; NOT_FOUND", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await legalizedStage(c);
    const front = await c.file(MOFA, c.staff.id);
    const back = await c.file(MOFA, c.staff.id);
    const stepId = (await c.stepOf(MOFA)).id;
    const input = {
      studentId: STUDENT, documentId: "legalized-papers", stepKey: MOFA, paperId: ids["t-nrc"], expectedStepId: stepId,
      files: [{ id: front, side: "front" }, { id: back, side: "back" }], requestId: randomUUID(),
    };
    const first = await m.papers.uploadPaperForStudent(input, c.deps);
    assert.ok(first.ok);
    const rows = await c.rowCount(MOFA);
    assert.deepEqual(await m.papers.uploadPaperForStudent(input, c.deps), first, "replay");
    assert.deepEqual(await c.rowCount(MOFA), rows, "nothing written twice");
    assert.deepEqual(
      await m.papers.uploadPaperForStudent({ ...input, files: [{ id: front, side: "back" }, { id: back, side: "front" }] }, c.deps),
      { ok: false, error: "REQUEST_REUSED" },
    );
    assert.deepEqual(await m.papers.uploadPaperForStudent({ ...input, paperId: ids["t-a"] }, c.deps), { ok: false, error: "REQUEST_REUSED" });
    // A student draft and another step's staff file.
    const draft = await c.file(MOFA, STUDENT);
    const other = await c.file(EMBASSY, c.staff.id);
    for (const id of [draft, other])
      assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-a"], [{ id, side: null }]), { ok: false, error: "FILE_NOT_OWNED" });
    const mine = await c.file(MOFA, c.staff.id);
    assert.deepEqual(await c.upload("legalized-papers", MOFA, ids["t-a"], [{ id: mine, side: null }], { expectedStepId: randomUUID() }), { ok: false, error: "STALE" });
    assert.deepEqual(await c.upload("legalized-papers", MOFA, randomUUID(), [{ id: mine, side: null }]), { ok: false, error: "NOT_FOUND" });
    assert.deepEqual(await c.upload("legalized-papers", EMBASSY, ids["t-a"], [{ id: mine, side: null }]), { ok: false, error: "STEP_NOT_OPEN" }, "locked stage");
  });
});

/** Visa papers current; only `keep` (plus `form`, `bank-statement`) count. */
async function visaStep(c: Awaited<ReturnType<typeof setup>>, keep: string[] = []) {
  await c.setStep("visa-papers", "current");
  await c.freshPapers("visa-papers", [], ["form", "bank-statement", ...keep]);
  return c.paperIds("visa-papers");
}

test("Visa: a waiting student send → STEP_NOT_OPEN with no rows; a reused paper → PAPER_REUSED", opts, async () => {
  await rolledBack(async (c) => {
    await c.setStep("visa-papers", "current");
    const ids = await c.paperIds("visa-papers");
    const reused = (await c.read("visa-papers")).papers.get("school");
    assert.deepEqual([reused?.status, reused?.reusedFrom?.source, reused?.upload], ["approved", "legalized", null]);
    const mine = await c.file("visa-papers", c.staff.id);
    assert.deepEqual(await c.upload("visa-papers", "visa-papers", ids.school, [{ id: mine, side: null }]), { ok: false, error: "PAPER_REUSED" });
    await c.studentSend("visa-papers", ["form"]);
    const read = await c.read("visa-papers");
    assert.ok([...read.papers.values()].every((p) => p.upload === null), "every pill hidden");
    const before = await c.rowCount("visa-papers");
    assert.deepEqual(await c.upload("visa-papers", "visa-papers", ids["bank-statement"], [{ id: mine, side: null }]), { ok: false, error: "STEP_NOT_OPEN" });
    assert.deepEqual(await c.rowCount("visa-papers"), before);
  });
});

test("Visa: a paper flagged by More documents (reused) is uploadable and derives Approved", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await visaStep(c, ["school"]);
    await c.setStep("visa-papers", "changes_requested");
    await c.record("visa-result", "visa_result", "more_documents", { paperCodes: ["school"], message: "A newer copy" });
    const flagged = (await c.read("visa-papers")).papers.get("school");
    assert.equal(flagged?.status, "changes_requested");
    assert.ok(flagged?.upload);
    const r = await c.upload("visa-papers", "visa-papers", ids.school, [{ id: await c.file("visa-papers", c.staff.id), side: null }]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await c.read("visa-papers")).papers.get("school")?.status, "approved");
  });
});

test("Visa bank: no anchor → EVIDENCE_TOO_OLD; future → ISSUE_DATE_INVALID; stale → EVIDENCE_TOO_OLD; issuedOn elsewhere → INVALID; a fresh renewal is approved with issued_on", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await visaStep(c, ["bank"]);
    const today = m.today();
    const mine = await c.file("visa-papers", c.staff.id);
    const bank = (over: object) => c.upload("visa-papers", "visa-papers", ids.bank, [{ id: mine, side: null }], over);
    assert.equal((await c.read("visa-papers")).papers.get("bank")?.upload, null, "no anchor: no pill");
    assert.deepEqual(await bank({ issuedOn: today }), { ok: false, error: "EVIDENCE_TOO_OLD" }, "no anchor");
    // The embassy 25 days ahead: 1868's bank certificate (2026-12-08) is too old, the window is the last 5 days.
    await c.record("visa-number", "visa_appointment", null, { applicationNumber: "T1", embassyAt: `${addDays(today, 25)}T09:30:00+06:30`, location: { en: "Embassy" } });
    const stale = (await c.read("visa-papers")).papers.get("bank");
    assert.equal(stale?.status, "to_do", "stale renewal");
    assert.deepEqual(stale?.upload?.issueDate, { min: addDays(today, -5), max: today, anchor: { kind: "embassy", date: addDays(today, 25) } });
    assert.deepEqual(await bank({}), { ok: false, error: "ISSUE_DATE_REQUIRED" });
    assert.deepEqual(await bank({ issuedOn: addDays(today, 1) }), { ok: false, error: "ISSUE_DATE_INVALID" });
    assert.deepEqual(await bank({ issuedOn: addDays(today, -6) }), { ok: false, error: "EVIDENCE_TOO_OLD" });
    assert.deepEqual(
      await c.upload("visa-papers", "visa-papers", ids.form, [{ id: mine, side: null }], { issuedOn: today }),
      { ok: false, error: "INVALID" },
    );
    const r = await bank({ issuedOn: today });
    assert.ok(r.ok, JSON.stringify(r));
    const dates = await c.run(c.sql`
      SELECT e.issued_on::text AS d FROM submission_file sf JOIN evidence_files e ON e.id = sf.evidence_file_id WHERE sf.submission_id = ${r.attemptId}::uuid`);
    assert.deepEqual(dates, [{ d: today }]);
    const after = (await c.read("visa-papers")).papers.get("bank");
    assert.deepEqual([after?.status, after?.upload], ["approved", null]);
  });
});

test("Visa: the last required paper completes the step; the staff-approved papers leave the To do list", opts, async () => {
  await rolledBack(async (c) => {
    const ids = await visaStep(c);
    const r1 = await c.upload("visa-papers", "visa-papers", ids.form, [{ id: await c.file("visa-papers", c.staff.id), side: null }]);
    assert.ok(r1.ok, JSON.stringify(r1));
    assert.equal((await c.stepOf("visa-papers")).status, "current");
    const left = [...(await c.read("visa-papers")).papers.values()].filter((p) => p.status === "to_do").map((p) => p.code);
    assert.deepEqual(left, ["bank-statement"]);
    const r2 = await c.upload("visa-papers", "visa-papers", ids["bank-statement"], [{ id: await c.file("visa-papers", c.staff.id), side: null }]);
    assert.ok(r2.ok, JSON.stringify(r2));
    assert.equal((await c.stepOf("visa-papers")).status, "completed");
  });
});

test("N-c: a staff Request fix on a send its own upload replaced is STALE_ATTEMPT, no write", opts, async () => {
  await rolledBack(async (c) => {
    await c.run(c.sql`INSERT INTO bank_balance_reports (journey_id, amount_mmk, owner, reported_by, request_id)
      VALUES (${c.journey.id}, 1000::bigint, 'mine', ${STUDENT}::int, ${randomUUID()}::uuid) RETURNING id`);
    await c.setStep("bank-balance:upload", "current");
    const ids = await c.paperIds("bank-balance:upload");
    const waiting = await c.studentSend("bank-balance:upload", ["bank-certificate", "bank-statement"]);
    await c.setStep("bank-balance:upload", "submitted");
    const files = [
      { fileId: await c.file("bank-balance:upload", c.staff.id), paperId: ids["bank-certificate"] },
      { fileId: await c.file("bank-balance:upload", c.staff.id), paperId: ids["bank-statement"] },
    ];
    const store = { transact: <T>(fn: (tx: import("./long-term-uploads").UploadTx) => Promise<T>) => fn(m.up.sqlUploadTx(c.run)) };
    const up = await m.up.uploadForStudent(
      { studentId: STUDENT, taskKey: "bank-balance", files, issuedOn: m.today(), replaceAttemptId: waiting, requestId: randomUUID() },
      { ...c.deps, store },
    );
    assert.ok(up.ok, JSON.stringify(up));
    const before = await c.rowCount("bank-balance:upload");
    const decideStore = { transact: <T>(fn: (tx: import("./evidence-review-tx").DecideTx) => Promise<T>) => fn(m.actions.sqlDecideTx(c.run)) };
    const fix = await m.actions.decide(
      {
        studentId: STUDENT, submissionId: waiting, paperId: ids["bank-statement"], expectedPaperCount: 0, intent: "decide",
        decision: "changes_requested", reasons: ["other"], feedback: "Again",
      },
      c.staff.id,
      decideStore,
    );
    assert.deepEqual(fix, { ok: false, code: "STALE_ATTEMPT" });
    assert.deepEqual(await c.rowCount("bank-balance:upload"), before, "no write");
  });
});
