import { z } from "zod";

/** visas.code is VarChar(20) and doubles as the id (D-2-1, D-4-1). */
export const MAX_VISA_CODE = 20;
export const MAX_VISA_LABEL_KEY = 100;

const VISA_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const LABEL_KEY_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

export const visaCodeSchema = z
  .string()
  .transform((value) => value.normalize("NFC").trim())
  .pipe(z.string().min(1).max(MAX_VISA_CODE).regex(VISA_CODE_PATTERN));

export const visaLabelKeySchema = z
  .string()
  .transform((value) => value.normalize("NFC").trim())
  .pipe(z.string().min(1).max(MAX_VISA_LABEL_KEY).regex(LABEL_KEY_PATTERN));

export const createVisaInputSchema = z.object({
  code: visaCodeSchema,
  labelKey: visaLabelKeySchema,
  active: z.boolean(),
});
export type CreateVisaInput = z.infer<typeof createVisaInputSchema>;

/** The code is the id other tables point at, so an edit never changes it. */
export const updateVisaInputSchema = z.object({
  id: z.string().min(1).max(MAX_VISA_CODE),
  labelKey: visaLabelKeySchema,
  active: z.boolean(),
});
export type UpdateVisaInput = z.infer<typeof updateVisaInputSchema>;

export const deleteVisaInputSchema = z.object({
  id: z.string().min(1).max(MAX_VISA_CODE),
});
export type DeleteVisaInput = z.infer<typeof deleteVisaInputSchema>;

export type VisaRow = {
  id: string;
  code: string;
  labelKey: string;
  active: boolean;
  /** Student plans, checklists and university programs that point at this visa; delete only at 0. */
  usedCount: number;
};

export type VisaResult =
  | { ok: true }
  | { ok: false; code: "INVALID" | "DUPLICATE_CODE" | "NOT_FOUND" | "IN_USE" };

/** The key the mobile app translates, by the existing convention: D-2-1 → catalog.visas.d_2_1. */
export const defaultLabelKey = (code: string) =>
  `catalog.visas.${code.trim().toLowerCase().replace(/-/g, "_")}`;
