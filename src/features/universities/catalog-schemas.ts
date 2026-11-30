import { z } from "zod";

// The catalog's response shapes: the server layer returns these, client hooks parse them.
// Amounts are KRW numbers (null = not set, never 0); dates are "YYYY-MM-DD" as stored.

export const regionSchema = z.enum(["capital", "regional"]);

const facts = {
  id: z.string(),
  name: z.string(),
  nameKo: z.string().nullable(),
  city: z.string().nullable(),
  region: regionSchema.nullable(),
  regionalVisa: z.boolean(),
};

export const catalogUniversityRowSchema = z.object({
  ...facts,
  /** Route ids it offers, in routes.sort_order. */
  routes: z.array(z.string()),
  programCount: z.number().int(),
  /** Programs not confirmed by staff. */
  needsCheckCount: z.number().int(),
  /** Programs with no fields rows (they match every field). */
  noFieldsCount: z.number().int(),
});

export const catalogProgramSchema = z.object({
  id: z.string(),
  routeId: z.string().nullable(),
  degree: z.string().nullable(),
  departments: z.array(z.string()),
  /** fields.field codes. */
  fields: z.array(z.string()),
  topikRequirement: z.string().nullable(),
  minTopik: z.number().nullable(),
  bankProofKrw: z.number().nullable(),
  /** The route amount mobile shows when the program has none: routes.bank_proof_regional_krw. */
  routeBankProofKrw: z.number().nullable(),
  deadline: z.iso.date().nullable(),
  rounds: z.string().nullable(),
  confirmed: z.boolean(),
  checkedAt: z.iso.date().nullable(),
  source: z.string().nullable(),
  note: z.string().nullable(),
});

export const catalogUniversitySchema = z.object({
  ...facts,
  ownership: z.enum(["public", "private"]).nullable(),
  /** Ordered by route sort_order, then degree. */
  programs: z.array(catalogProgramSchema),
});

export const catalogRouteSchema = z.object({
  id: z.string(),
  active: z.boolean(),
  educationLevels: z.array(z.string()),
  minTopik: z.number().nullable(),
  bankProofRegionalKrw: z.number().nullable(),
  bankProofCapitalKrw: z.number().nullable(),
  programCount: z.number().int(),
  universityCount: z.number().int(),
  needsCheckCount: z.number().int(),
});

export const catalogUniversityListSchema = z.array(catalogUniversityRowSchema);
export const catalogRouteListSchema = z.array(catalogRouteSchema);

export type Region = z.infer<typeof regionSchema>;
export type CatalogUniversityRow = z.infer<typeof catalogUniversityRowSchema>;
export type CatalogProgram = z.infer<typeof catalogProgramSchema>;
export type CatalogUniversity = z.infer<typeof catalogUniversitySchema>;
export type CatalogRoute = z.infer<typeof catalogRouteSchema>;
