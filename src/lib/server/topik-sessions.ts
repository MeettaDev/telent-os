import "server-only";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import {
  deleteTopikSessionInputSchema,
  recordTopikResultInputSchema,
  recordTopikStudentInputSchema,
  retireTopikSessionInputSchema,
  topikSessionFormSchema,
  topikSessionRowSchema,
  updateTopikSessionInputSchema,
  type DeleteTopikSessionInput,
  type RecordTopikResultInput,
  type RecordTopikStudentInput,
  type TopikActionResult,
  type TopikStudentList,
  type TopikStudentResult,
  type TopikStudentRow,
  type TopikStudentSearch,
  type TopikSessionFields,
  type TopikSessionForm,
  type TopikSessionIdInput,
  type TopikSessionRow,
  type UpdateTopikSessionInput,
} from "@/features/topik-calendar/schema";
import { topikScoreOutcome } from "@/shared/checklist/status";
import { topikScoreDetailsSchema, topikTarget } from "@/shared/goals/targets";
import type { WorkflowStatus } from "./checklist-status";
import { stageSchema } from "@/features/task-templates/schemas";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation, prop } from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { staffJson } from "./staff-json";
import { recordInTx, sqlStepRecordTx, type JourneyStage, type RecordCode, type RecordRow, type StepRecordTx } from "./step-records";
import { like } from "./students";
import { assertStudentActive, isStudentDeactivated } from "./student-active";
import { currentRegistrations } from "./topik-current-registrations";
import { sqlUploadTx } from "./long-term-uploads";
import { insertStaffSent, staffSentRow, type SendTx } from "./send-for-student";
import { uploadFileRules } from "./staff-upload-steps";
import { afterPush, storedForPush, type StudentPush } from "./student-push";

// TOPIK calendar (09.1, feature doc 09 "09.1 TOPIK calendar page"): staff add, edit, retire and
// restore topik_sessions. Every staff member edits (area 17 rule). 09.5: delete only a session no
// registration ever named (the trigger refuses the rest with 23001).

const sql = Prisma.sql;

/** lock_not_available (55P03), from a plain driver or the Prisma adapter cause. */
const isLockTimeout = (error: unknown) =>
  prop(error, "code") === "55P03" ||
  prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalCode") === "55P03";

type UpdateCode = "ok" | "NOT_FOUND" | "STALE_VERSION" | "DUPLICATE_TEST_DATE" | "DATES_LOCKED";
type RemoveCode = "ok" | "NOT_FOUND" | "STALE_VERSION" | "IN_USE" | "STALE";

/** restrict_violation (23001): the no-delete trigger refused (a registration names the session). */
const isRestrictViolation = (error: unknown) =>
  prop(error, "code") === "23001" ||
  prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalCode") === "23001";

export type TopikSessionStore = {
  list(includeRetired: boolean): Promise<TopikSessionRow[]>;
  create(fields: TopikSessionFields, userId: number): Promise<{ id: string } | "DUPLICATE_TEST_DATE">;
  update(input: {
    id: string;
    expectedVersion: number;
    fields: TopikSessionFields;
    userId: number;
  }): Promise<UpdateCode>;
  /** A retired session stays retired: "ok" without a write. */
  retire(id: string, userId: number): Promise<"ok" | "NOT_FOUND">;
  /** An active session stays active: "ok" without a write. */
  restore(id: string, userId: number): Promise<"ok" | "NOT_FOUND" | "DUPLICATE_TEST_DATE">;
  /** 09.5: removes a session no registration ever named. */
  remove(id: string, expectedVersion: number): Promise<RemoveCode>;
};

// --- SQL ----------------------------------------------------------------------------------------

const TODAY = sql`(now() AT TIME ZONE 'Asia/Yangon')::date`;
const date = (column: string) => sql`to_char(${Prisma.raw(column)}, 'YYYY-MM-DD')`;
/** Any topik_registration ever named this session (`s`). */
const everChosen = sql`EXISTS (SELECT 1 FROM step_records r
  WHERE r.kind = 'topik_registration' AND r.details->>'sessionId' = s.id::text)`;

export { currentRegistrations };

/**
 * The list: picked-by counts the current-cycle registrations naming the session
 * (currentRegistrations). Upcoming first (test date ascending), then past (descending).
 */
export const listSql = (includeRetired: boolean) => sql`
  WITH ${currentRegistrations},
  picked AS (
    -- 16.1: a deactivated student is not counted.
    SELECT x.session_id, count(*)::int AS n FROM current_registration x
      JOIN student_journeys j ON j.id = x.journey_id JOIN users u ON u.id = j.student_id
    WHERE u."deactivatedAt" IS NULL GROUP BY x.session_id
  )
  SELECT s.id::text, s.label,
    ${date("s.registration_closes_on")} AS "registrationClosesOn",
    ${date("s.test_date")} AS "testDate",
    ${date("s.score_release_on")} AS "scoreReleaseOn",
    s.version,
    CASE WHEN s.retired_at IS NOT NULL THEN 'retired'
      WHEN s.test_date < ${TODAY} THEN 'past' ELSE 'upcoming' END AS status,
    COALESCE(p.n, 0) AS "pickedBy",
    ${everChosen} AS "datesLocked"
  FROM topik_sessions s LEFT JOIN picked p ON p.session_id = s.id::text
  ${includeRetired ? sql`` : sql`WHERE s.retired_at IS NULL`}
  ORDER BY s.test_date < ${TODAY},
    CASE WHEN s.test_date >= ${TODAY} THEN s.test_date END ASC,
    s.test_date DESC, s.created_at, s.id`;

/** The same SQL as the pool store, on the given seams (the DB test passes its rolled-back ones). */
export function sqlTopikSessionStore(run: RunSql, transact: Transact): TopikSessionStore {
  const exists = async (id: string) =>
    (await run(sql`SELECT 1 FROM topik_sessions WHERE id = ${id}::uuid`)).length > 0;

  return {
    async list(includeRetired) {
      return z.array(topikSessionRowSchema).parse(await run(listSql(includeRetired)));
    },

    async create(f, userId) {
      try {
        const [row] = await run(sql`
          INSERT INTO topik_sessions (label, registration_closes_on, test_date, score_release_on, created_by)
          VALUES (${f.label}, ${f.registrationClosesOn}::date, ${f.testDate}::date, ${f.scoreReleaseOn}::date,
            ${userId}::int)
          RETURNING id::text`);
        return z.object({ id: z.string() }).parse(row);
      } catch (error) {
        if (isUniqueViolation(error)) return "DUPLICATE_TEST_DATE";
        throw error;
      }
    },

    async update({ id, expectedVersion, fields: f, userId }) {
      try {
        return await transact(async (tx) => {
          // The lock first: a student's registration send holds this row FOR SHARE (09.0), so a
          // pick and an edit never both win.
          await tx(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
          const [row] = await tx(sql`SELECT version FROM topik_sessions WHERE id = ${id}::uuid FOR UPDATE`);
          if (!row) return "NOT_FOUND";
          const { version } = z.object({ version: z.number().int() }).parse(row);
          // Its own statement after the lock: at READ COMMITTED it sees a registration committed by
          // the send we waited on (one statement would read step_records from before the wait).
          const [chosen] = await tx(sql`SELECT ${everChosen} AS chosen FROM topik_sessions s WHERE s.id = ${id}::uuid`);
          if (z.object({ chosen: z.boolean() }).parse(chosen).chosen) return "DATES_LOCKED";
          if (version !== expectedVersion) return "STALE_VERSION";
          await tx(sql`
            UPDATE topik_sessions SET label = ${f.label},
              registration_closes_on = ${f.registrationClosesOn}::date, test_date = ${f.testDate}::date,
              score_release_on = ${f.scoreReleaseOn}::date, version = version + 1,
              updated_by = ${userId}::int, updated_at = now()
            WHERE id = ${id}::uuid RETURNING id`);
          return "ok";
        });
      } catch (error) {
        if (isUniqueViolation(error)) return "DUPLICATE_TEST_DATE";
        // lock_timeout ran out behind another writer: the row is changing, so reload and retry.
        if (isLockTimeout(error)) return "STALE_VERSION";
        throw error;
      }
    },

    async retire(id, userId) {
      const changed = await run(sql`
        UPDATE topik_sessions SET retired_at = now(), retired_by = ${userId}::int, version = version + 1
        WHERE id = ${id}::uuid AND retired_at IS NULL RETURNING id`);
      if (changed.length > 0) return "ok";
      return (await exists(id)) ? "ok" : "NOT_FOUND";
    },

    async restore(id, userId) {
      try {
        const changed = await run(sql`
          UPDATE topik_sessions SET retired_at = NULL, retired_by = NULL, version = version + 1,
            updated_by = ${userId}::int, updated_at = now()
          WHERE id = ${id}::uuid AND retired_at IS NOT NULL RETURNING id`);
        if (changed.length > 0) return "ok";
      } catch (error) {
        if (isUniqueViolation(error)) return "DUPLICATE_TEST_DATE";
        throw error;
      }
      return (await exists(id)) ? "ok" : "NOT_FOUND";
    },

    async remove(id, expectedVersion) {
      try {
        return await transact(async (tx) => {
          // A registration send holds the row FOR SHARE (09.0, 09.4): the delete waits for it.
          await tx(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
          const [row] = await tx(sql`SELECT version FROM topik_sessions WHERE id = ${id}::uuid FOR UPDATE`);
          if (!row) return "NOT_FOUND";
          const { version } = z.object({ version: z.number().int() }).parse(row);
          // Its own statement after the lock, as in update: sees a registration committed while we waited.
          const [chosen] = await tx(sql`SELECT ${everChosen} AS chosen FROM topik_sessions s WHERE s.id = ${id}::uuid`);
          if (z.object({ chosen: z.boolean() }).parse(chosen).chosen) return "IN_USE";
          if (version !== expectedVersion) return "STALE_VERSION";
          await tx(sql`DELETE FROM topik_sessions WHERE id = ${id}::uuid RETURNING id`);
          return "ok";
        });
      } catch (error) {
        if (isRestrictViolation(error)) return "IN_USE";
        if (isLockTimeout(error)) return "STALE";
        throw error;
      }
    },
  };
}

export const dbTopikSessionStore = sqlTopikSessionStore(runDb, dbTransact);

// --- route ----------------------------------------------------------------------------------------

/** GET /api/topik-sessions[?retired=1]: staff only (401 JSON), no-store, `{ rows }`. */
export function topikSessionsResponse(
  params: URLSearchParams,
  deps: {
    getStaff: () => Promise<{ userId: number } | null>;
    list: (includeRetired: boolean) => Promise<TopikSessionRow[]>;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, async () => ({ rows: await deps.list(params.get("retired") === "1") }));
}

// --- actions --------------------------------------------------------------------------------------

export function createTopikSessionActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: TopikSessionStore;
  log: (line: string) => void;
}) {
  const result = (code: UpdateCode | RemoveCode): TopikActionResult =>
    code === "ok" ? { ok: true } : { ok: false, error: code };

  async function setRetired(input: TopikSessionIdInput, retired: boolean): Promise<TopikActionResult> {
    const { userId } = await deps.requireStaff();
    const parsed = retireTopikSessionInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "INVALID" };
    const { id } = parsed.data;
    const code = retired ? await deps.store.retire(id, userId) : await deps.store.restore(id, userId);
    if (code === "ok") deps.log(`topik_session.${retired ? "retire" : "restore"} actor=${userId} session=${id}`);
    return result(code);
  }

  return {
    async createTopikSession(input: TopikSessionForm): Promise<TopikActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = topikSessionFormSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const saved = await deps.store.create(parsed.data, userId);
      if (typeof saved === "string") return { ok: false, error: saved };
      deps.log(`topik_session.create actor=${userId} session=${saved.id}`);
      return { ok: true };
    },

    async updateTopikSession(input: UpdateTopikSessionInput): Promise<TopikActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = updateTopikSessionInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const code = await deps.store.update({ ...parsed.data, userId });
      if (code === "ok") deps.log(`topik_session.update actor=${userId} session=${parsed.data.id}`);
      return result(code);
    },

    async deleteTopikSession(input: DeleteTopikSessionInput): Promise<TopikActionResult> {
      const { userId } = await deps.requireStaff();
      const parsed = deleteTopikSessionInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const { id, expectedVersion } = parsed.data;
      const code = await deps.store.remove(id, expectedVersion);
      if (code === "ok") deps.log(`topik_session.delete actor=${userId} session=${id}`);
      return result(code);
    },

    retireTopikSession: (input: TopikSessionIdInput) => setRetired(input, true),
    restoreTopikSession: (input: TopikSessionIdInput) => setRetired(input, false),
  };
}

export type TopikSessionActions = ReturnType<typeof createTopikSessionActions>;

// --- 09.4 staff TOPIK writes -----------------------------------------------------------------------
// Record student / Enter result (feature doc 09 "09.4 Staff TOPIK roster and results"). The journey
// and steps come from studentId under the journey FOR UPDATE lock, the session is read FOR SHARE
// after it (lock order journey → session, as the student send), every rule is checked from rows read
// after the locks, and each record goes through the 09.0 core (recordInTx) with a fixed kind, so it
// settles before the next one (Score is open when topik_score is written).

export type TopikStepRow = {
  id: string; key: string; status: WorkflowStatus;
  /** 36.2: topik:register's config (the slip's file rules); other steps leave it out. */
  config?: unknown;
};
export type LockedTopikSession = {
  id: string;
  label: string | null;
  testDate: string;
  scoreReleaseOn: string;
  retired: boolean;
};

export type TopikStaffTx = StepRecordTx & {
  /**
   * Locks the student's active journey FOR UPDATE; null without one or without an active checklist.
   * Throws StudentDeactivatedError for a deactivated student (16.1).
   */
  lockStudentJourney(studentId: number): Promise<(JourneyStage & { journeyId: string; activeChecklistId: string }) | null>;
  /** The TOPIK task's steps on the checklist. */
  topikSteps(checklistId: string): Promise<TopikStepRow[]>;
  /** The journey's TOPIK (and 28.2 staff-entry) records written with this requestId. */
  requestRecords(
    journeyId: string,
    requestId: string,
  ): Promise<{ stepKey: string; kind: string; details: Record<string, unknown>; recordedBy: number }[]>;
  /** The session row, read FOR SHARE (a racing date edit waits, then DATES_LOCKED). */
  sessionForShare(id: string): Promise<LockedTopikSession | null>;
};
/** 36.2: Record student's transaction also writes the optional slip (files, attempt, staff_sent). */
export type TopikStudentTx = TopikStaffTx &
  Pick<SendTx, "lockFiles" | "insertAttempt" | "attemptByRequest" | "notifySent" | "sentNotification">;
export type TopikStaffStore = { transact<T>(fn: (tx: TopikStudentTx) => Promise<T>): Promise<T> };

const TOPIK_STEP_KEYS = ["topik:study", "topik:register", "topik:test", "topik:score", "topik:upload"] as const;
type TopikSteps = Record<"study" | "register" | "test" | "score" | "upload", TopikStepRow>;

class Refused extends Error {
  constructor(readonly result: TopikStudentResult) {
    super("refused");
  }
}
/** A core refusal mid-chain (the rules above should have caught it); the transaction rolls back. */
const coreError = (code: RecordCode): TopikStudentResult => {
  const passed = ["NOT_FOUND", "STALE", "STEP_NOT_OPEN", "REQUEST_REUSED"] as const;
  const known = passed.find((c) => c === code);
  return { ok: false, error: known ?? "INVALID" };
};

const sessionIdOf = (row: RecordRow | null) => {
  const id = z.object({ sessionId: z.uuid() }).safeParse(row?.details);
  return id.success ? id.data.sessionId : null;
};
const levelOf = (row: RecordRow | null) => {
  const d = topikScoreDetailsSchema.safeParse(row?.details);
  return d.success ? d.data.level : null;
};
const scoreDetails = (level: number, totalScore: number | null) =>
  totalScore === null ? { level } : { level, totalScore };

/** The current cycle: records newer than the latest topik_retake (mobile GET /api/topik rule). */
export async function cycleOf(tx: Pick<StepRecordTx, "latestRecord">, journeyId: string) {
  const at = (row: RecordRow | null) => (row ? Date.parse(row.recordedAt) : 0);
  const retakes = await Promise.all(
    ["topik:test", "topik:score", "topik:upload"].map((key) => tx.latestRecord(journeyId, key, "topik_retake")),
  );
  const retakeAt = Math.max(0, ...retakes.map(at));
  const inCycle = (row: RecordRow | null) => (row && at(row) > retakeAt ? row : null);
  const [registration, score, held] = await Promise.all([
    tx.latestRecord(journeyId, "topik:register", "topik_registration"),
    tx.latestRecord(journeyId, "topik:score", "topik_score"),
    tx.latestRecord(journeyId, "topik:register", "topik_certificate_held"),
  ]);
  return { registration: inCycle(registration), score: inCycle(score), held: inCycle(held) !== null };
}

export function createTopikStudentActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: TopikStaffStore;
  log: (line: string) => void;
  /** Asia/Yangon YYYY-MM-DD (server clock). */
  today: () => string;
  /** 36.2: the staff_sent push after the commit (a slip). */
  push?: (p: StudentPush) => void;
}) {
  const push = deps.push ?? afterPush;
  /** 36.2: per call, the staff_sent row to push once the transaction committed. */
  type Sink = { push: { studentId: number; notificationId: string } | null };
  /** Locks the journey, finds the TOPIK steps, replays a seen requestId, then runs `body`. */
  async function inJourney(
    studentId: number,
    requestId: string,
    userId: number,
    want: { sessionId: string | null; level: number | null; totalScore: number | null; files?: string[] },
    sink: Sink,
    body: (tx: TopikStudentTx, journeyId: string, checklistId: string, steps: TopikSteps) => Promise<TopikStudentResult>,
  ): Promise<TopikStudentResult> {
    try {
      return await deps.store.transact(async (tx) => {
        const journey = await tx.lockStudentJourney(studentId);
        if (!journey) return { ok: false, error: "NOT_FOUND" };
        const rows = await tx.topikSteps(journey.activeChecklistId);
        const [study, register, test, score, upload] = TOPIK_STEP_KEYS.map((k) => rows.find((r) => r.key === k));
        if (!study || !register || !test || !score || !upload) return { ok: false, error: "NOT_FOUND" };

        // Replay on the first record: same staff, same session (Record) and the same level and total.
        const prior = await tx.requestRecords(journey.journeyId, requestId);
        if (prior.length > 0) {
          const registration = prior.find((r) => r.kind === "topik_registration");
          const scored = prior.find((r) => r.kind === "topik_score");
          const same =
            prior.every((r) => r.recordedBy === userId) &&
            (want.sessionId === null ? !registration : registration?.details.sessionId === want.sessionId) &&
            (want.level === null
              ? !scored
              : !!scored && isDeepStrictEqual(scored.details, scoreDetails(want.level, want.totalScore)));
          if (!same) return { ok: false, error: "REQUEST_REUSED" };
          // 36.2: a slip replays only with the same files by the same staff; a call without files never replays one with files.
          const slip = await tx.attemptByRequest(register.id, requestId);
          const files = want.files ?? [];
          if ((slip === null) !== (files.length === 0)) return { ok: false, error: "REQUEST_REUSED" };
          if (slip) {
            const sameFiles = slip.fileKeys.map((k) => k.split(":")[0]).sort().join() === [...files].sort().join();
            if (slip.submittedBy !== userId || !sameFiles) return { ok: false, error: "REQUEST_REUSED" };
            sink.push = await storedForPush(() => tx.sentNotification(slip.id));
          }
          return { ok: true, replayed: true };
        }
        return body(tx, journey.journeyId, journey.activeChecklistId, { study, register, test, score, upload });
      });
    } catch (error) {
      if (error instanceof Refused) return error.result;
      // 16.1: thrown under the journey lock for a deactivated student.
      if (isStudentDeactivated(error)) return { ok: false, error: "STUDENT_DEACTIVATED" };
      // lock_timeout behind another writer on her journey or the session: reload and retry.
      if (isLockTimeout(error)) return { ok: false, error: "STALE" };
      throw error;
    }
  }

  /** One staff record through the 09.0 core; a refusal aborts (rolls back) the whole save. */
  const writer =
    (tx: TopikStaffTx, journeyId: string, studentId: number, requestId: string, userId: number) =>
    async (
      step: TopikStepRow,
      kind: "topik_study" | "topik_registration" | "topik_test" | "topik_score",
      details: Record<string, unknown>,
      outcome: string | null = null,
    ) => {
      const latest = await tx.latestRecord(journeyId, step.key, kind);
      const r = await recordInTx(
        tx,
        { stepId: step.id, kind, outcome, details, requestId, expectedLatestId: latest?.id ?? null, studentId },
        userId,
        { sharedKind: true },
      );
      if (!r.ok) throw new Refused(coreError(r.code));
    };

  const writeScore = async (
    tx: TopikStaffTx,
    write: ReturnType<typeof writer>,
    checklistId: string,
    step: TopikStepRow,
    level: number,
    totalScore: number | null,
  ) => write(step, "topik_score", scoreDetails(level, totalScore), topikScoreOutcome(level, await tx.topikTarget(checklistId)));

  return {
    async recordTopikStudent(input: RecordTopikStudentInput): Promise<TopikStudentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = recordTopikStudentInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const v = parsed.data;
      const today = deps.today();
      const sink: Sink = { push: null };
      const result = await inJourney(v.studentId, v.requestId, userId, v, sink, async (tx, journeyId, checklistId, steps) => {
        // 36.2: the Register step the dialog read (a plan re-confirmed meanwhile has a new copy).
        if (v.expectedStepId !== undefined && v.expectedStepId !== steps.register.id.toLowerCase()) return { ok: false, error: "STALE" };
        const session = await tx.sessionForShare(v.sessionId);
        if (!session) return { ok: false, error: "SESSION_NOT_AVAILABLE" };
        const cycle = await cycleOf(tx, journeyId);
        if (cycle.held) return { ok: false, error: "CERTIFICATE_HELD", level: levelOf(cycle.score) };
        // 28.2 fix registration (Q16): before the test, a new registration replaces hers (session only).
        const fix = steps.register.status === "completed" && steps.test.status !== "completed";
        const alreadyRegistered = async (): Promise<TopikStudentResult> => {
          const sessionId = sessionIdOf(cycle.registration);
          const hers = sessionId ? await tx.sessionForShare(sessionId) : null;
          if (!hers) return { ok: false, error: "STEP_NOT_OPEN" };
          return { ok: false, error: "ALREADY_REGISTERED", session: { label: hers.label, testDate: hers.testDate } };
        };
        if (steps.register.status === "completed" && !fix) return alreadyRegistered();
        if ((cycle.registration?.id ?? null) !== v.expectedLatestId) return { ok: false, error: "STALE" };
        // A fix takes a session only; with a level it is the calendar dialog's old answer.
        if (fix && v.level !== null) return alreadyRegistered();
        // Q27/NB1: any session (past and retired too); staff ignore registration_closes_on. Only a level
        // waits, for the test date (Q37).
        if (v.level !== null && today < session.testDate)
          return { ok: false, error: "NOT_YET_OPEN", opensOn: session.testDate };

        // 36.2 slip: Register current or the fix window (above), re-checked here under the lock; then
        // this staff member's own files on Register and the step's rules, before anything is written.
        let slip: { files: string[] } | null = null;
        if (v.files) {
          // Register current, or locked only because Study is current (marked done below), or the fix window.
          const first = steps.register.status === "locked" && steps.study.status === "current";
          if (steps.register.status !== "current" && !first && !fix) return { ok: false, error: "STEP_NOT_OPEN" };
          const files = await tx.lockFiles({ journeyId, stepId: steps.register.id, staffId: userId }, v.files);
          if (files.length !== v.files.length) return { ok: false, error: "FILE_NOT_OWNED" };
          const rules = uploadFileRules(steps.register.config);
          if (v.files.length < rules.minimumFiles) return { ok: false, error: "INVALID" };
          if (files.some((f) => !rules.mimeTypes.includes(f.mimeType) || f.sizeBytes > rules.maxFileBytes))
            return { ok: false, error: "INVALID" };
          slip = { files: v.files };
        }

        // The slip's task, read before any write: a refusal returns with nothing written.
        const registerTask = slip ? (await tx.step(journeyId, steps.register.id))?.taskId : null;
        if (slip && !registerTask) return { ok: false, error: "NOT_FOUND" };

        const write = writer(tx, journeyId, v.studentId, v.requestId, userId);
        // Q28: the staff add also marks Study done.
        if (steps.study.status !== "completed") await write(steps.study, "topik_study", { state: "done" });
        // The attempt first (no settle), then the record naming only that attempt (it completes Register).
        const attemptId = slip && registerTask
          ? await tx.insertAttempt({
              taskId: registerTask, stepId: steps.register.id, journeyId, requestId: v.requestId, staffId: userId,
              files: slip.files.map((fileId) => ({ fileId, paperId: null })),
            })
          : null;
        await write(steps.register, "topik_registration", attemptId ? { sessionId: v.sessionId, submissionId: attemptId } : { sessionId: v.sessionId });
        if (v.level !== null) {
          await write(steps.test, "topik_test", {});
          await writeScore(tx, write, checklistId, steps.score, v.level, v.totalScore);
        }
        if (attemptId && (await tx.notifySent(attemptId, userId))) sink.push = await tx.sentNotification(attemptId);
        deps.log(`topik_student.record actor=${userId} journey=${journeyId} session=${v.sessionId}${attemptId ? ` attempt=${attemptId}` : ""}`);
        return { ok: true, replayed: false };
      });
      // After the commit (a refusal or rollback leaves nothing to push).
      if (result.ok && sink.push) push({ ...sink.push, actorId: userId });
      return result;
    },

    async recordTopikResult(input: RecordTopikResultInput): Promise<TopikStudentResult> {
      const { userId } = await deps.requireStaff();
      const parsed = recordTopikResultInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const v = parsed.data;
      const today = deps.today();
      const want = { sessionId: null, level: v.level, totalScore: v.totalScore };
      return inJourney(v.studentId, v.requestId, userId, want, { push: null }, async (tx, journeyId, checklistId, steps) => {
        const cycle = await cycleOf(tx, journeyId);
        const sessionId = sessionIdOf(cycle.registration);
        if (cycle.held || !sessionId || steps.register.status !== "completed")
          return { ok: false, error: "STEP_NOT_OPEN" };
        const session = await tx.sessionForShare(sessionId);
        if (!session) return { ok: false, error: "STEP_NOT_OPEN" };
        // Q37: staff enter a level from the test date, not the score date.
        if (today < session.testDate) return { ok: false, error: "NOT_YET_OPEN", opensOn: session.testDate };
        if (steps.score.status === "completed") {
          // Q29: a Passed score may be corrected until the certificate is sent.
          if (steps.upload.status === "submitted" || steps.upload.status === "completed")
            return { ok: false, error: "LATER_STEP_STARTED" };
          if (steps.upload.status !== "current" && steps.upload.status !== "changes_requested")
            return { ok: false, error: "STEP_NOT_OPEN" };
        } else if (steps.test.status !== "current" && steps.score.status !== "current") {
          return { ok: false, error: "STEP_NOT_OPEN" };
        }
        if ((cycle.score?.id ?? null) !== v.expectedLatestId) return { ok: false, error: "STALE" };

        const write = writer(tx, journeyId, v.studentId, v.requestId, userId);
        if (steps.test.status === "current") await write(steps.test, "topik_test", {});
        await writeScore(tx, write, checklistId, steps.score, v.level, v.totalScore);
        deps.log(`topik_student.result actor=${userId} journey=${journeyId} session=${sessionId}`);
        return { ok: true, replayed: false };
      });
    },
  };
}

export type TopikStudentActions = ReturnType<typeof createTopikStudentActions>;

const sessionColumns = sql`s.id::text, s.label, ${date("s.test_date")} AS "testDate",
  ${date("s.score_release_on")} AS "scoreReleaseOn", s.retired_at IS NOT NULL AS retired`;
const lockedSessionSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  testDate: z.string(),
  scoreReleaseOn: z.string(),
  retired: z.boolean(),
});

export function sqlTopikStaffTx(run: RunSql): TopikStudentTx {
  // 36.2: the slip's file, attempt and staff_sent SQL (shared with the staff uploads and sends).
  const upload = sqlUploadTx(run);
  return {
    ...sqlStepRecordTx(run),
    lockFiles: upload.lockFiles,
    insertAttempt: upload.insertAttempt,
    attemptByRequest: upload.attemptByRequest,
    notifySent: (attemptId, actorId) => insertStaffSent(upload, run, attemptId, actorId),
    sentNotification: (attemptId) => staffSentRow(run, attemptId),
    async lockStudentJourney(studentId) {
      await run(sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`);
      const [locked] = await run(sql`
        SELECT j.id FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
        WHERE j.student_id = ${studentId}::int AND j.status = 'active'
        FOR UPDATE OF j`);
      if (!locked) return null;
      const { id } = z.object({ id: z.string() }).parse(locked);
      // 16.1: after the journey lock, the student's users row (FOR SHARE).
      await assertStudentActive(run, studentId);
      // Its own statement after the lock: sees what a plan confirm we waited on committed.
      const [row] = await run(sql`
        SELECT id AS "journeyId", active_checklist_id::text AS "activeChecklistId", current_stage::text AS "currentStage",
          current_stage_key AS "currentStageKey"
        FROM student_journeys WHERE id = ${id} AND status = 'active'`);
      const journey = z
        .object({
          journeyId: z.string(),
          activeChecklistId: z.string().nullable(),
          currentStage: stageSchema,
          currentStageKey: z.string().nullable(),
        })
        .optional()
        .parse(row);
      return journey?.activeChecklistId
        ? {
            journeyId: journey.journeyId,
            activeChecklistId: journey.activeChecklistId,
            currentStage: journey.currentStage,
            currentStageKey: journey.currentStageKey,
          }
        : null;
    },
    async topikSteps(checklistId) {
      const rows = await run(sql`
        SELECT s.id::text, s.step_key AS key, s.status::text AS status,
          CASE WHEN s.step_key = 'topik:register' THEN s.config END AS config
        FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'topik'
          JOIN task_steps s ON s.task_id = t.id
        WHERE ct.checklist_id = ${checklistId}::uuid AND s.step_key = ANY(${[...TOPIK_STEP_KEYS]}::text[])`);
      return z
        .array(z.object({
          id: z.string(),
          key: z.string(),
          status: z.enum(["locked", "current", "submitted", "changes_requested", "completed"]),
          config: z.unknown().optional(),
        }))
        .parse(rows);
    },
    async requestRecords(journeyId, requestId) {
      const rows = await run(sql`
        SELECT s.step_key AS "stepKey", r.kind, r.details, r.recorded_by AS "recordedBy"
        FROM step_records r JOIN task_steps s ON s.id = r.task_step_id
        WHERE r.journey_id = ${journeyId} AND r.request_id = ${requestId}::uuid
          AND r.kind IN ('topik_study', 'topik_registration', 'topik_test', 'topik_score', 'topik_retake',
            'topik_certificate_held', 'step_confirmed')`);
      return z
        .array(z.object({ stepKey: z.string(), kind: z.string(), details: z.record(z.string(), z.unknown()), recordedBy: z.number().int() }))
        .parse(rows);
    },
    async sessionForShare(id) {
      const [row] = await run(sql`SELECT ${sessionColumns} FROM topik_sessions s WHERE s.id = ${id}::uuid FOR SHARE`);
      return row ? lockedSessionSchema.parse(row) : null;
    },
  };
}

export const dbTopikStaffStore: TopikStaffStore = {
  transact: (fn) => dbTransact((run) => fn(sqlTopikStaffTx(run))),
};

// --- 09.4 Students table and student search ---------------------------------------------------------

export const STUDENTS_PAGE_SIZE = 50;

export type TopikStudentReader = {
  /** `session`: a session id, "all", or undefined (the newest session with rows). */
  students(session: string | undefined, page: number, today: string): Promise<TopikStudentList>;
  search(q: string): Promise<TopikStudentSearch>;
  /** 09.5 past exams: any active student-role user (no journey or TOPIK task needed); blocked null. */
  searchAny(q: string): Promise<TopikStudentSearch>;
};

/** The Students rows: current_registration + the current-cycle score (after it), with `filter` on x. */
const studentRowsFrom = (filter: Prisma.Sql) => sql`
  FROM current_registration x
    JOIN student_journeys j ON j.id = x.journey_id
    JOIN users su ON su.id = j.student_id
    JOIN topik_sessions s ON s.id::text = x.session_id
    JOIN student_checklists c ON c.id = j.active_checklist_id
    LEFT JOIN university_programs up ON up.id = c.university_program_id
    LEFT JOIN routes ro ON ro.id = c.route_id
    LEFT JOIN LATERAL (
      SELECT r.id, r.details, r.recorded_at, r.recorded_by FROM step_records r
      WHERE r.journey_id = x.journey_id AND r.kind = 'topik_score' AND r.recorded_at > x.recorded_at
      ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1) sc ON true
    JOIN users w ON w.id = COALESCE(sc.recorded_by, x.recorded_by)
  WHERE su."deactivatedAt" IS NULL ${filter}`;

const studentRowSchema = z.object({
  studentId: z.number().int(),
  name: z.string().nullable(),
  sessionId: z.string(),
  label: z.string().nullable(),
  testDate: z.string(),
  scoreReleaseOn: z.string(),
  retired: z.boolean(),
  scoreId: z.string().nullable(),
  scoreDetails: z.unknown(),
  writerRole: z.string(),
  writerName: z.string().nullable(),
  recordedAt: z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString()),
  plan: z.string().nullable(),
  program: z.number().nullable(),
  route: z.number().nullable(),
  certificateSent: z.boolean(),
});

export function toStudentRow(r: z.infer<typeof studentRowSchema>, today: string): TopikStudentRow {
  const score = topikScoreDetailsSchema.safeParse(r.scoreDetails);
  const target = topikTarget({ planTopik: r.plan, programMinTopik: r.program, routeMinTopik: r.route });
  return {
    studentId: r.studentId,
    name: r.name ?? "",
    session: { id: r.sessionId, label: r.label, testDate: r.testDate, scoreReleaseOn: r.scoreReleaseOn, retired: r.retired },
    level: score.success ? score.data.level : null,
    totalScore: score.success ? (score.data.totalScore ?? null) : null,
    result: !score.success
      ? null
      : topikScoreOutcome(score.data.level, target) === "target_level_reached"
        ? "passed"
        : "below_target",
    // Staff names stay in admin responses (mobile never reads this).
    enteredBy: r.writerRole === "student" ? { role: "student" } : { role: "staff", name: r.writerName ?? "" },
    recordedAt: r.recordedAt,
    scoreId: r.scoreId,
    resultOpen: today >= r.testDate,
    certificateSent: r.certificateSent,
  };
}

const searchRowSchema = z.object({
  studentId: z.number().int(),
  name: z.string().nullable(),
  email: z.string(),
  registrationId: z.string().nullable(),
  sessionLabel: z.string().nullable(),
  sessionTestDate: z.string().nullable(),
  held: z.boolean(),
  level: z.number().int().nullable(),
  taskStatus: z.string(),
  studyStatus: z.string().nullable(),
  registerStatus: z.string().nullable(),
});

/** The search's blocked reason, the same order the Record action refuses in. */
function blockedOf(r: z.infer<typeof searchRowSchema>): TopikStudentSearch["rows"][number]["blocked"] {
  if (r.held) return { reason: "CERTIFICATE_HELD", level: r.level };
  if (r.registerStatus === "completed")
    return r.registrationId && r.sessionTestDate
      ? { reason: "ALREADY_REGISTERED", session: { label: r.sessionLabel, testDate: r.sessionTestDate } }
      : { reason: "NOT_OPEN" };
  // Register opens now, or once the staff add marks Study done.
  const open =
    r.taskStatus !== "locked" &&
    (r.registerStatus === "current" || (r.registerStatus === "locked" && r.studyStatus === "current"));
  return open ? null : { reason: "NOT_OPEN" };
}

export function sqlTopikStudentReader(run: RunSql): TopikStudentReader {
  return {
    async students(session, page, today) {
      const sessions = z
        .array(z.object({ id: z.string(), label: z.string().nullable(), testDate: z.string(), retired: z.boolean() }))
        .parse(
          await run(sql`
            WITH ${currentRegistrations}
            SELECT s.id::text, s.label, ${date("s.test_date")} AS "testDate", s.retired_at IS NOT NULL AS retired
            FROM topik_sessions s
            WHERE s.id::text IN (SELECT session_id FROM current_registration)
            ORDER BY s.test_date DESC, s.id`),
        );
      const sessionId = session === "all" ? null : (session ?? sessions[0]?.id ?? null);
      const filter = sessionId === null ? sql`` : sql`AND x.session_id = ${sessionId}`;
      const [count] = await run(sql`WITH ${currentRegistrations} SELECT count(*)::int AS n ${studentRowsFrom(filter)}`);
      const rows = await run(sql`
        WITH ${currentRegistrations}
        SELECT j.student_id AS "studentId", su.name::text AS name,
          s.id::text AS "sessionId", s.label, ${date("s.test_date")} AS "testDate",
          ${date("s.score_release_on")} AS "scoreReleaseOn", s.retired_at IS NOT NULL AS retired,
          sc.id::text AS "scoreId", sc.details AS "scoreDetails",
          w.role AS "writerRole", w.name::text AS "writerName",
          COALESCE(sc.recorded_at, x.recorded_at) AS "recordedAt",
          c.plan_snapshot->>'topik' AS plan, up.min_topik::float8 AS program, ro.min_topik::float8 AS route,
          EXISTS (SELECT 1 FROM student_checklist_tasks ct
            JOIN task_steps st ON st.task_id = ct.task_id AND st.step_key = 'topik:upload'
            WHERE ct.checklist_id = j.active_checklist_id AND st.status IN ('submitted', 'completed')) AS "certificateSent"
        ${studentRowsFrom(filter)}
        ORDER BY su.name, j.student_id
        LIMIT ${STUDENTS_PAGE_SIZE} OFFSET ${(page - 1) * STUDENTS_PAGE_SIZE}`);
      return {
        today,
        sessionId,
        sessions,
        rows: z.array(studentRowSchema).parse(rows).map((r) => toStudentRow(r, today)),
        total: z.object({ n: z.number().int() }).parse(count).n,
        page,
        pageSize: STUDENTS_PAGE_SIZE,
      };
    },

    async search(q) {
      const pattern = like(q);
      const rows = await run(sql`
        WITH ${currentRegistrations}
        SELECT u.id AS "studentId", u.name::text AS name, u.email, x.id::text AS "registrationId",
          s.label AS "sessionLabel", ${date("s.test_date")} AS "sessionTestDate",
          held.yes IS NOT NULL AS held, (sc.details->>'level')::int AS level,
          t.status::text AS "taskStatus",
          (SELECT st.status::text FROM task_steps st WHERE st.task_id = t.id AND st.step_key = 'topik:study' LIMIT 1) AS "studyStatus",
          (SELECT st.status::text FROM task_steps st WHERE st.task_id = t.id AND st.step_key = 'topik:register' LIMIT 1) AS "registerStatus"
        FROM users u
          JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
          JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id
          JOIN tasks t ON t.id = ct.task_id AND t.task_key = 'topik'
          LEFT JOIN current_registration x ON x.journey_id = j.id
          LEFT JOIN topik_sessions s ON s.id::text = x.session_id
          LEFT JOIN LATERAL (SELECT max(r.recorded_at) AS at FROM step_records r
            WHERE r.journey_id = j.id AND r.kind = 'topik_retake') rt ON true
          LEFT JOIN LATERAL (SELECT 1 AS yes FROM step_records h
            WHERE h.journey_id = j.id AND h.kind = 'topik_certificate_held' AND (rt.at IS NULL OR h.recorded_at > rt.at)
            LIMIT 1) held ON true
          LEFT JOIN LATERAL (SELECT r.details FROM step_records r
            WHERE r.journey_id = j.id AND r.kind = 'topik_score' AND (rt.at IS NULL OR r.recorded_at > rt.at)
            ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1) sc ON true
        WHERE u.role = 'student' AND u."deactivatedAt" IS NULL AND (u.name ILIKE ${pattern} OR u.email ILIKE ${pattern})
        ORDER BY u.name, u.id
        LIMIT 20`);
      return {
        rows: z.array(searchRowSchema).parse(rows).map((r) => ({
          studentId: r.studentId,
          name: r.name ?? "",
          email: r.email,
          registrationId: r.held ? null : r.registrationId,
          blocked: blockedOf(r),
        })),
      };
    },

    async searchAny(q) {
      const rows = await run(sql`
        SELECT u.id AS "studentId", u.name::text AS name, u.email FROM users u
        WHERE u.role = 'student' AND u."deactivatedAt" IS NULL AND (u.name ILIKE ${like(q)} OR u.email ILIKE ${like(q)})
        ORDER BY u.name, u.id
        LIMIT 20`);
      return {
        rows: z
          .array(z.object({ studentId: z.number().int(), name: z.string().nullable(), email: z.string() }))
          .parse(rows)
          .map((r) => ({ ...r, name: r.name ?? "", registrationId: null, blocked: null })),
      };
    },
  };
}

export const dbTopikStudentReader = sqlTopikStudentReader(runDb);

const studentsParams = z.object({
  session: z.union([z.literal("all"), z.uuid().transform((id) => id.toLowerCase())]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});

/** GET /api/topik-sessions/students?session=<uuid|all>&page=<n>: staff only (401 JSON), no-store. */
export function topikStudentsResponse(
  params: URLSearchParams,
  deps: {
    getStaff: () => Promise<{ userId: number } | null>;
    reader: Pick<TopikStudentReader, "students">;
    today: () => string;
  },
): Promise<Response> {
  return staffJson(deps.getStaff, async () => {
    const { session, page } = studentsParams.parse({
      session: params.get("session") ?? undefined,
      page: params.get("page") ?? 1,
    });
    return deps.reader.students(session, page, deps.today());
  });
}

const searchQuery = z.string().trim().min(2).max(100);

/**
 * GET /api/topik-sessions/students/search?q=[&for=pastExam]: staff only (401 JSON), no-store; q of
 * 2–100 chars, else no rows. `for=pastExam` (09.5): any active student, blocked null.
 */
export function topikStudentSearchResponse(
  params: URLSearchParams,
  deps: { getStaff: () => Promise<{ userId: number } | null>; reader: Pick<TopikStudentReader, "search" | "searchAny"> },
): Promise<Response> {
  return staffJson(deps.getStaff, async () => {
    const q = searchQuery.safeParse(params.get("q") ?? "");
    const mode = params.get("for");
    if (!q.success || (mode !== null && mode !== "pastExam")) return { rows: [] };
    return mode === "pastExam" ? deps.reader.searchAny(q.data) : deps.reader.search(q.data);
  });
}
