// 10.2 application records on the real database (Neon), inside one transaction that always rolls
// back (no rows remain). Only the named test record UAT student 1240 is used: its locked application
// is opened to the result step inside the transaction. The actions run through the real SQL tx
// (journey lock, 09.0 core, triggers), each in a savepoint like its own transaction.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = {
  skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)",
  concurrency: false,
};

const STUDENT = 1240;

type Mods = {
  db: typeof import("./db").db;
  records: typeof import("./application-records");
  steps: typeof import("./application-steps");
};
let m: Mods;
let staffId: number;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    records: await import("./application-records"),
    steps: await import("./application-steps"),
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

const uuid = () => crypto.randomUUID();

test("result + invoice in one transaction, rollback on a bad file, relock, PLAN_PENDING, certificate opens Visa", opts, async () => {
  await assert.rejects(
    m.db.$transaction(
      async (tx: Tx) => {
        const run = (q: import("./generated/prisma/client").Prisma.Sql) => tx.$queryRaw<unknown[]>(q);
        let n = 0;
        const store: import("./application-records").ApplicationStore = {
          async transact(fn) {
            const sp = `s${n++}`;
            await tx.$executeRawUnsafe(`SAVEPOINT ${sp}`);
            try {
              const out = await fn(m.records.sqlApplicationTx(run));
              await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${sp}`);
              return out;
            } catch (error) {
              await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${sp}`);
              throw error;
            }
          },
        };
        const deps = { getStaff: async () => ({ userId: staffId }), store, now: () => new Date(), log: () => {} };

        const steps = z.array(z.object({ id: z.string(), key: z.string(), status: z.string(), taskId: z.string() })).parse(
          await tx.$queryRaw`
            SELECT s.id::text, s.step_key AS key, s.status::text AS status, t.id::text AS "taskId"
            FROM student_journeys j JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
              JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'university-application'
              JOIN task_steps s ON s.task_id = t.id
            WHERE j.student_id = ${STUDENT}::int AND j.status = 'active'`,
        );
        assert.ok(steps.length > 0, "UAT student 1240 needs an active university-application task");
        const id = (key: string) => steps.find((s) => s.key === key)?.id ?? "";
        const statusOf = async (key: string) =>
          z.array(z.object({ status: z.string() })).parse(
            await tx.$queryRaw`SELECT status::text AS status FROM task_steps WHERE id = ${id(key)}::uuid`,
          )[0].status;
        const done = ["application-introduction", "self-introduction", "study-plan", "application-submit", "school-interview"];
        // The task's own prerequisites (Passport, Photo, papers, TOPIK) are taken as met.
        await tx.$executeRaw`UPDATE tasks SET status = 'current', prerequisites = '[]'::jsonb WHERE id = ${steps[0].taskId}::uuid`;
        await tx.$executeRaw`UPDATE task_steps SET status = 'completed', completed_at = now()
          WHERE id = ANY(${done.map(id)}::uuid[])`;
        await tx.$executeRaw`UPDATE task_steps SET status = 'current' WHERE id = ${id("application-result")}::uuid`;

        const latest = async (key: string, kind: string) => {
          const c = await m.steps.sqlApplicationReader(run).load(STUDENT);
          return c.facts?.records.find((r) => r.stepKey === key && r.kind === kind && r.checklistId)?.id ?? null;
        };
        const INVOICE = { amountMinor: 4_500_000, currency: "KRW", payBy: "2099-01-01" };
        const result = async (outcome: "accepted" | "rejected", over: Record<string, unknown> = {}) =>
          m.records.recordApplicationResult(
            {
              studentId: STUDENT, stepId: id("application-result"), requestId: uuid(),
              expectedLatestId: await latest("application-result", "application_result"),
              outcome, decidedOn: "2026-12-01", ...(outcome === "accepted" ? { invoice: INVOICE } : {}), ...over,
            },
            deps,
          );

        // Not accepted stays current.
        const rejected = await result("rejected", { staffNote: "rolled back" });
        assert.ok(rejected.ok, JSON.stringify(rejected));
        assert.equal(await statusOf("application-result"), "current");

        // Accepted with a file that is no staff upload: FILE_INVALID, and the result row is rolled back too.
        const before = (await m.steps.sqlApplicationReader(run).load(STUDENT)).facts?.records.length;
        assert.deepEqual(await result("accepted", { invoice: { ...INVOICE, fileId: uuid() } }), { ok: false, code: "FILE_INVALID" });
        assert.equal((await m.steps.sqlApplicationReader(run).load(STUDENT)).facts?.records.length, before);
        assert.equal(await statusOf("application-result"), "current");

        // Not accepted → Accepted while a replacement plan is sent: PLAN_PENDING.
        const seeded = await tx.$executeRaw`
          UPDATE student_plans sp SET status = 'sent', version = c.plan_version + 1,
              confirmed_at = NULL, confirmed_by = NULL, confirmation_method = NULL
            FROM student_journeys j JOIN student_checklists c ON c.id = j.active_checklist_id
            WHERE j.student_id = ${STUDENT}::int AND j.status = 'active' AND sp.journey_id = j.id`;
        assert.equal(seeded, 1, "UAT student 1240 needs a plan row");
        assert.deepEqual(await result("accepted"), { ok: false, code: "PLAN_PENDING" });

        // A completed staff upload on acceptance-tuition (uploadable while the result is current).
        const fileId = uuid();
        await tx.$executeRaw`
          INSERT INTO evidence_files (id, journey_id, task_id, task_step_id, storage_key, name, mime_type, size_bytes,
            uploaded_by, completed_at)
          SELECT ${fileId}::uuid, t.journey_id, t.id, ${id("acceptance-tuition")}::uuid,
            ${`students/test/university-application/${fileId}.pdf`}, 'certificate.pdf', 'application/pdf', 1000,
            ${staffId}::int, now()
          FROM tasks t WHERE t.id = ${steps[0].taskId}::uuid`;
        // Accepted (acknowledged): result + invoice with the file, tuition opens.
        const ok = await result("accepted", { acknowledgePendingPlan: true, invoice: { ...INVOICE, fileId } });
        assert.ok(ok.ok, JSON.stringify(ok));
        assert.equal(await statusOf("application-result"), "completed");
        for (const k of ["acceptance-tuition", "tuition-receipt"]) assert.equal(await statusOf(k), "current", k);
        const loaded = await m.steps.sqlApplicationReader(run).load(STUDENT);
        assert.ok(loaded.facts);
        const card = await m.steps.buildApplication(loaded.facts, async () => ({ url: "signed", expiresAt: null }));
        assert.deepEqual(card.records.slice(0, 2).map((r) => r.kind).sort(), ["application_result", "tuition_invoice"]);
        assert.equal(card.records.find((r) => r.kind === "application_result" && r.outcome === "rejected")?.staffNote, "rolled back");
        assert.ok(card.records[0].recordedBy.name.length > 0);

        // Keep file: Change invoice relinks the same file to a second tuition_invoice row.
        const kept = await m.records.changeTuitionInvoice(
          {
            studentId: STUDENT, stepId: id("acceptance-tuition"), requestId: uuid(), ...INVOICE, amountMinor: 4_600_000, fileId,
            expectedLatestId: await latest("acceptance-tuition", "tuition_invoice"),
          },
          deps,
        );
        assert.ok(kept.ok, JSON.stringify(kept));
        const linked = z.array(z.object({ n: z.number() })).parse(
          await tx.$queryRaw`SELECT count(*)::int AS n FROM step_record_files WHERE evidence_file_id = ${fileId}::uuid`,
        )[0].n;
        assert.equal(linked, 2);

        // Accepted → Not accepted: relock.
        assert.ok((await result("rejected")).ok);
        assert.equal(await statusOf("application-result"), "current");
        for (const k of ["acceptance-tuition", "tuition-receipt"]) assert.equal(await statusOf(k), "locked", k);

        // Accepted again, then the certificate with a staff file once the receipt is sent.
        assert.ok((await result("accepted", { acknowledgePendingPlan: true })).ok);
        const certificate = (fileId: string, expectedLatestId: string | null) =>
          m.records.recordAdmissionCertificate(
            { studentId: STUDENT, stepId: id("acceptance-tuition"), requestId: uuid(), expectedLatestId, receivedOn: "2026-12-02", fileId },
            deps,
          );
        assert.deepEqual(await certificate(fileId, null), { ok: false, code: "RECEIPT_MISSING" });
        await tx.$executeRaw`UPDATE task_steps SET status = 'completed', completed_at = now() WHERE id = ${id("tuition-receipt")}::uuid`;
        const cert = await certificate(fileId, null);
        assert.ok(cert.ok, JSON.stringify(cert));
        assert.equal(await statusOf("acceptance-tuition"), "completed");
        const visa = z.array(z.object({ app: z.string(), visa: z.string().nullable() })).parse(
          await tx.$queryRaw`
            SELECT (SELECT status::text FROM tasks WHERE id = ${steps[0].taskId}::uuid) AS app,
              (SELECT t.status::text FROM student_journeys j JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
                JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'visa-application'
               WHERE j.student_id = ${STUDENT}::int AND j.status = 'active') AS visa`,
        )[0];
        assert.equal(visa.app, "completed");
        if (visa.visa !== null) assert.equal(visa.visa, "current");
        const after = await m.steps.sqlApplicationReader(run).load(STUDENT);
        const certRow = after.facts?.records.find((r) => r.kind === "admission_certificate");
        assert.ok(after.facts?.files.some((f) => f.ownerId === certRow?.id && f.id === fileId), "certificate file linked");
        // Change certificate while Visa has nothing: allowed.
        assert.ok((await certificate(fileId, certRow?.id ?? null)).ok);
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 120_000 },
    ),
    Rollback,
  );
});
