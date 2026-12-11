import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createPastExamUploadInputSchema,
  pastExamIdInputSchema,
  pastExamRowSchema,
  savePastExamInputSchema,
  type CreatePastExamUploadInput,
  type CreatePastExamUploadResult,
  type DeletePastExamResult,
  type PastExamFields,
  type PastExamFileLinkResult,
  type PastExamIdInput,
  type PastExamList,
  type SavePastExamInput,
  type SavePastExamResult,
} from "@/features/topik-calendar/schema";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { defaultR2, defaultR2Writer, viewLink, type ObjectHead, type R2Reader, type R2Writer } from "./r2";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { STAFF_FILE_MAX_BYTES, STAFF_PENDING_MAX, fileTypeIssue, finalKey, sqlStaffUploadStore, stagingKey } from "./staff-uploads";

// Past TOPIK exams (09.5, feature doc 09 "09.5"): staff-entered history with one optional file. Changes
// no step; students never read it. Upload: a topik_past_exam_files row plus a presigned PUT to
// staging/<id>; Save locks the file row, HEADs and copies the staged object to its final key and
// stamps completed_at in the same transaction. Unlinked rows older than 24 h are swept at the start of
// the next upload. storage_key holds the student's name: built here, never returned or logged.

const sql = Prisma.sql;
const TASK_FOLDER = "topik-past";
export const PAST_EXAMS_PAGE_SIZE = 50;

export type StoredFile = {
  id: string;
  studentId: number;
  storageKey: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: number;
  completed: boolean;
};
export type StoredExam = {
  id: string;
  studentId: number;
  examLabel: string;
  testDate: string;
  level: number | null;
  totalScore: number | null;
  fileId: string | null;
  version: number;
  createdBy: number;
  updatedBy: number | null;
};
export type LockedFile = StoredFile & { linkedExam: { id: string; createdBy: number; studentId: number } | null };

export type PastExamTx = {
  /** A users row with role 'student' (deactivated allowed: history). */
  isStudent(studentId: number): Promise<boolean>;
  /** The file rows FOR UPDATE, in id order (one lock order for every save); missing ids left out. */
  lockFiles(ids: string[]): Promise<LockedFile[]>;
  /** The exam's file id, no lock; undefined: no such exam for this student. */
  examFileId(id: string, studentId: number): Promise<string | null | undefined>;
  /** The exam row FOR UPDATE (after its files), scoped to the student. */
  lockExam(id: string, studentId: number): Promise<{ version: number; fileId: string | null } | null>;
  completeFile(id: string): Promise<void>;
  insertExam(v: PastExamFields, userId: number): Promise<string>;
  updateExam(id: string, v: PastExamFields, userId: number): Promise<void>;
  /** Deletes an unlinked file row; its storage key, or null. */
  deleteFile(id: string): Promise<string | null>;
  /** Locks the exam's file row (file before exam, as a save), then deletes the exam. */
  deleteExam(id: string): Promise<{ studentId: number; fileId: string | null } | null>;
};

export type PastExamStore = {
  transact<T>(fn: (tx: PastExamTx) => Promise<T>): Promise<T>;
  list(page: number, studentId?: number): Promise<PastExamList>;
  isStudent(studentId: number): Promise<boolean>;
  folder(studentId: number): Promise<string>;
  /** The student's file rows no exam links. */
  pendingCount(studentId: number): Promise<number>;
  insertFile(f: Omit<StoredFile, "completed">): Promise<void>;
  /** A file row and its link, no lock (the save's R2 move runs before its transaction). */
  file(id: string): Promise<LockedFile | null>;
  /** Removes unlinked rows older than 24 h a save doesn't hold, row by row; their ids and keys (objects not touched). */
  sweep(): Promise<{ id: string; storageKey: string }[]>;
  examFile(examId: string): Promise<{ id: string; storageKey: string; mimeType: string } | null>;
};

// --- errors ---------------------------------------------------------------------------------------

/** The SQLSTATE of a plain driver error or the Prisma adapter's cause. */
const pgCode = (error: unknown) =>
  prop(prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"), "originalCode") ?? prop(error, "code");
/** Another writer held the rows past lock_timeout, or a deadlock victim: reload and retry. */
const isBusy = (error: unknown) => ["55P03", "40P01"].includes(String(pgCode(error)));

// --- SQL store --------------------------------------------------------------------------------------

const iso = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());
const date = (column: string) => sql`to_char(${Prisma.raw(column)}, 'YYYY-MM-DD')`;
const unlinked = (alias: string) =>
  sql`NOT EXISTS (SELECT 1 FROM topik_past_exams e WHERE e.file_id = ${Prisma.raw(alias)}.id)`;
const lockTimeout = sql`SELECT set_config('lock_timeout', '5s', true) AS lock_timeout`;

const listRow = z.object({
  id: z.string(),
  studentId: z.number().int(),
  name: z.string().nullable(),
  studentActive: z.boolean(),
  examLabel: z.string(),
  testDate: z.string(),
  level: z.number().int().nullable(),
  totalScore: z.number().int().nullable(),
  fileId: z.string().nullable(),
  fileName: z.string().nullable(),
  fileMimeType: z.string().nullable(),
  addedBy: z.string().nullable(),
  createdAt: iso,
  version: z.number().int(),
});

const isStudentSql = (run: RunSql) => async (studentId: number) =>
  (await run(sql`SELECT 1 FROM users WHERE id = ${studentId}::int AND role = 'student'`)).length > 0;

/** The file rows with their links; `lock`: FOR UPDATE in id order (one lock order for every save). */
async function readFiles(run: RunSql, ids: string[], lock: boolean): Promise<LockedFile[]> {
  if (ids.length === 0) return [];
  if (lock) await run(lockTimeout);
  const rows = await run(sql`
    SELECT f.id::text, f.student_id AS "studentId", f.storage_key AS "storageKey", f.name,
      f.mime_type AS "mimeType", f.size_bytes::int AS "sizeBytes", f.uploaded_by AS "uploadedBy",
      f.completed_at IS NOT NULL AS completed
    FROM topik_past_exam_files f WHERE f.id = ANY(${ids}::uuid[]) ORDER BY f.id ${lock ? sql`FOR UPDATE` : sql``}`);
  const files = z
    .array(z.object({
      id: z.string(), studentId: z.number().int(), storageKey: z.string(), name: z.string(), mimeType: z.string(),
      sizeBytes: z.number().int(), uploadedBy: z.number().int(), completed: z.boolean(),
    }))
    .parse(rows);
  // Its own statement after the locks: sees an exam committed by a save we waited on.
  const links = z
    .array(z.object({ id: z.string(), fileId: z.string(), createdBy: z.number().int(), studentId: z.number().int() }))
    .parse(
      await run(sql`
        SELECT e.id::text, e.file_id::text AS "fileId", e.created_by AS "createdBy", e.student_id AS "studentId"
        FROM topik_past_exams e WHERE e.file_id = ANY(${ids}::uuid[])`),
    );
  return files.map((f) => {
    const link = links.find((l) => l.fileId === f.id);
    return { ...f, linkedExam: link ? { id: link.id, createdBy: link.createdBy, studentId: link.studentId } : null };
  });
}

export function sqlPastExamTx(run: RunSql): PastExamTx {
  return {
    isStudent: isStudentSql(run),
    lockFiles: (ids) => readFiles(run, ids, true),
    async examFileId(id, studentId) {
      const [row] = await run(sql`
        SELECT file_id::text AS "fileId" FROM topik_past_exams WHERE id = ${id}::uuid AND student_id = ${studentId}::int`);
      return row ? z.object({ fileId: z.string().nullable() }).parse(row).fileId : undefined;
    },
    async lockExam(id, studentId) {
      await run(lockTimeout);
      const [row] = await run(sql`
        SELECT version, file_id::text AS "fileId" FROM topik_past_exams
        WHERE id = ${id}::uuid AND student_id = ${studentId}::int FOR UPDATE`);
      return row ? z.object({ version: z.number().int(), fileId: z.string().nullable() }).parse(row) : null;
    },
    async completeFile(id) {
      await run(sql`
        UPDATE topik_past_exam_files SET completed_at = COALESCE(completed_at, now()) WHERE id = ${id}::uuid RETURNING id`);
    },
    async insertExam(v, userId) {
      const [row] = await run(sql`
        INSERT INTO topik_past_exams (student_id, exam_label, test_date, level, total_score, file_id, created_by)
        VALUES (${v.studentId}::int, ${v.examLabel}, ${v.testDate}::date, ${v.level}::smallint,
          ${v.totalScore}::smallint, ${v.fileId}::uuid, ${userId}::int)
        RETURNING id::text`);
      return z.object({ id: z.string() }).parse(row).id;
    },
    async updateExam(id, v, userId) {
      // studentId is fixed: the WHERE pins it (lockExam already checked the row and version).
      await run(sql`
        UPDATE topik_past_exams SET exam_label = ${v.examLabel}, test_date = ${v.testDate}::date,
          level = ${v.level}::smallint, total_score = ${v.totalScore}::smallint, file_id = ${v.fileId}::uuid,
          version = version + 1, updated_by = ${userId}::int, updated_at = now()
        WHERE id = ${id}::uuid AND student_id = ${v.studentId}::int RETURNING id`);
    },
    async deleteFile(id) {
      const [row] = await run(sql`
        DELETE FROM topik_past_exam_files f WHERE f.id = ${id}::uuid AND ${unlinked("f")}
        RETURNING f.storage_key AS "storageKey"`);
      return row ? z.object({ storageKey: z.string() }).parse(row).storageKey : null;
    },
    async deleteExam(id) {
      await run(lockTimeout);
      await run(sql`
        SELECT f.id FROM topik_past_exam_files f JOIN topik_past_exams e ON e.file_id = f.id
        WHERE e.id = ${id}::uuid FOR UPDATE OF f`);
      const [row] = await run(sql`
        DELETE FROM topik_past_exams WHERE id = ${id}::uuid
        RETURNING student_id AS "studentId", file_id::text AS "fileId"`);
      return row ? z.object({ studentId: z.number().int(), fileId: z.string().nullable() }).parse(row) : null;
    },
  };
}

export function sqlPastExamStore(run: RunSql, transact: Transact): PastExamStore {
  return {
    transact: (fn) => transact((tx) => fn(sqlPastExamTx(tx))),
    isStudent: isStudentSql(run),
    folder: (studentId) => sqlStaffUploadStore(run).folder(studentId),
    async list(page, studentId) {
      const filter = studentId === undefined ? sql`` : sql`WHERE e.student_id = ${studentId}::int`;
      const [count] = await run(sql`SELECT count(*)::int AS n FROM topik_past_exams e ${filter}`);
      const rows = await run(sql`
        SELECT e.id::text, e.student_id AS "studentId", su.name::text AS name, su."deactivatedAt" IS NULL AS "studentActive",
          e.exam_label AS "examLabel", ${date("e.test_date")} AS "testDate", e.level::int AS level,
          e.total_score::int AS "totalScore", f.id::text AS "fileId", f.name AS "fileName", f.mime_type AS "fileMimeType",
          cb.name::text AS "addedBy", e.created_at AS "createdAt", e.version
        FROM topik_past_exams e JOIN users su ON su.id = e.student_id JOIN users cb ON cb.id = e.created_by
          LEFT JOIN topik_past_exam_files f ON f.id = e.file_id
        ${filter}
        ORDER BY e.test_date DESC, e.id
        LIMIT ${PAST_EXAMS_PAGE_SIZE} OFFSET ${(page - 1) * PAST_EXAMS_PAGE_SIZE}`);
      return {
        rows: z.array(listRow).parse(rows).map((r) =>
          pastExamRowSchema.parse({
            id: r.id,
            studentId: r.studentId,
            name: r.name ?? "",
            studentActive: r.studentActive,
            examLabel: r.examLabel,
            testDate: r.testDate,
            level: r.level,
            totalScore: r.totalScore,
            file: r.fileId && r.fileName && r.fileMimeType ? { id: r.fileId, name: r.fileName, mimeType: r.fileMimeType } : null,
            addedBy: { name: r.addedBy ?? "" },
            createdAt: r.createdAt,
            version: r.version,
          }),
        ),
        total: z.object({ n: z.number().int() }).parse(count).n,
        page,
        pageSize: PAST_EXAMS_PAGE_SIZE,
      };
    },
    async pendingCount(studentId) {
      const [row] = await run(sql`
        SELECT count(*)::int AS n FROM topik_past_exam_files f WHERE f.student_id = ${studentId}::int AND ${unlinked("f")}`);
      return z.object({ n: z.number().int() }).parse(row).n;
    },
    file: async (id) => (await readFiles(run, [id], false))[0] ?? null,
    async insertFile(f) {
      await run(sql`
        INSERT INTO topik_past_exam_files (id, student_id, storage_key, name, mime_type, size_bytes, uploaded_by)
        VALUES (${f.id}::uuid, ${f.studentId}::int, ${f.storageKey}, ${f.name}, ${f.mimeType}, ${f.sizeBytes},
          ${f.uploadedBy}::int)`);
    },
    async sweep() {
      const candidates = z.array(z.object({ id: z.string() })).parse(
        await run(sql`
          SELECT c.id::text FROM topik_past_exam_files c
          WHERE c.created_at < now() - interval '24 hours' AND ${unlinked("c")}
          ORDER BY c.created_at LIMIT 50 FOR UPDATE SKIP LOCKED`),
      );
      // Row by row (each its own statement): a row a save holds is skipped, and a save that linked it
      // first (23503) skips only that row (meetta-v3 deleteOrphanRow).
      const removed: { id: string; storageKey: string }[] = [];
      for (const { id } of candidates) {
        try {
          const [row] = await run(sql`
            DELETE FROM topik_past_exam_files f
            WHERE f.id = (SELECT c.id FROM topik_past_exam_files c WHERE c.id = ${id}::uuid FOR UPDATE SKIP LOCKED)
              AND f.created_at < now() - interval '24 hours' AND ${unlinked("f")}
            RETURNING f.id::text, f.storage_key AS "storageKey"`);
          if (row) removed.push(z.object({ id: z.string(), storageKey: z.string() }).parse(row));
        } catch (error) {
          if (pgCode(error) !== "23503") throw error;
        }
      }
      return removed;
    },
    async examFile(examId) {
      const [row] = await run(sql`
        SELECT f.id::text, f.storage_key AS "storageKey", f.mime_type AS "mimeType"
        FROM topik_past_exams e JOIN topik_past_exam_files f ON f.id = e.file_id WHERE e.id = ${examId}::uuid`);
      return row ? z.object({ id: z.string(), storageKey: z.string(), mimeType: z.string() }).parse(row) : null;
    },
  };
}

export const dbPastExamStore = sqlPastExamStore(runDb, dbTransact);

/** A student's past exams for the Long-term goals card, newest test date first (file key for signing). */
export async function pastExamsOf(run: RunSql, studentId: number) {
  const rows = await run(sql`
    SELECT e.id::text, e.exam_label AS "examLabel", ${date("e.test_date")} AS "testDate", e.level::int AS level,
      e.total_score::int AS "totalScore", f.id::text AS "fileId", f.name AS "fileName", f.mime_type AS "mimeType",
      f.storage_key AS "storageKey"
    FROM topik_past_exams e LEFT JOIN topik_past_exam_files f ON f.id = e.file_id
    WHERE e.student_id = ${studentId}::int
    ORDER BY e.test_date DESC, e.id`);
  return z
    .array(z.object({
      id: z.string(), examLabel: z.string(), testDate: z.string(), level: z.number().int().nullable(),
      totalScore: z.number().int().nullable(), fileId: z.string().nullable(), fileName: z.string().nullable(),
      mimeType: z.string().nullable(), storageKey: z.string().nullable(),
    }))
    .parse(rows)
    .map((r) => ({
      id: r.id,
      examLabel: r.examLabel,
      testDate: r.testDate,
      level: r.level,
      totalScore: r.totalScore,
      file: r.fileId && r.fileName && r.mimeType && r.storageKey
        ? { id: r.fileId, name: r.fileName, mimeType: r.mimeType, storageKey: r.storageKey }
        : null,
    }));
}
export type PastExamFact = Awaited<ReturnType<typeof pastExamsOf>>[number];

// --- actions ----------------------------------------------------------------------------------------

type LogError = (line: string, error: unknown) => void;

export function createPastExamActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: PastExamStore;
  r2?: () => R2Writer;
  reader?: () => R2Reader;
  log: (line: string) => void;
  logError: LogError;
  newId?: () => string;
}) {
  const writer = deps.r2 ?? defaultR2Writer;
  const r2Down = new Error("r2 unavailable");
  const call = <T>(fileId: string, op: () => Promise<T>) =>
    op().catch((error: unknown) => {
      deps.logError(`topik_past_exam.r2_failed file=${fileId}`, error);
      throw r2Down;
    });

  /** Best effort after commit: a failed delete is logged by file id and left (accepted). */
  async function removeObjects(r2: R2Writer | null, objects: { fileId: string; key: string }[]) {
    if (!r2) return;
    for (const o of objects)
      await r2.remove(o.key).catch((error: unknown) => deps.logError(`topik_past_exam.object_delete_failed file=${o.fileId}`, error));
  }
  const objectsOf = (fileId: string, storageKey: string) => [
    { fileId, key: storageKey },
    { fileId, key: stagingKey(fileId) },
  ];
  const tryWriter = () => {
    try {
      return writer();
    } catch {
      return null;
    }
  };

  /** The staged object fits the row → copied to the final key (or a parallel save already copied it). */
  async function moveStaged(r2: R2Writer, file: LockedFile) {
    const fits = (h: ObjectHead | null): h is ObjectHead =>
      !!h && h.size === file.sizeBytes && h.contentType.toLowerCase() === file.mimeType;
    const head = await call(file.id, () => r2.head(stagingKey(file.id)));
    const copied = fits(head) && (await call(file.id, () => r2.copy(stagingKey(file.id), file.storageKey, head.etag)));
    return copied || fits(await call(file.id, () => r2.head(file.storageKey)));
  }

  return {
    async createPastExamUpload(input: CreatePastExamUploadInput): Promise<CreatePastExamUploadResult> {
      const { userId } = await deps.requireStaff();
      const parsed = createPastExamUploadInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const { studentId, name, mimeType, sizeBytes } = parsed.data;
      if (fileTypeIssue(name, mimeType)) return { ok: false, error: "UNSUPPORTED_TYPE" };
      if (sizeBytes > STAFF_FILE_MAX_BYTES) return { ok: false, error: "FILE_TOO_LARGE" };
      if (!(await deps.store.isStudent(studentId))) return { ok: false, error: "NOT_FOUND" };
      const r2 = tryWriter();
      if (!r2) return { ok: false, error: "UNAVAILABLE" };
      try {
        const swept = await deps.store.sweep();
        if (swept.length > 0) deps.log(`topik_past_exam.sweep removed=${swept.length}`);
        await removeObjects(r2, swept.flatMap((s) => objectsOf(s.id, s.storageKey)));
      } catch (error) {
        deps.logError("topik_past_exam.sweep_failed", error);
      }
      if ((await deps.store.pendingCount(studentId)) >= STAFF_PENDING_MAX) return { ok: false, error: "TOO_MANY_PENDING" };
      const id = (deps.newId ?? randomUUID)();
      const folder = await deps.store.folder(studentId);
      await deps.store.insertFile({
        id, studentId, storageKey: finalKey(folder, TASK_FOLDER, id, mimeType), name, mimeType, sizeBytes, uploadedBy: userId,
      });
      const link = await r2.presignPut(stagingKey(id), { contentType: mimeType, contentLength: sizeBytes });
      return { ok: true, fileId: id, upload: { url: link.url, method: "PUT", headers: { "content-type": mimeType }, expiresAt: link.expiresAt } };
    },

    async savePastExam(input: SavePastExamInput): Promise<SavePastExamResult> {
      const { userId } = await deps.requireStaff();
      const parsed = savePastExamInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const v = parsed.data;
      const r2 = v.fileId ? tryWriter() : null;
      if (v.fileId && !r2) return { ok: false, error: "UNAVAILABLE" };
      const after: { fileId: string; key: string }[] = [];
      try {
        // R2 first, outside the transaction (no network under row locks); the copy is idempotent, so a
        // retry or a parallel save copies again harmlessly. The transaction re-checks the rows.
        let moved = false;
        if (v.fileId !== null && r2) {
          const pre = await deps.store.file(v.fileId);
          if (pre && pre.studentId === v.studentId && !pre.linkedExam && !pre.completed) {
            if (!(await moveStaged(r2, pre))) return { ok: false, error: "UPLOAD_MISMATCH" };
            moved = true;
          }
        }
        const out = await deps.store.transact(async (tx): Promise<SavePastExamResult> => {
          if (!(await tx.isStudent(v.studentId))) return { ok: false, error: "NOT_FOUND" };
          let oldFileId: string | null = null;
          if (v.id !== undefined) {
            const current = await tx.examFileId(v.id, v.studentId);
            if (current === undefined) return { ok: false, error: "NOT_FOUND" };
            oldFileId = current;
          }
          // Files first (in id order), then the exam: the delete and the sweep take the same order.
          const ids = [v.fileId, oldFileId].filter((id): id is string => id !== null);
          const locked = await tx.lockFiles([...new Set(ids)]);
          const file = v.fileId === null ? null : (locked.find((f) => f.id === v.fileId) ?? null);
          if (v.fileId !== null) {
            if (!file || file.studentId !== v.studentId) return { ok: false, error: "UPLOAD_MISMATCH" };
            if (file.linkedExam && v.id === undefined)
              // A double Save or a retry: the exam this staff member just created with this file.
              return file.linkedExam.createdBy === userId
                ? { ok: true, id: file.linkedExam.id, replayed: true }
                : { ok: false, error: "UPLOAD_MISMATCH" };
            if (file.linkedExam && file.linkedExam.id !== v.id) return { ok: false, error: "UPLOAD_MISMATCH" };
          }
          if (v.id !== undefined) {
            const exam = await tx.lockExam(v.id, v.studentId);
            if (!exam) return { ok: false, error: "NOT_FOUND" };
            if (exam.version !== v.expectedVersion || exam.fileId !== oldFileId) return { ok: false, error: "STALE_VERSION" };
          }
          if (file && !file.linkedExam && !file.completed) {
            if (!moved) return { ok: false, error: "UPLOAD_MISMATCH" };
            await tx.completeFile(file.id);
            after.push({ fileId: file.id, key: stagingKey(file.id) });
          }
          const id = v.id ?? (await tx.insertExam(v, userId));
          if (v.id !== undefined) await tx.updateExam(v.id, v, userId);
          if (oldFileId !== null && oldFileId !== v.fileId) {
            const key = await tx.deleteFile(oldFileId);
            if (key) after.push(...objectsOf(oldFileId, key));
          }
          deps.log(
            `topik_past_exam.${v.id === undefined ? "create" : "update"} actor=${userId} exam=${id} student=${v.studentId} file=${v.fileId ?? "none"}`,
          );
          return { ok: true, id, replayed: false };
        });
        if (out.ok) await removeObjects(r2 ?? tryWriter(), after);
        return out;
      } catch (error) {
        if (error === r2Down) return { ok: false, error: "UNAVAILABLE" };
        // The file row went (swept) between the lock-free checks and the link: upload again.
        if (pgCode(error) === "23503") return { ok: false, error: "UPLOAD_MISMATCH" };
        // A create has no version to reload: "try again".
        if (isBusy(error)) return { ok: false, error: v.id === undefined ? "UNAVAILABLE" : "STALE_VERSION" };
        throw error;
      }
    },

    async deletePastExam(input: PastExamIdInput): Promise<DeletePastExamResult> {
      const { userId } = await deps.requireStaff();
      const parsed = pastExamIdInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const { id } = parsed.data;
      try {
        const gone = await deps.store.transact(async (tx) => {
          const exam = await tx.deleteExam(id);
          if (!exam) return null;
          const key = exam.fileId ? await tx.deleteFile(exam.fileId) : null;
          deps.log(`topik_past_exam.delete actor=${userId} exam=${id} student=${exam.studentId} file=${exam.fileId ?? "none"}`);
          return exam.fileId && key ? objectsOf(exam.fileId, key) : [];
        });
        if (!gone) return { ok: false, error: "NOT_FOUND" };
        await removeObjects(gone.length ? tryWriter() : null, gone);
        return { ok: true };
      } catch (error) {
        if (isBusy(error)) return { ok: false, error: "STALE_VERSION" };
        throw error;
      }
    },

    async pastExamFileLink(input: PastExamIdInput): Promise<PastExamFileLinkResult> {
      await deps.requireStaff();
      const parsed = pastExamIdInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const file = await deps.store.examFile(parsed.data.id);
      if (!file) return { ok: false, error: "NOT_FOUND" };
      const link = await viewLink(file.id, file.storageKey, file.mimeType, deps.reader ?? defaultR2, deps.logError);
      return link.url && link.expiresAt ? { ok: true, url: link.url, expiresAt: link.expiresAt } : { ok: false, error: "UNAVAILABLE" };
    },
  };
}

export type PastExamActions = ReturnType<typeof createPastExamActions>;

// --- route ------------------------------------------------------------------------------------------

const headers = { "Cache-Control": "no-store" };
const listParams = z.strictObject({
  page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number).optional(),
  studentId: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647)).optional(),
});

/** GET /api/topik-sessions/past-exams?page=&studentId=: staff only (401), no-store; bad or unknown params → 400. */
export async function pastExamsResponse(
  params: URLSearchParams,
  deps: { getStaff: () => Promise<{ userId: number } | null>; list: PastExamStore["list"] },
): Promise<Response> {
  if (!(await deps.getStaff())) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const keys = [...params.keys()];
  const parsed = listParams.safeParse(Object.fromEntries(params));
  if (!parsed.success || new Set(keys).size !== keys.length)
    return Response.json({ error: "invalid" }, { status: 400, headers });
  return Response.json(await deps.list(parsed.data.page ?? 1, parsed.data.studentId), { headers });
}
