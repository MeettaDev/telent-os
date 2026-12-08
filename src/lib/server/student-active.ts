import "server-only";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";
import { isDeadlock } from "./pg-errors";
import type { RunSql } from "./sql";
import { StudentDeactivatedError } from "./student-deactivated";

export * from "./student-deactivated";

// 16.1: staff writes refuse a deactivated student (deleted by themselves, or deactivated by staff).
// Lock order is the mobile delete's: the student's journeys first (FOR UPDATE, the delete's own
// strength), then the users row. The users row is read FOR SHARE (FOR NO KEY UPDATE for a write that
// then updates it), so a held delete makes the write wait and then see the marker.

const sql = Prisma.sql;

/** "update": the write then updates the users row itself, so it takes that lock up front (no upgrade). */
type UsersLock = { usersLock?: "share" | "update" };

/**
 * Run after the write's journey lock (or first, for a write with none). Throws
 * StudentDeactivatedError when the student carries the marker; a missing row passes, so each write
 * keeps its own not-found answer.
 */
export async function assertStudentActive(run: RunSql, studentId: number, options: UsersLock = {}): Promise<void> {
  const lock = options.usersLock === "update" ? sql`FOR NO KEY UPDATE` : sql`FOR SHARE`;
  const [row] = await run(sql`
    SELECT "deactivatedAt" IS NOT NULL AS deactivated FROM users WHERE id = ${studentId}::int ${lock}`);
  if (row && Reflect.get(Object(row), "deactivated") === true) throw new StudentDeactivatedError();
}

/** assertStudentActive for the student of journey `journeyId`, after the write's lock on that journey. */
export async function assertJourneyStudentActive(run: RunSql, journeyId: string): Promise<void> {
  const [row] = await run(sql`
    SELECT u."deactivatedAt" IS NOT NULL AS deactivated
    FROM student_journeys j JOIN users u ON u.id = j.student_id
    WHERE j.id = ${journeyId} FOR SHARE OF u`);
  if (row && Reflect.get(Object(row), "deactivated") === true) throw new StudentDeactivatedError();
}

/** For a write with no journey lock of its own: the student's active journeys, then the users check. */
export async function lockStudentThenCheck(run: RunSql, studentId: number, options: UsersLock = {}): Promise<void> {
  await run(sql`
    SELECT id FROM student_journeys WHERE student_id = ${studentId}::int AND status = 'active'
    ORDER BY id FOR UPDATE`);
  await assertStudentActive(run, studentId, options);
}

/**
 * Reruns `fn` once when Postgres picked it as a deadlock victim (40P01: rolled back whole). A guarded
 * write meeting a staff deactivation (15.2) that clears the owner of the journey it holds is one.
 */
export async function retryOnceOnDeadlock<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isDeadlock(error)) throw error;
    return fn();
  }
}

type Client = Pick<typeof db, "$queryRaw">;

/**
 * Runs a one-statement store write behind lockStudentThenCheck, in one transaction: its own on
 * `db` (rerun once on a deadlock), else the caller's (db tests pass a rolled-back transaction client).
 */
export async function guardedWrite<T>(
  client: Client,
  studentId: number,
  write: (client: Client) => Promise<T>,
  options: UsersLock = {},
): Promise<T> {
  if (client === db) {
    return retryOnceOnDeadlock(() =>
      db.$transaction(
        async (tx) => {
          await lockStudentThenCheck((query) => tx.$queryRaw<unknown[]>(query), studentId, options);
          return write(tx);
        },
        { maxWait: 10_000, timeout: 20_000 },
      ),
    );
  }
  await lockStudentThenCheck((query) => client.$queryRaw<unknown[]>(query), studentId, options);
  return write(client);
}
