import "server-only";
import { z } from "zod";
import { chatActionSchema, type ChatAction } from "@/features/inbox/lib/chat-actions";
import type { RequestableFile, RequestableFilesPage, RequestableReason } from "@/features/inbox/lib/inbox-contract";
import { attemptStatuses, reviewStatuses, type PaperStatus } from "@/features/students/types/review";
import { notYetOpen, stepOpensOn, type TopikSessionDates } from "@/shared/checklist/status";
import { channelIdOf, chat } from "./chat";
import {
  chatActionMessageId,
  fileRequestText,
  streamActionGateway,
  type ActionGateway,
  type CardMessage,
  type StoredCard,
} from "./chat-actions";
import { isNotFound } from "./chat-attachments";
import { yangonDate } from "./consultation-slots";
import { isoTimestamp, sqlReviewReader } from "./evidence-review";
import { paperStatusOf, stageRequirement } from "./evidence-review-papers";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { assertStudentActive, isStudentDeactivated } from "./student-active";
import { fillPlaceholders, type HeaderRow } from "./student-checklist";
import { deriveVisa, loadVisaFacts, type VisaAttempt } from "./visa-papers";

// Ask for a file (13.4, mobile doc "Edge-case decisions"). One rule decides what staff can ask
// for, in the drawer read and in askForFile's re-check under the journey lock: a paper of a step
// in the active checklist that is open (current / changes_requested), in the stage, and To send or
// Needs a fix (paper status from evidence-review-papers; visa papers from deriveVisa). The request
// writes task_steps.due_at (23:59:59 Yangon), commits, then posts the staff member's own card.

type GetStaff = () => Promise<{ userId: number } | null>;
type Text = { en: string; mm: string };

// The response shapes live in the client-safe contract module; the server types come from it.
export type { RequestableFile, RequestableFilesPage, RequestableReason } from "@/features/inbox/lib/inbox-contract";
type RequestableState = RequestableFile["state"];

export type AskForFileResult =
  | { ok: true; requestId: string; messageId: string; dueAt: string }
  | {
      ok: false;
      code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "NOT_REQUESTABLE" | "REQUEST_REUSED" | "UNDONE" | "STUDENT_DEACTIVATED";
    }
  /** dueAt set: the due date IS set and a retry with the same requestId posts the card; null: nothing was written. */
  | { ok: false; code: "CHAT_FAILED"; dueAt: string | null };
export type UndoFileRequestResult =
  | { ok: true }
  | { ok: false; code: "FORBIDDEN" | "TOO_LATE" | "NOT_FOUND" | "CHAT_FAILED" | "STUDENT_DEACTIVATED" };

/** One attempt of a step as the rules read it (reviews without a paper code are attempt scope). */
export type StepAttempt = {
  attempt: number;
  status: (typeof attemptStatuses)[number];
  submittedAt: string;
  papers: string[];
  reviews: { paperCode: string | null; status: (typeof reviewStatuses)[number] }[];
};

/** What the rule reads, in checklist order (tasks by stage and sort order, steps and papers by sort order). */
export type FileRows = {
  /** Yangon date of the server's now. */
  today: string;
  /** The student account is not deactivated. */
  studentActive: boolean;
  currentStage: string | null;
  plan: Pick<HeaderRow, "school" | "course" | "level"> &
    Partial<Pick<HeaderRow, "program_min_topik" | "route_min_topik">>;
  /** null: no active journey or no active checklist. */
  checklist: {
    tasks: { id: string; taskKey: string; stage: string; status: string; title: unknown; prerequisites: unknown }[];
    steps: {
      id: string;
      taskId: string;
      stepKey: string;
      kind: string;
      status: string;
      dueAt: string | null;
      title: unknown;
      opensAt: string | null;
      prerequisites: unknown;
    }[];
    papers: { id: string; stepId: string; taskId: string; code: string; requirement: string; config: unknown }[];
    session: TopikSessionDates | null;
    /** Per unlocked step with papers. */
    attempts: Record<string, StepAttempt[]>;
    /** visa-papers: each paper's derived status (deriveVisa). */
    derived: Record<string, Record<string, PaperStatus>>;
  } | null;
};

export type FileRequestStore = {
  /** null: not a student. */
  read(studentId: number): Promise<FileRows | null>;
  /** Locks the student's active journey (FOR UPDATE), reads under the lock and runs `fn` in that transaction. */
  locked<T>(
    studentId: number,
    fn: (rows: FileRows | null, setDue: (stepId: string, dueAt: string) => Promise<void>) => Promise<T>,
  ): Promise<T>;
  /**
   * Under the journey lock: due_at = previous only while it still equals `expected`.
   * `refuseDeactivated` (staff Undo, 16.1): throws StudentDeactivatedError for a deactivated student.
   */
  restoreDue(
    studentId: number,
    stepId: string,
    expected: string,
    previous: string | null,
    options?: { refuseDeactivated?: boolean },
  ): Promise<boolean>;
};

const OPEN = new Set(["current", "changes_requested"]);
const storedText = z.object({ en: z.string().min(1), mm: z.string().nullish().transform((v) => v ?? "") });
const prerequisites = z.array(z.object({ key: z.string() }).loose()).catch([]);
const paperTitle = z.object({ title: z.object({ en: z.string().nullish(), mm: z.string().nullish() }).nullish() }).loose().nullish().catch(null);
const stateOf: Record<PaperStatus, RequestableState> = {
  to_do: "to_send",
  changes_requested: "needs_fix",
  checking: "checking",
  approved: "approved",
};

/** Why a paper can't be asked for; null = selectable (open step, in the stage, To send or Needs a fix). */
function reasonOf(
  at: {
    locked: boolean;
    opensOn: string | null;
    step: { status: string };
    paper: { requirement: string; config: unknown };
    status: PaperStatus;
  },
  opensAfter: () => Text | null,
): RequestableReason {
  if (at.locked) return at.opensOn ? { kind: "opens_on", date: at.opensOn } : { kind: "locked", opensAfter: opensAfter() };
  if (!stageRequirement(at.paper.requirement, at.paper.config)) return { kind: "not_in_stage" };
  if (at.status === "checking" || at.status === "approved") return { kind: at.status };
  // A sendable paper on a step that takes no papers now (submitted or completed).
  if (!OPEN.has(at.step.status)) return { kind: "not_in_stage" };
  return null;
}

/** paperStatusOf over attempts where an attempt-scope review (no paper code) decides every paper the attempt holds. */
function statusOf(code: string, stepCodes: string[], attempts: StepAttempt[]): { status: PaperStatus; sentAt: string | null } {
  const histories = attempts.map((a) => {
    const papers = a.papers.length > 0 ? a.papers : stepCodes;
    return {
      ...a,
      papers,
      reviews: a.reviews.flatMap((r) => (r.paperCode ? [r] : papers.map((paperCode) => ({ paperCode, status: r.status })))),
    };
  });
  const newest = histories.filter((a) => a.papers.includes(code)).sort((a, b) => b.attempt - a.attempt)[0];
  return { status: paperStatusOf(code, histories), sentAt: newest?.submittedAt ?? null };
}

export function requestableFiles(rows: FileRows): RequestableFilesPage {
  const { today, checklist: c } = rows;
  const studentDeactivated = !rows.studentActive;
  if (!c) return { files: [], noChecklist: true, studentDeactivated, today };
  const fill = fillPlaceholders(rows.plan);
  const text = (raw: unknown, fallback: string): Text => {
    const parsed = storedText.safeParse(raw);
    return fill(parsed.success ? parsed.data : { en: fallback, mm: "" });
  };
  const papersByStep = Map.groupBy(c.papers, (p) => p.stepId);

  const opensAfter = (task: (typeof c.tasks)[number], step: (typeof c.steps)[number]): Text | null => {
    const own = prerequisites.parse(step.prerequisites);
    const list = step.status === "locked" && own.length > 0 ? own : prerequisites.parse(task.prerequisites);
    for (const { key } of list) {
      const row = c.steps.find((s) => s.stepKey === key) ?? c.tasks.find((t) => t.taskKey === key);
      if (row && row.status !== "completed") return text(row.title, key);
    }
    return null;
  };

  const files: RequestableFile[] = [];
  for (const task of c.tasks) {
    for (const step of c.steps.filter((s) => s.taskId === task.id)) {
      // An upload step without paper rows (passport copy, photo…) is one file named by its step.
      const papers =
        papersByStep.get(step.id) ??
        (step.kind === "upload"
          ? [{ id: null, stepId: step.id, taskId: task.id, code: step.stepKey, requirement: "required", config: { title: step.title } }]
          : []);
      if (papers.length === 0) continue;
      const gated = notYetOpen(step.opensAt, c.session, today);
      const locked = gated || step.status === "locked" || task.status === "locked";
      const codes = papers.map((p) => p.code);
      const attempts = c.attempts[step.id] ?? [];
      // "paper N of M" counts only the papers the student sees (mobile); a not-required one gets 0.
      const seen = papers.filter((p) => stageRequirement(p.requirement, p.config));
      papers.forEach((p) => {
        const own = statusOf(p.code, codes, attempts);
        const status = c.derived[step.id]?.[p.code] ?? own.status;
        const reason = reasonOf({ locked, opensOn: gated ? stepOpensOn(step.opensAt, c.session) : null, step, paper: p, status }, () =>
          opensAfter(task, step),
        );
        const title = paperTitle.parse(p.config)?.title;
        files.push({
          taskId: task.id,
          taskStepId: step.id,
          paperId: p.id,
          paperCode: p.code,
          title: fill({ en: title?.en || p.code, mm: title?.mm ?? "" }),
          taskTitle: text(task.title, task.taskKey),
          stepTitle: text(step.title, step.stepKey),
          stage: task.stage,
          paperIndex: seen.indexOf(p) + 1,
          paperCount: seen.length,
          state: locked ? "locked" : stateOf[status],
          reason,
          current: reason === null && task.stage === rows.currentStage,
          stepDueAt: step.dueAt,
          sentAt: own.sentAt,
        });
      });
    }
  }
  const rank = (f: RequestableFile) => (f.reason !== null ? 2 : f.state === "needs_fix" ? 0 : 1);
  return { files: files.toSorted((a, b) => rank(a) - rank(b)), noChecklist: false, studentDeactivated, today };
}

// --- reads and writes ---

const headers = { "Cache-Control": "no-store" };
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
const errorTag = (error: unknown) => `error=${String(prop(error, "name") ?? "unknown")} code=${String(prop(error, "code") ?? "none")}`;

type Deps = {
  getStaff: GetStaff;
  store: FileRequestStore;
  /** Called on first use, so a missing env fails inside the try. */
  gateway: () => ActionGateway;
  ensureChannel: (studentId: number) => Promise<{ channelId: string } | null>;
  /** STREAM_API_SECRET; keys the card id. */
  secret: () => string;
  now: () => number;
  log: (line: string) => void;
};

/** GET /api/inbox/students/[id]/requestable-files → RequestableFilesPage; 401 without active staff, 404 bad id or non-student. */
export async function requestableFilesResponse(id: string, deps: Pick<Deps, "getStaff" | "store" | "log">): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  try {
    const rows = await deps.store.read(studentId.data);
    if (!rows) return Response.json({ error: "not_found" }, { status: 404, headers });
    const body: RequestableFilesPage = requestableFiles(rows);
    return Response.json(body, { headers });
  } catch (error) {
    deps.log(`inbox.requestable_files_failed student=${studentId.data} ${errorTag(error)}`);
    return Response.json({ error: "failed" }, { status: 500, headers });
  }
}

const DAY_MS = 86_400_000;
const askInput = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  taskStepId: z.uuid(),
  /** Optional; when sent it must name the same paper. */
  paperId: z.uuid().nullable().optional(),
  paperCode: z.string().regex(/^[A-Za-z0-9_:-]{1,80}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  message: z.string().max(500),
  checks: z.array(z.string().trim().min(1).max(120)).max(3),
  requestId: z.uuid(),
});
export type AskForFileInput = z.input<typeof askInput>;

/** 23:59:59 Yangon of a YYYY-MM-DD day, or null when it is no real date. */
const endOfYangonDay = (date: string) => {
  const at = new Date(`${date}T23:59:59+06:30`);
  return Number.isNaN(at.getTime()) || yangonDate(at) !== date ? null : at.toISOString();
};
const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/** Sends the card; a missing channel (never created) is ensured and the send retried once. */
async function sendCard(deps: Deps, stream: ActionGateway, studentId: number, card: CardMessage) {
  try {
    return await stream.sendCard(channelIdOf(studentId), card);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const channel = await deps.ensureChannel(studentId);
  if (!channel) throw new Error("no student channel");
  return stream.sendCard(channel.channelId, card);
}

export function createAskForFile(deps: Deps) {
  return async function askForFile(raw: unknown): Promise<AskForFileResult> {
    const staff = await deps.getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = askInput.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const input = parsed.data;
    const now = deps.now();
    const dueAt = endOfYangonDay(input.dueDate);
    // Tomorrow up to 60 days ahead, in Yangon dates.
    if (!dueAt || input.dueDate <= yangonDate(now) || input.dueDate > yangonDate(now + 60 * DAY_MS))
      return { ok: false, code: "INVALID" };

    const messageId = chatActionMessageId(input.requestId, deps.secret());
    const ok: AskForFileResult = { ok: true, requestId: input.requestId, messageId, dueAt };
    const author = String(staff.userId);
    /** An existing card under this id: ok only when it is this same live request. */
    const judge = (existing: StoredCard): AskForFileResult => {
      if (existing.deleted) return { ok: false, code: "UNDONE" };
      const action = chatActionSchema.safeParse(existing.action);
      const same =
        action.success &&
        action.data.kind === "file_request" &&
        existing.userId === author &&
        existing.cid === `student_chat:${channelIdOf(input.studentId)}` &&
        action.data.taskStepId === input.taskStepId &&
        action.data.paperCode === input.paperCode &&
        sameInstant(action.data.dueAt, dueAt) &&
        existing.text === fileRequestText({ title: action.data.title, dueAt, message: input.message, checks: input.checks });
      return same ? ok : { ok: false, code: "REQUEST_REUSED" };
    };
    let stream: ActionGateway;
    try {
      stream = deps.gateway();
      const existing = await stream.getCard(messageId);
      if (existing) return judge(existing);
    } catch (error) {
      // Stream unreachable: write nothing.
      deps.log(`inbox.file_request_lookup_failed by=${staff.userId} ${errorTag(error)}`);
      return { ok: false, code: "CHAT_FAILED", dueAt: null };
    }

    const picked = await deps.store.locked(input.studentId, async (rows, setDue) => {
      const file = rows ? requestableFiles(rows).files.find((f) => f.taskStepId === input.taskStepId && f.paperCode === input.paperCode) : undefined;
      if (!file || (input.paperId !== undefined && file.paperId !== input.paperId)) return "NOT_FOUND" as const;
      if (!rows?.studentActive) return "STUDENT_DEACTIVATED" as const;
      if (file.reason !== null) return "NOT_REQUESTABLE" as const;
      await setDue(file.taskStepId, dueAt);
      return file;
    });
    if (typeof picked === "string") return { ok: false, code: picked };

    const action: ChatAction = {
      kind: "file_request",
      requestId: input.requestId,
      taskId: picked.taskId,
      taskStepId: picked.taskStepId,
      paperId: picked.paperId,
      paperCode: picked.paperCode,
      title: picked.title,
      dueAt,
      previousDueAt: picked.stepDueAt,
    };
    const text = fileRequestText({ title: picked.title, dueAt, message: input.message, checks: input.checks });
    try {
      const sent = await sendCard(deps, stream, input.studentId, { id: messageId, text, userId: author, action });
      if (sent === "sent") return ok;
      // The id was taken meanwhile (a raced click, or an undone or reused request): judge that card.
      const existing = await stream.getCard(messageId);
      const result = existing ? judge(existing) : ok;
      if (!result.ok) await deps.store.restoreDue(input.studentId, picked.taskStepId, dueAt, picked.stepDueAt);
      return result;
    } catch (error) {
      deps.log(`inbox.file_request_send_failed student=${input.studentId} by=${staff.userId} ${errorTag(error)}`);
      return { ok: false, code: "CHAT_FAILED", dueAt };
    }
  };
}

/** The toast shows Undo for 10 s; the server allows a 5 s grace for the round trip. */
export const UNDO_WINDOW_MS = 15_000;
const undoInput = z.strictObject({ requestId: z.uuid() });
const STUDENT_CID = /^student_chat:student-([1-9]\d{0,9})$/;

export function createUndoFileRequest(deps: Deps) {
  return async function undoFileRequest(raw: unknown): Promise<UndoFileRequestResult> {
    const staff = await deps.getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = undoInput.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "NOT_FOUND" };
    const messageId = chatActionMessageId(parsed.data.requestId, deps.secret());
    try {
      const stream = deps.gateway();
      const card = await stream.getCard(messageId);
      const studentId = Number(card?.cid.match(STUDENT_CID)?.[1]);
      const action = chatActionSchema.safeParse(card?.action);
      if (!card || card.userId !== String(staff.userId) || !studentId || !action.success || action.data.kind !== "file_request")
        return { ok: false, code: "NOT_FOUND" };
      // A repeat after a lost response skips the window and the delete; the restore is compare-and-set.
      if (!card.deleted) {
        if (deps.now() - card.createdAt > UNDO_WINDOW_MS) return { ok: false, code: "TOO_LATE" };
        // 16.1: refused before the card goes; restoreDue checks again under the journey lock.
        if ((await deps.store.read(studentId))?.studentActive === false) return { ok: false, code: "STUDENT_DEACTIVATED" };
        await stream.softDelete(messageId);
      }
      const { taskStepId, dueAt, previousDueAt } = action.data;
      await deps.store.restoreDue(studentId, taskStepId, dueAt, previousDueAt ?? null, { refuseDeactivated: true });
      return { ok: true };
    } catch (error) {
      if (isStudentDeactivated(error)) return { ok: false, code: "STUDENT_DEACTIVATED" };
      deps.log(`inbox.file_request_undo_failed by=${staff.userId} ${errorTag(error)}`);
      return { ok: false, code: "CHAT_FAILED" };
    }
  };
}

// --- SQL ---

const sql = Prisma.sql;
const lockJourney = (studentId: number) => sql`
  SELECT j.id FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
  WHERE j.student_id = ${studentId}::int AND j.status = 'active' FOR UPDATE OF j`;

const headerRow = z.object({
  studentActive: z.boolean(),
  journeyId: z.string().nullable(),
  currentStage: z.string().nullable(),
  checklistId: z.string().nullable(),
  school: z.string().nullable(),
  course: z.string().nullable(),
  level: z.string().nullable(),
  program_min_topik: z.number().nullable(),
  route_min_topik: z.number().nullable(),
});
const iso = z.date().nullable().transform((d) => d?.toISOString() ?? null);
const taskRow = z.object({ id: z.string(), taskKey: z.string(), stage: z.string(), status: z.string(), title: z.unknown(), prerequisites: z.unknown() });
const stepRow = z.object({
  id: z.string(),
  taskId: z.string(),
  stepKey: z.string(),
  kind: z.string(),
  status: z.string(),
  dueAt: iso,
  title: z.unknown(),
  opensAt: z.string().nullable(),
  prerequisites: z.unknown(),
});
const paperRow = z.object({ id: z.string(), stepId: z.string(), taskId: z.string(), code: z.string(), requirement: z.string(), config: z.unknown() });
const attemptRow = z.object({
  id: z.string(),
  attempt: z.number().int(),
  status: z.enum(attemptStatuses),
  submittedAt: isoTimestamp,
  papers: z.array(z.string()).default([]),
  reviews: z.array(z.object({ status: z.enum(reviewStatuses), paperCode: z.string().nullish().transform((v) => v ?? null) })),
});

/** The rule's rows for a student; null when the id is not a student. Statements run one by one (a transaction client too). */
async function readRows(run: RunSql, studentId: number, today: string): Promise<FileRows | null> {
  const [raw] = await run(sql`
    SELECT (u."deactivatedAt" IS NULL) AS "studentActive",
      j.id AS "journeyId", j.current_stage::text AS "currentStage", c.id::text AS "checklistId",
      c.plan_snapshot->>'university' AS school, c.plan_snapshot->>'program' AS course,
      c.plan_snapshot->>'topik' AS level,
      up.min_topik::float8 AS program_min_topik, ro.min_topik::float8 AS route_min_topik
    FROM users u
      LEFT JOIN student_journeys j ON j.student_id = u.id AND j.status = 'active'
      LEFT JOIN student_checklists c ON c.id = j.active_checklist_id AND c.journey_id = j.id
      LEFT JOIN university_programs up ON up.id = c.university_program_id
      LEFT JOIN routes ro ON ro.id = c.route_id
    WHERE u.id = ${studentId}::int AND u.role = 'student'`);
  if (!raw) return null;
  const h = headerRow.parse(raw);
  const base = { today, studentActive: h.studentActive, currentStage: h.currentStage, plan: h };
  if (!h.journeyId || !h.checklistId) return { ...base, checklist: null };
  const member = sql`ct.checklist_id = ${h.checklistId}::uuid AND ct.journey_id = ${h.journeyId}`;
  const tasks = z.array(taskRow).parse(
    await run(sql`
      SELECT t.id::text AS id, t.task_key AS "taskKey", t.stage::text AS stage, t.status::text AS status,
        t.content->'title' AS title, t.prerequisites
      FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id AND t.journey_id = ct.journey_id
      WHERE ${member} ORDER BY t.stage, t.sort_order, t.task_key`),
  );
  const steps = z.array(stepRow).parse(
    await run(sql`
      SELECT s.id::text AS id, s.task_id::text AS "taskId", s.step_key AS "stepKey", s.kind::text AS kind,
        s.status::text AS status,
        s.due_at AS "dueAt", s.content->'title' AS title, s.config->>'opensAt' AS "opensAt", s.prerequisites
      FROM task_steps s JOIN student_checklist_tasks ct ON ct.task_id = s.task_id
      WHERE ${member} ORDER BY s.task_id, s.sort_order, s.step_key`),
  );
  const papers = z.array(paperRow).parse(
    await run(sql`
      SELECT p.id::text AS id, p.task_step_id::text AS "stepId", p.task_id::text AS "taskId", p.paper_code AS code,
        p.requirement::text AS requirement, p.config
      FROM task_papers p JOIN student_checklist_tasks ct ON ct.task_id = p.task_id
      WHERE ${member}
      ORDER BY p.task_step_id, (p.config->>'order')::numeric NULLS LAST, p.paper_code`),
  );
  const [session] = z.array(z.object({ testDate: z.string(), scoreReleaseOn: z.string() })).parse(
    await run(sql`
      SELECT ts.test_date::text AS "testDate", ts.score_release_on::text AS "scoreReleaseOn"
      FROM step_records r JOIN topik_sessions ts ON ts.id::text = r.details->>'sessionId'
      WHERE r.journey_id = ${h.journeyId} AND r.kind = 'topik_registration'
      ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1`),
  );

  // Attempts only where a paper can be open (locked steps are reported as locked).
  const lockedTasks = new Set(tasks.filter((t) => t.status === "locked").map((t) => t.id));
  const reader = sqlReviewReader(run);
  const attempts: Record<string, StepAttempt[]> = {};
  const derived: Record<string, Record<string, PaperStatus>> = {};
  for (const step of steps) {
    const stepPapers = papers.filter((p) => p.stepId === step.id);
    if ((stepPapers.length === 0 && step.kind !== "upload") || step.status === "locked" || lockedTasks.has(step.taskId)) continue;
    const rows = z.array(attemptRow).parse(await reader.attempts(step.id));
    attempts[step.id] = rows;
    if (step.stepKey !== "visa-papers") continue;
    // Same derivation as the review read (evidence-review.ts datedPapers).
    const history: VisaAttempt[] = rows.map((a) => ({
      ...a,
      reviews: a.reviews.flatMap((r) => (r.paperCode ? [{ paperCode: r.paperCode, status: r.status }] : [])),
    }));
    const facts = await loadVisaFacts(run, { journeyId: h.journeyId, checklistId: h.checklistId, stepId: step.id }, history);
    const visa = deriveVisa(stepPapers, history, facts, step.status === "completed");
    derived[step.id] = Object.fromEntries([...visa].map(([code, d]) => [code, d.status]));
  }
  return { ...base, checklist: { tasks, steps, papers, session: session ?? null, attempts, derived } };
}

export const sqlFileRequestStore = (run: RunSql, transact: Transact, now: () => number = Date.now): FileRequestStore => ({
  read: (studentId) => readRows(run, studentId, yangonDate(now())),
  locked: (studentId, fn) =>
    transact(async (tx) => {
      const locked = await tx(lockJourney(studentId));
      const rows = locked.length > 0 ? await readRows(tx, studentId, yangonDate(now())) : null;
      return fn(rows, async (stepId, dueAt) => {
        await tx(sql`UPDATE task_steps SET due_at = ${dueAt}::timestamptz WHERE id = ${stepId}::uuid`);
      });
    }),
  restoreDue: (studentId, stepId, expected, previous, options) =>
    transact(async (tx) => {
      await tx(lockJourney(studentId));
      if (options?.refuseDeactivated) await assertStudentActive(tx, studentId);
      const rows = await tx(sql`
        UPDATE task_steps s SET due_at = ${previous}::timestamptz
        FROM student_checklist_tasks ct JOIN student_journeys j
          ON j.id = ct.journey_id AND j.active_checklist_id = ct.checklist_id
        WHERE s.id = ${stepId}::uuid AND ct.task_id = s.task_id AND j.student_id = ${studentId}::int
          AND j.status = 'active' AND s.due_at = ${expected}::timestamptz
        RETURNING s.id`);
      return rows.length > 0;
    }),
});

const secret = () => {
  const value = process.env.STREAM_API_SECRET;
  if (!value) throw new Error("STREAM_API_SECRET is required");
  return value;
};
let gateway: ActionGateway | null = null;

/** The app's wiring: Neon, Stream from env. */
export const fileRequestDeps = (getStaff: GetStaff): Deps => ({
  getStaff,
  store: sqlFileRequestStore(runDb, dbTransact),
  gateway: () => (gateway ??= streamActionGateway()),
  ensureChannel: (studentId) => chat.ensureStudentChannel(studentId),
  secret,
  now: Date.now,
  log: (line) => console.error(line),
});
