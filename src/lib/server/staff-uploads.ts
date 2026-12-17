import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "./generated/prisma/client";
import { defaultR2Writer, type ObjectHead, type R2Writer } from "./r2";
import { runDb, type RunSql } from "./sql";
import { paperStepOpen, staffPaperUploadStep, staffSendStep, staffUploadStep } from "./staff-upload-steps";

// Staff file upload (09.0, feature doc 09 "Staff file upload"): a staff member uploads a file for a
// step record (tuition invoice, Certificate of Admission, area 10.2). Same storage rules as the
// student upload (meetta-v3 server/evidence): a row in evidence_files (uploaded_by = staff), a
// presigned PUT to staging/<id>, then complete copies it to the student's folder
// students/<folder>/<taskKey>/<id>.<ext> and stamps completed_at. The R2 keys are built here, never
// taken from the client. Files are linked to a record through step_record_files (step-records.ts);
// an unattached one is removed by the meetta-v3 24 h cleanup.

/**
 * Staff file steps: acceptance-tuition (a step record's files, by key) and every step staffUploadStep
 * accepts (28.3 TOPIK and Bank balance, 36.1 review uploads), which take the step's own file rules
 * (config formats / maxFileBytes), as the student's upload.
 */
const RECORD_FILE_STEP = "acceptance-tuition";
/** Open for a staff upload: a waiting student send (submitted) is replaced on confirm (28.3). */
const UPLOAD_OPEN = ["current", "changes_requested", "submitted"];
export const STAFF_FILE_MAX_BYTES = 25 * 1024 * 1024;
/** Unfinished staff uploads allowed on one step at a time (the 24 h cleanup removes them). */
export const STAFF_PENDING_MAX = 10;

/** Allowed types and the extensions a file name may have for each (meetta-v3 rules.ts list). */
const types: Record<string, { ext: string; names: readonly string[] }> = {
  "image/jpeg": { ext: "jpg", names: ["jpg", "jpeg"] },
  "image/png": { ext: "png", names: ["png"] },
  "image/heic": { ext: "heic", names: ["heic"] },
  "image/webp": { ext: "webp", names: ["webp"] },
  "application/pdf": { ext: "pdf", names: ["pdf"] },
};

export const createStaffUploadSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  stepId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  mimeType: z.string().toLowerCase(),
  sizeBytes: z.number().int().positive(),
});
export const completeStaffUploadSchema = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  fileId: z.uuid(),
});
export type CreateStaffUploadInput = z.input<typeof createStaffUploadSchema>;
export type CompleteStaffUploadInput = z.input<typeof completeStaffUploadSchema>;

export type StaffUploadCode =
  | "UNAUTHORIZED"
  | "INVALID"
  | "NOT_FOUND"
  | "STEP_NOT_OPEN"
  | "UNSUPPORTED_TYPE"
  | "FILE_TOO_LARGE"
  | "UPLOAD_MISMATCH"
  | "TOO_MANY_PENDING"
  | "UNAVAILABLE"
  // 16.1: the student's account is closed.
  | "STUDENT_DEACTIVATED";
export type CreateStaffUploadResult =
  | {
      ok: true;
      fileId: string;
      upload: { url: string; method: "PUT"; headers: { "content-type": string }; expiresAt: string };
    }
  | { ok: false; code: StaffUploadCode };
export type CompleteStaffUploadResult =
  | { ok: true; file: { id: string; name: string; mimeType: string; sizeBytes: number; completedAt: string } }
  | { ok: false; code: StaffUploadCode };

/** A copied step's file rules (meetta-v3 rules.ts stepRules): formats → MIME types, maxFileBytes capped at the stored limit. */
const formatMimeTypes = { image: ["image/jpeg", "image/png", "image/heic", "image/webp"], pdf: ["application/pdf"] } as const;
const stepRulesSchema = z.object({
  formats: z.array(z.enum(["image", "pdf"])).default([]),
  maxFileBytes: z.number().int().positive().default(10 * 1024 * 1024),
});
export function evidenceStepRules(config: unknown) {
  const parsed = stepRulesSchema.safeParse(config ?? {});
  const rules = parsed.success ? parsed.data : { formats: [], maxFileBytes: 0 };
  return {
    formats: rules.formats,
    mimeTypes: rules.formats.flatMap((f) => [...formatMimeTypes[f]]) as string[],
    maxFileBytes: Math.min(rules.maxFileBytes, STAFF_FILE_MAX_BYTES),
  };
}

// --- naming (same as meetta-v3 server/evidence/rules.ts) ---------------------------------------

export function nameSlug(name: string | null | undefined) {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}
export const folderName = (userId: number, name: string | null | undefined) => {
  const slug = nameSlug(name);
  return slug ? `${userId}-${slug}` : String(userId);
};
export const folderOf = (storageKey: string) => /^students\/([^/]+)\//.exec(storageKey)?.[1] ?? null;
export const stagingKey = (fileId: string) => `staging/${fileId}`;
export const finalKey = (folder: string, taskKey: string, fileId: string, mimeType: string) =>
  `students/${folder}/${taskKey}/${fileId}.${types[mimeType]?.ext ?? "bin"}`;

/** The type is allowed and the name's extension fits it. */
export function fileTypeIssue(name: string, mimeType: string): "UNSUPPORTED_TYPE" | null {
  const type = types[mimeType];
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return type && ext && type.names.includes(ext) ? null : "UNSUPPORTED_TYPE";
}

// --- seams ---------------------------------------------------------------------------------------

export type { ObjectHead, R2Writer } from "./r2";

export type StaffStep = {
  id: string; taskId: string; taskKey: string; stepKey: string; journeyId: string; status: string;
  /** 36.1: task_steps.kind and completion (staffUploadStep). */
  kind: string; completion: string;
  /** The copied step's config (28.3 upload steps: formats, maxFileBytes). */
  config?: unknown;
  /** Status of application-result on the same task (null: none). */
  resultStatus: string | null;
  /** 36.2: status of topik:test on the same task (null: none); the TOPIK slip's fix window. */
  testStatus?: string | null;
  /** 36.2: status of topik:study on the same task (null: none); the first Register's slip. */
  studyStatus?: string | null;
  /** 16.1: the student carries the deactivated marker. */
  studentDeactivated: boolean;
};
export type StaffFile = {
  id: string;
  name: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  completedAt: string | null;
  uploadedBy: number;
};

export type StaffUploadStore = {
  /** The step on the student's active checklist (role student, active journey), or null. */
  step(studentId: number, stepId: string): Promise<StaffStep | null>;
  /** The student's folder: the one of their earliest stored file, else <id>-<name slug>. */
  folder(studentId: number): Promise<string>;
  /** Staff uploads on the step not completed yet. */
  pendingCount(stepId: string): Promise<number>;
  insert(file: Omit<StaffFile, "completedAt"> & { journeyId: string; taskId: string; taskStepId: string }): Promise<void>;
  /** A file on the student's journey uploaded by staff, or null. */
  file(studentId: number, fileId: string): Promise<(StaffFile & { studentDeactivated: boolean }) | null>;
  /** Stamps completed_at once; returns it. */
  complete(fileId: string): Promise<string | null>;
  /** Removes an unattached, incomplete row (a failed upload). */
  discard(fileId: string): Promise<void>;
};

const sql = Prisma.sql;
const iso = z.union([z.string(), z.date()]).transform((d) => new Date(d).toISOString());

export function sqlStaffUploadStore(run: RunSql): StaffUploadStore {
  return {
    async step(studentId, stepId) {
      const [row] = await run(sql`
        SELECT s.id::text, s.task_id::text AS "taskId", t.task_key AS "taskKey", s.step_key AS "stepKey",
          s.kind::text AS kind, s.completion::text AS completion, t.journey_id AS "journeyId", s.status::text AS status, s.config,
          (SELECT r.status::text FROM task_steps r WHERE r.task_id = t.id AND r.step_key = 'application-result'
            LIMIT 1) AS "resultStatus",
          (SELECT x.status::text FROM task_steps x WHERE x.task_id = t.id AND x.step_key = 'topik:test'
            LIMIT 1) AS "testStatus",
          (SELECT x.status::text FROM task_steps x WHERE x.task_id = t.id AND x.step_key = 'topik:study'
            LIMIT 1) AS "studyStatus", u."deactivatedAt" IS NOT NULL AS "studentDeactivated"
        FROM student_journeys j JOIN users u ON u.id = j.student_id AND u.role = 'student'
          JOIN student_checklist_tasks ct ON ct.checklist_id = j.active_checklist_id AND ct.journey_id = j.id
          JOIN tasks t ON t.id = ct.task_id
          JOIN task_steps s ON s.task_id = t.id
        WHERE j.student_id = ${studentId}::int AND j.status = 'active' AND s.id = ${stepId}::uuid`);
      return row
        ? z.object({
            id: z.string(), taskId: z.string(), taskKey: z.string(), stepKey: z.string(),
            kind: z.string(), completion: z.string(), journeyId: z.string(), status: z.string(), config: z.unknown(), resultStatus: z.string().nullable(),
            testStatus: z.string().nullable(),
            studyStatus: z.string().nullable(),
            studentDeactivated: z.boolean(),
          }).parse(row)
        : null;
    },
    async folder(studentId) {
      const [row] = await run(sql`
        SELECT u.name::text AS name, (SELECT e.storage_key FROM evidence_files e
            JOIN student_journeys j ON j.id = e.journey_id
          WHERE j.student_id = u.id AND e.storage_key LIKE 'students/%'
          ORDER BY e.created_at, e.id LIMIT 1) AS key
        FROM users u WHERE u.id = ${studentId}::int`);
      const r = z.object({ name: z.string().nullable(), key: z.string().nullable() }).parse(row ?? { name: null, key: null });
      return (r.key && folderOf(r.key)) || folderName(studentId, r.name);
    },
    async pendingCount(stepId) {
      const [row] = await run(sql`
        SELECT count(*)::int AS n FROM evidence_files e
          JOIN users s ON s.id = e.uploaded_by AND s.role IN ('admin', 'super_admin')
        WHERE e.task_step_id = ${stepId}::uuid AND e.completed_at IS NULL`);
      return z.object({ n: z.number().int() }).parse(row).n;
    },
    async insert(f) {
      await run(sql`
        INSERT INTO evidence_files (id, journey_id, task_id, task_step_id, storage_key, name, mime_type,
          size_bytes, uploaded_by)
        VALUES (${f.id}::uuid, ${f.journeyId}, ${f.taskId}::uuid, ${f.taskStepId}::uuid, ${f.storageKey},
          ${f.name}, ${f.mimeType}, ${f.sizeBytes}, ${f.uploadedBy}::int)`);
    },
    async file(studentId, fileId) {
      const [row] = await run(sql`
        SELECT e.id::text, e.name, e.storage_key AS "storageKey", e.mime_type AS "mimeType",
          e.size_bytes::int AS "sizeBytes", e.completed_at AS "completedAt", e.uploaded_by AS "uploadedBy",
          (SELECT st."deactivatedAt" IS NOT NULL FROM users st WHERE st.id = j.student_id) AS "studentDeactivated"
        FROM evidence_files e JOIN student_journeys j ON j.id = e.journey_id
          JOIN users s ON s.id = e.uploaded_by AND s.role IN ('admin', 'super_admin')
        WHERE e.id = ${fileId}::uuid AND j.student_id = ${studentId}::int`);
      return row
        ? z.object({
            id: z.string(), name: z.string(), storageKey: z.string(), mimeType: z.string(),
            sizeBytes: z.number().int(), completedAt: iso.nullable(), uploadedBy: z.number().int(),
            studentDeactivated: z.boolean(),
          }).parse(row)
        : null;
    },
    async complete(fileId) {
      const [row] = await run(sql`
        UPDATE evidence_files SET completed_at = COALESCE(completed_at, now())
        WHERE id = ${fileId}::uuid RETURNING completed_at AS "completedAt"`);
      return row ? z.object({ completedAt: iso }).parse(row).completedAt : null;
    },
    async discard(fileId) {
      await run(sql`
        DELETE FROM evidence_files e WHERE e.id = ${fileId}::uuid AND e.completed_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM submission_file f WHERE f.evidence_file_id = e.id)
          AND NOT EXISTS (SELECT 1 FROM step_record_files f WHERE f.evidence_file_id = e.id)`);
    },
  };
}

/**
 * 36.2: a complete-on-send step stages a staff file only while current; topik:register also while it is
 * locked only because Study is current (the staff Register marks Study done) and in the 28.2 fix window
 * (Register completed, Test not completed). recordTopikStudent re-checks under the lock.
 */
const sendOpen = (step: StaffStep) =>
  step.status === "current" ||
  (step.stepKey === "topik:register" &&
    ((step.status === "locked" && step.studyStatus === "current") ||
      (step.status === "completed" && !!step.testStatus && step.testStatus !== "completed")));

// --- actions -------------------------------------------------------------------------------------

type GetStaff = () => Promise<{ userId: number } | null>;
type Deps = { getStaff: GetStaff; store?: StaffUploadStore; r2?: () => R2Writer; newId?: () => string };
const fail = <T extends { ok: false; code: StaffUploadCode }>(code: StaffUploadCode) => ({ ok: false, code }) as T;

/** Step 1: a row and a presigned PUT to staging. Staff only; the step must be open on the active checklist. */
export async function createStaffUpload(input: unknown, deps: Deps): Promise<CreateStaffUploadResult> {
  const staff = await deps.getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = createStaffUploadSchema.safeParse(input);
  if (!parsed.success) return fail("INVALID");
  const { studentId, stepId, name, mimeType, sizeBytes } = parsed.data;
  const store = deps.store ?? sqlStaffUploadStore(runDb);
  const step = await store.step(studentId, stepId);
  const record = step?.stepKey === RECORD_FILE_STEP;
  const send = !!step && staffSendStep(step);
  // 36.3: Legalized stages and Visa papers, under the student's open rule (the action re-checks a waiting Visa send).
  const paper = !!step && staffPaperUploadStep(step);
  if (!step || !(record || send || paper || staffUploadStep(step))) return fail("NOT_FOUND");
  // 16.1: a plain read, no lock: an upload is only staged; the record that attaches it is refused
  // under the journey lock (step-records), and the 24 h cleanup removes an unattached row.
  if (step.studentDeactivated) return fail("STUDENT_DEACTIVATED");
  if (!record) {
    const open = send ? sendOpen(step) : paper ? paperStepOpen(step.stepKey, step.status, false) : UPLOAD_OPEN.includes(step.status);
    if (!open) return fail("STEP_NOT_OPEN");
    const rules = evidenceStepRules(step.config);
    if (fileTypeIssue(name, mimeType) || !rules.mimeTypes.includes(mimeType)) return fail("UNSUPPORTED_TYPE");
    if (sizeBytes > rules.maxFileBytes) return fail("FILE_TOO_LARGE");
  } else {
    // Record result uploads the invoice before Save, while tuition is still locked (10.2).
    const invoiceBeforeResult = step.stepKey === "acceptance-tuition" && step.resultStatus === "current";
    if (step.status === "locked" && !invoiceBeforeResult) return fail("STEP_NOT_OPEN");
    if (fileTypeIssue(name, mimeType)) return fail("UNSUPPORTED_TYPE");
    if (sizeBytes > STAFF_FILE_MAX_BYTES) return fail("FILE_TOO_LARGE");
  }
  let r2: R2Writer;
  try {
    r2 = (deps.r2 ?? defaultR2Writer)();
  } catch {
    return fail("UNAVAILABLE");
  }
  if ((await store.pendingCount(step.id)) >= STAFF_PENDING_MAX) return fail("TOO_MANY_PENDING");
  const id = (deps.newId ?? randomUUID)();
  const folder = await store.folder(studentId);
  await store.insert({
    id,
    journeyId: step.journeyId,
    taskId: step.taskId,
    taskStepId: step.id,
    storageKey: finalKey(folder, step.taskKey, id, mimeType),
    name,
    mimeType,
    sizeBytes,
    uploadedBy: staff.userId,
  });
  const link = await r2.presignPut(stagingKey(id), { contentType: mimeType, contentLength: sizeBytes });
  return { ok: true, fileId: id, upload: { url: link.url, method: "PUT", headers: { "content-type": mimeType }, expiresAt: link.expiresAt } };
}

/** Step 2: the staged object must fit (size and type); it moves to its final key and the row completes. Retry-safe. */
export async function completeStaffUpload(input: unknown, deps: Deps): Promise<CompleteStaffUploadResult> {
  const staff = await deps.getStaff();
  if (!staff) return fail("UNAUTHORIZED");
  const parsed = completeStaffUploadSchema.safeParse(input);
  if (!parsed.success) return fail("INVALID");
  const store = deps.store ?? sqlStaffUploadStore(runDb);
  const file = await store.file(parsed.data.studentId, parsed.data.fileId);
  if (!file || file.uploadedBy !== staff.userId) return fail("NOT_FOUND");
  if (file.studentDeactivated) return fail("STUDENT_DEACTIVATED");
  const done = (completedAt: string) =>
    ({ ok: true, file: { id: file.id, name: file.name, mimeType: file.mimeType, sizeBytes: file.sizeBytes, completedAt } }) as const;
  if (file.completedAt) return done(file.completedAt);
  let r2: R2Writer;
  try {
    r2 = (deps.r2 ?? defaultR2Writer)();
  } catch {
    return fail("UNAVAILABLE");
  }
  const staging = stagingKey(file.id);
  const fits = (h: ObjectHead | null): h is ObjectHead =>
    !!h && h.size === file.sizeBytes && h.contentType.toLowerCase() === file.mimeType;
  // An R2 failure (head, copy, remove) is UNAVAILABLE, not a 500; the row stays for a retry.
  const r2Down = new Error("r2 unavailable");
  const call = <T>(op: () => Promise<T>) =>
    op().catch((error: unknown) => {
      // Server log only, the error's name: an SDK error can carry request details.
      console.error(`staff_upload.r2_failed file=${file.id}`, {
        name: error instanceof Error ? error.name : typeof error,
      });
      throw r2Down;
    });
  try {
    const head = await call(() => r2.head(staging));
    const copied = fits(head) && (await call(() => r2.copy(staging, file.storageKey, head.etag)));
    // Only the server writes the final key, so a fitting final object means a parallel complete copied it.
    if (copied || fits(await call(() => r2.head(file.storageKey)))) {
      if (copied) await call(() => r2.remove(staging));
      const completedAt = await store.complete(file.id);
      if (completedAt) return done(completedAt);
    }
    await store.discard(file.id);
    await call(() =>
      Promise.all([r2.remove(staging), copied ? r2.remove(file.storageKey) : Promise.resolve()]),
    );
    return fail("UPLOAD_MISMATCH");
  } catch (error) {
    if (error === r2Down) return fail("UNAVAILABLE");
    throw error;
  }
}
