import "server-only";
import { z } from "zod";
import {
  createVisaInputSchema,
  defaultLabelKey,
  deleteVisaInputSchema,
  updateVisaInputSchema,
  type VisaResult,
  type VisaRow,
} from "@/features/visas/schemas";
import { Prisma } from "./generated/prisma/client";
import { isForeignKeyViolation, isUniqueViolation } from "./pg-errors";
import { runDb, type RunSql } from "./sql";

const sql = Prisma.sql;

// The visas catalog (id = code). Reads leave the role check to the caller; writes run behind
// the Server Actions' requireStaff.

const visaRow = z.object({
  id: z.string(),
  code: z.string(),
  labelKey: z.string(),
  nameEn: z.string().nullable(),
  nameMm: z.string().nullable(),
  active: z.boolean(),
  usedCount: z.number().int(),
});

/** True when no student plan, checklist or university program points at visa `v`. */
const unused = sql`NOT EXISTS (SELECT 1 FROM student_plans x WHERE x.visa_id = v.id)
  AND NOT EXISTS (SELECT 1 FROM student_checklists x WHERE x.visa_id = v.id)
  AND NOT EXISTS (SELECT 1 FROM university_programs x WHERE x.visa_id = v.id)`;

/** Every visa by code, with how many records use it. */
export async function listVisas(run: RunSql = runDb): Promise<VisaRow[]> {
  const rows = await run(sql`
    SELECT v.id, v.code::text AS code, v.label_key AS "labelKey", v.name_en AS "nameEn",
      v.name_mm AS "nameMm", v.active,
      ((SELECT count(*) FROM student_plans x WHERE x.visa_id = v.id)
       + (SELECT count(*) FROM student_checklists x WHERE x.visa_id = v.id)
       + (SELECT count(*) FROM university_programs x WHERE x.visa_id = v.id))::int AS "usedCount"
    FROM visas v
    ORDER BY lower(v.code), v.code`);
  return z.array(visaRow).parse(rows);
}

/** A new visa; its code (any case) must be free. */
export async function createVisa(
  input: unknown,
  run: RunSql = runDb,
): Promise<VisaResult> {
  const parsed = createVisaInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const { code, nameEn, nameMm, active } = parsed.data;
  try {
    const rows = await run(sql`
      INSERT INTO visas (id, code, label_key, name_en, name_mm, active)
      SELECT ${code}, ${code}, ${defaultLabelKey(code)}, ${nameEn}, ${nameMm}, ${active}
      WHERE NOT EXISTS (SELECT 1 FROM visas WHERE lower(code) = lower(${code}))
      RETURNING id`);
    return rows.length > 0
      ? { ok: true }
      : { ok: false, code: "DUPLICATE_CODE" };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, code: "DUPLICATE_CODE" };
    throw error;
  }
}

/** Changes the names and the active flag; the code and label key stay. */
export async function updateVisa(
  input: unknown,
  run: RunSql = runDb,
): Promise<VisaResult> {
  const parsed = updateVisaInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const { id, nameEn, nameMm, active } = parsed.data;
  const rows = await run(sql`
    UPDATE visas SET name_en = ${nameEn}, name_mm = ${nameMm}, active = ${active}
    WHERE id = ${id} RETURNING id`);
  return rows.length > 0 ? { ok: true } : { ok: false, code: "NOT_FOUND" };
}

/** Deletes a visa nothing uses; IN_USE otherwise (deactivate it instead). */
export async function deleteVisa(
  input: unknown,
  run: RunSql = runDb,
): Promise<VisaResult> {
  const parsed = deleteVisaInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID" };
  const { id } = parsed.data;
  try {
    const rows = await run(sql`
      DELETE FROM visas v WHERE v.id = ${id} AND ${unused} RETURNING v.id`);
    if (rows.length > 0) return { ok: true };
  } catch (error) {
    if (isForeignKeyViolation(error)) return { ok: false, code: "IN_USE" };
    throw error;
  }
  const exists = await run(sql`SELECT 1 FROM visas WHERE id = ${id}`);
  return { ok: false, code: exists.length > 0 ? "IN_USE" : "NOT_FOUND" };
}
