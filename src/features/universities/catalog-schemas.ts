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

// Server paging (GET /api/universities, GET /api/universities/routes). Bad or missing query
// values fall back to the defaults instead of failing the request.
export const CATALOG_PAGE_SIZES = [5, 10, 25, 100] as const;
export const universityFilterSchema = z.enum(["all", "needsCheck", "noFields"]);

const pageQuery = {
  page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
  pageSize: z.coerce
    .number()
    .pipe(z.union(CATALOG_PAGE_SIZES.map((size) => z.literal(size))))
    .catch(10),
};
export const routeListQuerySchema = z.object(pageQuery);
export const universityListQuerySchema = z.object({
  ...pageQuery,
  // A longer search is not a real name or city; drop it rather than send it to the database.
  q: z.string().max(100).catch(""),
  filter: universityFilterSchema.catch("all"),
});

const pageEnvelope = {
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
};
export const catalogUniversityPageSchema = z.object({
  rows: z.array(catalogUniversityRowSchema),
  ...pageEnvelope,
  /** Chip counts over every university; they ignore the search. */
  counts: z.object({
    all: z.number().int(),
    needsCheck: z.number().int(),
    noFields: z.number().int(),
  }),
});
export const catalogRoutePageSchema = z.object({
  rows: z.array(catalogRouteSchema),
  ...pageEnvelope,
});

export type Region = z.infer<typeof regionSchema>;
export type CatalogUniversityRow = z.infer<typeof catalogUniversityRowSchema>;
export type CatalogProgram = z.infer<typeof catalogProgramSchema>;
export type CatalogUniversity = z.infer<typeof catalogUniversitySchema>;
export type CatalogRoute = z.infer<typeof catalogRouteSchema>;
export type UniversityFilter = z.infer<typeof universityFilterSchema>;
export type UniversityListQuery = z.infer<typeof universityListQuerySchema>;
export type RouteListQuery = z.infer<typeof routeListQuerySchema>;
export type CatalogUniversityPage = z.infer<typeof catalogUniversityPageSchema>;
export type CatalogRoutePage = z.infer<typeof catalogRoutePageSchema>;
