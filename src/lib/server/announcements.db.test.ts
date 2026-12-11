// 22.1 real-database checks for the announcement store. Every case runs inside one transaction that
// always rolls back, on staff, students, sessions and tokens it seeds there; sends reach only the
// students the case created (the store's test-only filter). No push is sent.
// Run: npm run review:db-test (skipped by npm test).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { z } from "zod";
import type { RunSql, Transact } from "./sql";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1 (npm run review:db-test)", concurrency: false };

type Mods = {
  db: typeof import("./db").db;
  announcements: typeof import("./announcements");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    announcements: await import("./announcements"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
});

class Rollback extends Error {}
const idRows = z.array(z.object({ id: z.union([z.number(), z.string()]).transform(String) }));

type Ctx = {
  run: RunSql;
  /** The store, sending only to the students this case created so far. */
  store: () => ReturnType<Mods["announcements"]["createAnnouncementStore"]>;
  /** A user; `deactivatedBy` (a staff id) makes it deactivated. */
  user: (role: "admin" | "student", deactivatedBy?: number) => Promise<number>;
  phone: (userId: number, opts?: { expired?: boolean; signedOut?: boolean }) => Promise<string>;
};

async function rolledBack(fn: (ctx: Ctx) => Promise<void>) {
  const sql = m.Prisma.sql;
  await assert.rejects(
    m.db.$transaction(
      async (tx) => {
        const run: RunSql = (query) => tx.$queryRaw<unknown[]>(query);
        const transact: Transact = (inner) => inner(run);
        const students: number[] = [];
        const user = async (role: "admin" | "student", deactivatedBy?: number) => {
          const id = Number(
            idRows.parse(
              await run(sql`INSERT INTO users (name, email, role, "emailVerified", "deactivatedAt", "deactivatedById")
                VALUES ('DB test', ${`db-test-${randomUUID()}@meetta.test`}, ${role}::account_role, false,
                  ${deactivatedBy ? new Date() : null}::timestamptz, ${deactivatedBy ?? null}::int)
                RETURNING id`),
            )[0].id,
          );
          if (role === "student") students.push(id);
          return id;
        };
        const phone = async (userId: number, o: { expired?: boolean; signedOut?: boolean } = {}) => {
          const sessionId = randomUUID();
          await run(sql`INSERT INTO sessions (id, "expiresAt", token, "updatedAt", "userId")
            VALUES (${sessionId}, (now() AT TIME ZONE 'UTC') + interval '1 day', ${randomUUID()}, now(), ${userId})`);
          const token = `db-test-token-${randomUUID()}`;
          await run(sql`INSERT INTO device_tokens (user_id, session_id, token, platform)
            VALUES (${userId}, ${sessionId}, ${token}, 'android')`);
          // The writer trigger wants a live session on insert; these states come after.
          if (o.signedOut) await run(sql`UPDATE device_tokens SET session_id = NULL WHERE token = ${token}`);
          if (o.expired)
            await run(sql`UPDATE sessions SET "expiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 hour'
              WHERE id = ${sessionId}`);
          return token;
        };
        const store = () =>
          m.announcements.createAnnouncementStore(transact, run, { testOnlyStudents: [...students] });
        await fn({ run, store, user, phone });
        throw new Rollback();
      },
      { timeout: 30_000, maxWait: 10_000 },
    ),
    Rollback,
  );
}

const text = { title: "DB test announcement", body: "Line one\n\nLine two" };

test("a send: one row per active student (none for a deactivated one), recipients set, replay rules", opts, () =>
  rolledBack(async ({ run, store, user }) => {
    const sql = m.Prisma.sql;
    const [admin, other] = [await user("admin"), await user("admin")];
    const [active, gone] = [await user("student"), await user("student", admin)];
    const requestKey = randomUUID();
    const sent = await store().commit({ staffId: admin, requestKey, ...text });
    assert.equal(sent.kind, "new");
    if (sent.kind !== "new") return;
    // Only the active one of the two students created here.
    assert.equal(sent.recipients, 1);
    const rows = z
      .array(z.object({ student_id: z.number(), payload: z.unknown(), target: z.unknown(), notified: z.boolean() }))
      .parse(
        await run(sql`SELECT student_id, payload, target, notified FROM notifications
          WHERE dedupe_key = ${`announcement-${sent.id}`} AND student_id IN (${active}, ${gone})`),
      );
    assert.deepEqual(rows, [
      {
        student_id: active,
        payload: { announcementId: Number(sent.id) },
        target: { kind: "announcement", id: sent.id },
        notified: true,
      },
    ]);
    assert.deepEqual(await store().commit({ staffId: admin, requestKey, ...text }), {
      kind: "replay",
      id: sent.id,
      recipients: 1,
      phonesTargeted: null,
      phonesReached: null,
    });
    assert.deepEqual(await store().commit({ staffId: admin, requestKey, ...text, body: "changed" }), {
      kind: "changed",
      id: sent.id,
    });
    assert.deepEqual(await store().commit({ staffId: other, requestKey, ...text }), { kind: "foreign" });
    // The lost-ack lookup: the key's row for its own sender only.
    assert.deepEqual(await store().lookup({ staffId: admin, requestKey }), {
      id: sent.id,
      sentBy: admin,
      ...text,
      recipients: 1,
      phonesTargeted: null,
      phonesReached: null,
    });
    assert.equal(await store().lookup({ staffId: other, requestKey }), null);
    const list = await m.announcements.listAnnouncements({ page: 1 }, run);
    assert.equal(list.items[0].id, sent.id);
    assert.equal(list.items[0].status, "sending");
  }),
);

test("tokens: signed-in, unexpired phones of recipients with the switch on, each with its own row", opts, () =>
  rolledBack(async ({ run, store, user, phone }) => {
    const sql = m.Prisma.sql;
    const admin = await user("admin");
    const [a, b, off] = [await user("student"), await user("student"), await user("student")];
    const tokenA = await phone(a);
    await phone(a, { expired: true });
    await phone(b, { signedOut: true });
    await phone(off);
    await run(sql`INSERT INTO user_preferences (user_id, notify_announcements) VALUES (${off}, false)`);
    const sent = await store().commit({ staffId: admin, requestKey: randomUUID(), ...text });
    assert.equal(sent.kind, "new");
    if (sent.kind !== "new") return;
    const mine = await store().pushTargets(sent.id);
    const [row] = idRows.parse(
      await run(sql`SELECT id::text AS id FROM notifications WHERE student_id = ${a} AND dedupe_key = ${`announcement-${sent.id}`}`),
    );
    assert.deepEqual(mine, [{ token: tokenA, studentId: a, notificationId: row.id }]);
    assert.equal(await store().finish({ id: sent.id, targeted: 1, reached: 0 }), true);
    assert.equal(await store().finish({ id: sent.id, targeted: 1, reached: 1 }), false);
    const list = await m.announcements.listAnnouncements({ page: 1 }, run);
    assert.equal(list.items[0].status, "done");
    assert.equal(list.items[0].phonesTargeted, 1);
  }),
);

test("a student or deactivated staff as sender: the trigger refuses, the transaction would roll back", opts, async () => {
  for (const sender of ["student", "deactivated"] as const)
    await rolledBack(async ({ store, user }) => {
      const id = sender === "student" ? await user("student") : await user("admin", await user("admin"));
      await assert.rejects(store().commit({ staffId: id, requestKey: randomUUID(), ...text }), /not active staff/);
    });
});
