import { z } from "zod";
import {
  educationCodes,
  educationOptions,
  fieldCodes,
  goalCodes,
  highSchoolGradeCodes,
  topikCodes,
  universityGradeCodes,
} from "@/shared/matching/answer-codes";
import type { RecommendedRoute } from "@/shared/matching/types";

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
    .catch(5),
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

// 17.2 route matching settings. Codes come from the shared answer list (src/shared/matching).

const routeTagToneSchema = z.enum(["green", "grey", "amber"]);
const gradeCodes = <T extends string>(codes: readonly T[]) =>
  z.enum(codes.filter((code) => code !== "unk") as [T, ...T[]]);
const codeSet = <T extends string>(codes: readonly [T, ...T[]]) =>
  z.array(z.enum(codes)).transform((list) => [...new Set(list)]);
// Stored exactly as typed; a label of only spaces counts as empty.
const tagLabel = z
  .string()
  .max(60)
  .refine((value) => value.trim().length > 0);

export const routeTagInputSchema = z.object({
  labelEn: tagLabel,
  labelMm: tagLabel,
  tone: routeTagToneSchema,
});

export const routeSettingsInputSchema = z.object({
  active: z.boolean(),
  educationLevels: codeSet(educationCodes),
  // routes.min_topik is numeric(3,1); 0 and null both mean "no TOPIK needed".
  minTopik: z.number().min(0).max(6).multipleOf(0.5).nullable(),
  boostGoals: codeSet(goalCodes),
  boostFields: codeSet(fieldCodes),
  minGradeHs: gradeCodes(highSchoolGradeCodes).nullable(),
  minGradeUni: gradeCodes(universityGradeCodes).nullable(),
  sortOrder: z.int32().nullable(),
});

const routeIdSchema = z.string().min(1).max(100);
/** Tags in display order; the server sets position from the order. */
const tagsInput = z.array(routeTagInputSchema).max(10);

export const saveRouteSettingsInputSchema = z.object({
  routeId: routeIdSchema,
  expectedVersion: z.int32().min(1),
  settings: routeSettingsInputSchema,
  tags: tagsInput,
});

/** The unsaved form, applied to one route for the preview. */
export const routeDraftSchema = z.object({
  routeId: routeIdSchema,
  settings: routeSettingsInputSchema,
  tags: tagsInput,
});

export const matchAnswersSchema = z.object({
  edu: z.enum(educationCodes),
  goal: z.enum(goalCodes),
  field: z.array(z.enum(fieldCodes)).min(1),
  grade: z.enum([...highSchoolGradeCodes, ...universityGradeCodes]),
  topik: z.enum(topikCodes),
});

export const previewInputSchema = z.object({
  answers: matchAnswersSchema,
  draft: routeDraftSchema.optional(),
});

export const saveCurrencyRateInputSchema = z.object({
  // currency_rates.per_krw is numeric(12,4): 0.0001 is its smallest step; above 1000 is a typo.
  perKrw: z.number().min(0.0001).max(1000),
});

/** An education option that gets zero routes (TOPIK never filters routes, so it is not part of it). */
export const coverageWarningSchema = z.object({
  edu: z.enum(educationOptions),
});

export const routeTagSchema = z.object({
  labelEn: z.string(),
  labelMm: z.string(),
  tone: routeTagToneSchema,
  position: z.number().int(),
});

/** GET /api/universities/routes/[routeId]. */
export const routeSettingsSchema = z.object({
  id: z.string(),
  active: z.boolean(),
  educationLevels: z.array(z.string()),
  minTopik: z.number().nullable(),
  boostGoals: z.array(z.string()),
  boostFields: z.array(z.string()),
  minGradeHs: z.string().nullable(),
  minGradeUni: z.string().nullable(),
  sortOrder: z.number().int().nullable(),
  /** Ordered by position. */
  tags: z.array(routeTagSchema),
  version: z.number().int(),
  /** ISO timestamp of the last staff save; null until a route is first edited. */
  updatedAt: z.iso.datetime().nullable(),
  updatedByName: z.string().nullable(),
});

/** GET /api/universities/rate: MMK per 1 KRW, or null when no MMK rate is set. */
export const currencyRateSchema = z
  .object({
    perKrw: z.number(),
    updatedAt: z.iso.datetime(),
    updatedByName: z.string().nullable(),
  })
  .nullable();

export type RouteSettingsInput = z.infer<typeof routeSettingsInputSchema>;
export type RouteTagInput = z.infer<typeof routeTagInputSchema>;
// Action inputs take plain strings (form state, MatchAnswers); the server checks the codes.
type Loose<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Loose<U>[]
    : T extends object
      ? { [K in keyof T]: Loose<T[K]> }
      : T;
export type SaveRouteSettingsInput = Loose<
  z.input<typeof saveRouteSettingsInputSchema>
>;
export type RouteDraft = Loose<z.input<typeof routeDraftSchema>>;
export type PreviewInput = Loose<z.input<typeof previewInputSchema>>;
export type SaveCurrencyRateInput = z.input<typeof saveCurrencyRateInputSchema>;
export type CoverageWarning = z.infer<typeof coverageWarningSchema>;
export type SaveRouteSettingsResult =
  | { ok: true; version: number; warnings: CoverageWarning[] }
  | { ok: false; error: "STALE_VERSION" | "INVALID" | "NOT_FOUND" };
export type SaveCurrencyRateResult =
  { ok: true; updatedAt: string } | { ok: false; error: "INVALID" };
/** previewRecommendations: the routes a student with these answers gets, plus coverage warnings. */
export type PreviewResult = {
  routes: RecommendedRoute[];
  warnings: CoverageWarning[];
};
export type RouteTag = z.infer<typeof routeTagSchema>;
export type RouteSettings = z.infer<typeof routeSettingsSchema>;
export type CurrencyRate = NonNullable<z.infer<typeof currencyRateSchema>>;
