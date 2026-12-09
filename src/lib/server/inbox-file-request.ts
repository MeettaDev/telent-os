import "server-only";
import { z } from "zod";
import { chatActionSchema, type ChatAction } from "@/features/inbox/lib/chat-actions";
import type { RequestableFilesPage } from "@/features/inbox/lib/inbox-contract";
import { channelIdOf, chat } from "./chat";
import {
  chatActionMessageId,
  fileRequestText,
  sendCardToStudent,
  type ActionGateway,
  type StoredCard,
} from "./chat-actions";
import { yangonDate } from "./consultation-slots";
import { requestableFiles, type FileRequestStore } from "./inbox-file-request-rules";
import { sqlFileRequestStore } from "./inbox-file-request-sql";
import { dbTransact, runDb } from "./sql";
import { errorTag, secret, streamActionGateway } from "./stream-gateway";
import { isStudentDeactivated } from "./student-active";

// Ask for a file (13.4, mobile doc "Edge-case decisions"): the drawer read, askForFile and
// undoFileRequest. The rule is inbox-file-request-rules.ts, the SQL inbox-file-request-sql.ts.
// The request writes task_steps.due_at (23:59:59 Yangon) under the journey lock, commits, then
// posts the staff member's own card.

type GetStaff = () => Promise<{ userId: number } | null>;

// The response shapes live in the client-safe contract module; the server types come from it.
export type { RequestableFile, RequestableFilesPage, RequestableReason } from "@/features/inbox/lib/inbox-contract";
export type { FileRequestStore, FileRows, StepAttempt } from "./inbox-file-request-rules";
export { requestableFiles } from "./inbox-file-request-rules";
export { sqlFileRequestStore } from "./inbox-file-request-sql";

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

const headers = { "Cache-Control": "no-store" };
// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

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
      const sent = await sendCardToStudent(stream, deps.ensureChannel, input.studentId, { id: messageId, text, userId: author, action });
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
