import "server-only";
import { z } from "zod";
import {
  reactivateStudentInputSchema,
  studentAccountInputSchema,
  type DeactivateStudentResult,
  type StudentDeactivation,
} from "@/features/students/types/detail";
import { isNotFound as isStreamNotFound } from "./chat-attachments";
import { Prisma } from "./generated/prisma/client";
import { isLockTimeout, prop } from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { retryOnceOnDeadlock } from "./student-active";
import { removeStudentDevices as removeStreamDevices } from "./stream-gateway";

// 16.2: any active staff member deactivates or reactivates a student. One marker for both kinds
// (16.1): "deactivatedById" = the student's own id means deleted by the student; a staff id means
// deactivated by staff. Every change writes one student_account_events row (actor = the caller).

export type StudentAccountAction = "deactivate" | "reactivate";
export type DeactivationKind = StudentDeactivation["kind"];

export class StudentAccountError extends Error {
  constructor(readonly code: "notFound" | "forbidden" | "changed") {
    super(code);
    this.name = "StudentAccountError";
  }
}

const sql = Prisma.sql;
const markerRows = z.array(z.object({ deactivatedById: z.number().int().nullable() }));

/**
 * The locked write. Lock order is the mobile delete's (meetta-v3 server/account/repository.ts) and
 * every guarded staff write's: the student's journeys FOR UPDATE in id order, then the student's
 * users row FOR NO KEY UPDATE, then the caller's row FOR SHARE (a racing 15.2 deactivation of the
 * caller waits, or wins first and the caller is refused).
 *
 * Deactivate: a staff marker already set writes nothing; otherwise (active, or deleted by the
 * student) cancel future bookings (no chat event), set the marker to the caller (overwriting a
 * self-delete), delete every session, write `deactivate`. Reactivate: active writes nothing; a
 * marker of another kind than `expectedKind` (what the page showed) throws changed; otherwise clear
 * the marker and write `reactivate`.
 */
async function writeStudentAccount(
  run: RunSql,
  actorId: number,
  studentId: number,
  action: StudentAccountAction,
  expectedKind: DeactivationKind | undefined,
) {
  await run(sql`SELECT set_config('lock_timeout', '5s', true)`);
  await run(sql`SELECT id FROM student_journeys WHERE student_id = ${studentId}::int ORDER BY id FOR UPDATE`);
  const [student] = markerRows.parse(
    await run(sql`
      SELECT "deactivatedById" FROM users WHERE id = ${studentId}::int AND role = 'student' FOR NO KEY UPDATE`),
  );
  if (!student) throw new StudentAccountError("notFound");
  const caller = await run(sql`
    SELECT id FROM users WHERE id = ${actorId}::int AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL
    FOR SHARE`);
  if (caller.length === 0) throw new StudentAccountError("forbidden");

  const marker = student.deactivatedById;
  if (action === "deactivate") {
    if (marker !== null && marker !== studentId) return false;
    // Both purposes, as the mobile delete. clock_timestamp(), not now(): a booking that started
    // while we waited on locks stays for staff's outcome.
    await run(sql`
      UPDATE booking b SET status = 'cancelled'
      FROM student_journeys j
      WHERE j.id = b.journey_id AND j.student_id = ${studentId}::int
        AND b.purpose IN ('consultation', 'interview_practice')
        AND b.status IN ('scheduled', 'delayed') AND b.starts_at > clock_timestamp()`);
    await run(sql`
      UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${actorId}::int, "updatedAt" = now()
      WHERE id = ${studentId}::int`);
    await run(sql`DELETE FROM sessions WHERE "userId" = ${studentId}::int`);
  } else {
    if (marker === null) return false;
    const kind: DeactivationKind = marker === studentId ? "self" : "staff";
    if (kind !== expectedKind) throw new StudentAccountError("changed");
    await run(sql`
      UPDATE users SET "deactivatedAt" = NULL, "deactivatedById" = NULL, "updatedAt" = now()
      WHERE id = ${studentId}::int`);
  }
  await run(sql`
    INSERT INTO student_account_events (student_id, actor_id, action)
    VALUES (${studentId}::int, ${actorId}::int, ${action})`);
  return true;
}

/**
 * One transaction, rerun once when Postgres rolled it back as a deadlock victim (nothing
 * committed). True when it wrote; false when the student was already in that state. Throws
 * StudentAccountError notFound / forbidden / changed (reactivate with a stale `expectedKind`); a
 * lock timeout (55P03) is rethrown for the action.
 */
export async function setStudentAccountDeactivated(
  actorId: number,
  studentId: number,
  action: StudentAccountAction,
  { transact = dbTransact, expectedKind }: { transact?: Transact; expectedKind?: DeactivationKind } = {},
): Promise<boolean> {
  return retryOnceOnDeadlock(() =>
    transact((run) => writeStudentAccount(run, actorId, studentId, action, expectedKind)),
  );
}

type Deps = {
  /** Redirects (throws) for a signed-out or deactivated caller. */
  requireStaff: () => Promise<{ userId: number }>;
  deactivate: (actorId: number, studentId: number) => Promise<boolean>;
  reactivate: (actorId: number, studentId: number, expectedKind: DeactivationKind) => Promise<boolean>;
  log: (line: string) => void;
  /** After commit, not awaited. Must never undo the change; ensureStudentChannel repairs a miss. */
  chat: {
    studentDeactivated: (studentId: number) => Promise<void>;
    studentReactivated: (studentId: number) => Promise<void>;
  };
};

/** The deactivateStudent or reactivateStudent Server Action's logic, with its collaborators passed in. */
export function studentAccountActionWith(deps: Deps, action: StudentAccountAction) {
  return async (input: unknown): Promise<DeactivateStudentResult> => {
    const staff = await deps.requireStaff();
    const parsed = action === "deactivate" ? parseDeactivate(deps, input) : parseReactivate(deps, input);
    if (!parsed) return { ok: false, error: "invalid" };
    const { studentId, write } = parsed;
    let changed: boolean;
    try {
      changed = await write(staff.userId);
    } catch (error) {
      if (error instanceof StudentAccountError) return { ok: false, error: error.code };
      if (isLockTimeout(error)) return { ok: false, error: "busy" };
      throw error; // Unexpected: Next logs it and sends only a digest.
    }
    // IDs only.
    if (changed) deps.log(`student.${action} actor=${staff.userId} student=${studentId}`);
    // Also when nothing changed: a rerun repairs a freeze or unfreeze that failed.
    const sync = action === "deactivate" ? deps.chat.studentDeactivated : deps.chat.studentReactivated;
    void sync(studentId).catch((error: unknown) =>
      deps.log(`student.${action}_chat_failed student=${studentId} ${errorTag(error)}`),
    );
    return { ok: true };
  };
}

type ParsedWrite = { studentId: number; write: (actorId: number) => Promise<boolean> } | null;

function parseDeactivate(deps: Deps, input: unknown): ParsedWrite {
  const parsed = studentAccountInputSchema.safeParse(input);
  if (!parsed.success) return null;
  const { studentId } = parsed.data;
  return { studentId, write: (actorId) => deps.deactivate(actorId, studentId) };
}

function parseReactivate(deps: Deps, input: unknown): ParsedWrite {
  const parsed = reactivateStudentInputSchema.safeParse(input);
  if (!parsed.success) return null;
  const { studentId, expectedKind } = parsed.data;
  return { studentId, write: (actorId) => deps.reactivate(actorId, studentId, expectedKind) };
}

/** The error's name and code for a log line; never its message, which can hold an email. */
function errorTag(error: unknown): string {
  const name = prop(error, "name");
  const code = prop(error, "code");
  const safe = (value: unknown) =>
    (typeof value === "string" && /^[\w.-]{1,40}$/.test(value)) || typeof value === "number" ? value : "none";
  return `error=${safe(name)} code=${safe(code)}`;
}

type ChatHooks = {
  ensureStudentChannel: (studentId: number) => Promise<unknown>;
  revokeTokens: (userId: number) => Promise<void>;
  /** 19.1: the student's push devices (default: removeStudentDevices). */
  removeDevices?: (studentId: number) => Promise<void>;
};

/**
 * 19.1, after the deactivation committed: removes every Stream push device of the student, then
 * their device_tokens rows. A Stream failure keeps the rows (a rerun of the action retries); a
 * student Stream never saw has no devices.
 */
export async function removeStudentDevices(
  studentId: number,
  { stream = removeStreamDevices, run = runDb }: { stream?: (studentId: number) => Promise<void>; run?: RunSql } = {},
): Promise<void> {
  await stream(studentId).catch((error: unknown) => {
    if (!isStreamNotFound(error)) throw error;
  });
  await run(sql`DELETE FROM device_tokens WHERE user_id = ${studentId}::int`);
}

/**
 * The Stream side. ensureStudentChannel sets the channel's frozen flag from the marker it re-reads,
 * so it both freezes and unfreezes. Deactivate then revokes the student's tokens and (19.1) removes their push devices; a student Stream
 * has never seen (not found) has none to revoke, as in meetta-v3's freezeStudentChat. The revoke
 * runs even if the sync failed; the first real failure is rethrown for the log line.
 */
export function studentAccountChat({ removeDevices = removeStudentDevices, ...hooks }: ChatHooks): Deps["chat"] {
  return {
    async studentDeactivated(studentId) {
      let failure: unknown = null;
      await hooks.ensureStudentChannel(studentId).catch((error: unknown) => (failure = error));
      await hooks.revokeTokens(studentId).catch((error: unknown) => {
        if (!isStreamNotFound(error)) failure ??= error;
      });
      await removeDevices(studentId).catch((error: unknown) => (failure ??= error));
      if (failure !== null) throw failure;
    },
    async studentReactivated(studentId) {
      await hooks.ensureStudentChannel(studentId);
    },
  };
}
