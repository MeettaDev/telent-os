// 27.1 real-database checks for the student push read (security B1). Every case runs inside one
// transaction that always rolls back, on staff, students, phones and notifications rows it seeds
// there. No push is sent: the sender is a fake.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import type { Message } from "firebase-admin/messaging";
import { z } from "zod";
import type { RunSql } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  intake: typeof import("./student-intake-actions");
  push: typeof import("./student-push");
  announcements: typeof import("./announcements");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
type Tx = Parameters<Parameters<Mods["db"]["$transaction"]>[0]>[0];
let m: Mods;
before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    intake: await import("./student-intake-actions"),
    push: await import("./student-push"),
    announcements: await import("./announcements"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
const idRows = z.array(z.object({ id: z.union([z.number(), z.bigint(), z.string()]).transform(String) }));

type Ctx = {
  run: RunSql;
  staffId: number;
  student: () => Promise<{ id: number; journeyId: string }>;
  phone: (userId: number, o?: { expired?: boolean; signedOut?: boolean }) => Promise<string>;
  /** A student change_request_declined row by `actorId` under `dedupeKey`; returns its id. */
  row: (studentId: number, journeyId: string, o: { actorId: number; dedupeKey: string; notified?: boolean }) => Promise<string>;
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
        const student = async () => {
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
          return { id, journeyId: journey.id };
        };
        const phone = async (userId: number, o: { expired?: boolean; signedOut?: boolean } = {}) => {
          const sessionId = randomUUID();
          await run(sql`INSERT INTO sessions (id, "expiresAt", token, "updatedAt", "userId")
            VALUES (${sessionId}, (now() AT TIME ZONE 'UTC') + interval '1 day', ${randomUUID()}, now(), ${userId})`);
          const token = `db-test-token-${randomUUID()}`;
          await run(sql`INSERT INTO device_tokens (user_id, session_id, token, platform)
            VALUES (${userId}, ${sessionId}, ${token}, 'android')`);
          if (o.signedOut) await run(sql`UPDATE device_tokens SET session_id = NULL WHERE token = ${token}`);
          if (o.expired)
            await run(sql`UPDATE sessions SET "expiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 hour'
              WHERE id = ${sessionId}`);
          return token;
        };
        const row: Ctx["row"] = async (studentId, journeyId, o) =>
          idRows.parse(
            await run(sql`INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified)
              VALUES (${studentId}, ${o.actorId}, 'student', 'change_request_declined',
                jsonb_build_object('requestId', ${randomUUID()}::text), jsonb_build_object('kind', 'plan', 'id', ${journeyId}::text),
                ${o.dedupeKey}, ${o.notified ?? true}) RETURNING id`),
          )[0].id;
        await fn({ run, staffId, student, phone, row });
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 30_000 },
    ),
    Rollback,
  );
}

test("db: two students holding the same dedupe key: the read finds only the caller's row and that student's phones", opts, () =>
  rolledBack(async ({ run, staffId, student, phone, row }) => {
    const a = await student();
    const b = await student();
    const key = `cr-${randomUUID()}-declined`;
    const rowA = await row(a.id, a.journeyId, { actorId: staffId, dedupeKey: key });
    const rowB = await row(b.id, b.journeyId, { actorId: staffId, dedupeKey: key });
    const tokenA = await phone(a.id);
    const tokenB = await phone(b.id);
    await phone(a.id, { expired: true });
    await phone(a.id, { signedOut: true });

    const read = (p: { studentId: number; notificationId: string; actorId: number }) => m.push.readStudentPush(run, p);
    const found = await read({ studentId: a.id, notificationId: rowA, actorId: staffId });
    assert.ok(found);
    assert.equal(found.eventCode, "change_request_declined");
    assert.deepEqual(found.tokens, [tokenA]);
    assert.deepEqual(z.object({ kind: z.string(), id: z.string() }).parse(found.target), { kind: "plan", id: a.journeyId });
    // Another student's id with A's row, A's id with B's row, or another actor: nothing.
    assert.equal(await read({ studentId: b.id, notificationId: rowA, actorId: staffId }), null);
    assert.equal(await read({ studentId: a.id, notificationId: rowB, actorId: staffId }), null);
    assert.equal(await read({ studentId: a.id, notificationId: rowA, actorId: staffId + 1 }), null);
    assert.deepEqual((await read({ studentId: b.id, notificationId: rowB, actorId: staffId }))?.tokens, [tokenB]);

    // End to end with a fake sender: only A's phone, and a dead token is deleted after the send.
    const batches: Message[][] = [];
    const store = m.announcements.createAnnouncementStore((f) => f(run), run);
    await m.push.createStudentPush({
      read: (p) => m.push.readStudentPush(run, p),
      sender: () => async (messages) => {
        batches.push(messages);
        return { responses: messages.map(() => ({ success: false, error: { code: "messaging/registration-token-not-registered" } })) };
      },
      removeGoneTokens: (tokens) => store.removeGoneTokens(tokens),
      log: () => {},
    })({ studentId: a.id, notificationId: rowA, actorId: staffId });
    assert.deepEqual(batches.map((b) => b.map((x) => ("token" in x ? x.token : null))), [[tokenA]]);
    assert.equal(batches[0][0].data?.body, "Your plan change request was declined");
    const sql = m.Prisma.sql;
    assert.deepEqual(await run(sql`SELECT 1 FROM device_tokens WHERE token = ${tokenA}`), []);
    assert.equal((await run(sql`SELECT 1 FROM device_tokens WHERE token = ${tokenB}`)).length, 1);
  }));

test("db: not notified, Task updates off, a deactivated student: nothing to send; no phone: no tokens", opts, () =>
  rolledBack(async ({ run, staffId, student, phone, row }) => {
    const sql = m.Prisma.sql;
    const read = (studentId: number, notificationId: string) =>
      m.push.readStudentPush(run, { studentId, notificationId, actorId: staffId });
    const s = await student();
    const quiet = await row(s.id, s.journeyId, { actorId: staffId, dedupeKey: `cr-${randomUUID()}-declined`, notified: false });
    const loud = await row(s.id, s.journeyId, { actorId: staffId, dedupeKey: `cr-${randomUUID()}-declined` });
    assert.equal(await read(s.id, quiet), null);
    // No phone yet: found, no tokens.
    assert.deepEqual((await read(s.id, loud))?.tokens, []);
    await phone(s.id);
    assert.equal((await read(s.id, loud))?.tokens.length, 1);
    // A preferences row with Task updates on still sends; off sends nothing.
    await run(sql`INSERT INTO user_preferences (user_id, notify_tasks) VALUES (${s.id}, true)`);
    assert.ok(await read(s.id, loud));
    await run(sql`UPDATE user_preferences SET notify_tasks = false WHERE user_id = ${s.id}`);
    assert.equal(await read(s.id, loud), null);
    await run(sql`UPDATE user_preferences SET notify_tasks = true WHERE user_id = ${s.id}`);
    await run(sql`UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${staffId} WHERE id = ${s.id}`);
    assert.equal(await read(s.id, loud), null);
  }));
