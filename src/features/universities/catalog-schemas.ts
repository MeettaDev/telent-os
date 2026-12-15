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

/** 26.1: a program (program_types row) as reads carry it: a route's program, an offering's type; null = none. */
export const programRefSchema = z
  .object({ id: z.string(), nameEn: z.string(), nameMm: z.string().nullable() })
  .nullable();

/** Optimistic version and the last staff save (null until first edited). */
const edited = {
  version: z.number().int(),
  updatedAt: z.iso.datetime().nullable(),
  updatedByName: z.string().nullable(),
};

export const catalogUniversityRowSchema = z.object({
  ...facts,
  /** 29.1: a 24 h link to the campus photo; null without one or when signing failed. */
  photoUrl: z.string().nullable(),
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
  /** programs.name: the server sets it on create (26.4); staff no longer see or type it. */
  name: z.string(),
  routeId: z.string().nullable(),
  /** 26.4: the route's program type; null when the route has none or is unknown. */
  programType: programRefSchema,
  visaId: z.string().nullable(),
  degree: z.string().nullable(),
  departments: z.array(z.string()),
  /** 26.3: the departments (a subset, same order) whose link a student plan or an employer uses; they cannot be removed. */
  departmentsInUse: z.array(z.string()),
  /** fields.field codes. */
  fields: z.array(z.string()),
  topikRequirement: z.string().nullable(),
  minTopik: z.number().nullable(),
  bankProofKrw: z.number().nullable(),
  /** The route amount mobile shows when the program has none: routes.bank_proof_regional_krw. */
  routeBankProofKrw: z.number().nullable(),
  tuitionKrw: z.number().nullable(),
  applicationFeeKrw: z.number().nullable(),
  deadline: z.iso.date().nullable(),
  rounds: z.string().nullable(),
  selection: z.string().nullable(),
  confirmed: z.boolean(),
  checkedAt: z.iso.date().nullable(),
  source: z.string().nullable(),
  note: z.string().nullable(),
  /** ISO timestamp; null while the program is live. Retired programs show only here. */
  retiredAt: z.iso.datetime().nullable(),
  ...edited,
  /** Free text as stored, e.g. "2 yrs". */
  length: z.string().nullable(),
  seats: z.number().int().nullable(),
  /** Distinct students with a university_assignments row on one of its department links. */
  studentCount: z.number().int(),
});

/** GET /api/universities/departments: every department name, A to Z ignoring case. */
export const departmentListSchema = z.array(z.string());

/** A visa a program can carry (visas, by code). */
export const visaSchema = z.object({ id: z.string(), code: z.string() });

/**
 * 17.4 university page data (staff-only; never sent to mobile): detail key, universities column,
 * kind and input length limit. The input and response schemas and the server's SQL come from it.
 * text: trimmed, blank = null. date: "YYYY-MM-DD". url: an https link (also a database CHECK).
 * Contacts are office-level: history keeps every value.
 */
export const PAGE_FIELDS = [
  { key: "intakeLabel", column: "intake_label", kind: "text", max: 60 },
  { key: "applicationOpens", column: "application_opens", kind: "date" },
  // On or after applicationOpens when both are set (universityFieldsSchema, and a CHECK).
  { key: "applicationCloses", column: "application_closes", kind: "date" },
  { key: "interviewNote", column: "interview_note", kind: "text", max: 200 },
  { key: "resultNote", column: "result_note", kind: "text", max: 200 },
  {
    key: "tuitionDeadlineNote",
    column: "tuition_deadline_note",
    kind: "text",
    max: 200,
  },
  {
    key: "admissionCertificateNote",
    column: "admission_certificate_note",
    kind: "text",
    max: 200,
  },
  {
    key: "orientationNote",
    column: "orientation_note",
    kind: "text",
    max: 200,
  },
  { key: "documents", column: "documents", kind: "text", max: 2000 },
  { key: "legalization", column: "legalization", kind: "text", max: 2000 },
  { key: "contactOffice", column: "contact_office", kind: "text", max: 200 },
  { key: "contactChannel", column: "contact_channel", kind: "text", max: 200 },
  { key: "contactLast", column: "contact_last", kind: "text", max: 200 },
  { key: "guidelineUrl", column: "guideline_url", kind: "url", max: 2000 },
] as const;
export type PageField = (typeof PAGE_FIELDS)[number];
export type PageKey = PageField["key"];

/** One value per page field, keyed by its detail key. */
export function pageFieldMap<V>(
  make: (field: PageField) => V,
): Record<PageKey, V> {
  // Every PageKey is in PAGE_FIELDS, so the object has all of them.
  return Object.fromEntries(
    PAGE_FIELDS.map((field) => [field.key, make(field)]),
  ) as Record<PageKey, V>;
}

/** A page field as stored and returned: text or a "YYYY-MM-DD" date, or null. */
export const pageValueSchema = (field: PageField): z.ZodType<string | null> =>
  field.kind === "date" ? z.iso.date().nullable() : z.string().nullable();

/** 29.1: the current campus photo. url is null when signing the link failed; key still feeds expectedKey. */
export const universityPhotoSchema = z.object({
  key: z.string(),
  url: z.string().nullable(),
  updatedAt: z.iso.datetime(),
  updatedByName: z.string().nullable(),
});

export const catalogUniversitySchema = z.object({
  ...facts,
  ownership: z.enum(["public", "private"]).nullable(),
  ...pageFieldMap(pageValueSchema),
  ...edited,
  /** 29.1: null without a photo. */
  photo: universityPhotoSchema.nullable(),
  /** Ordered by route sort_order, then degree; retired programs included. */
  programs: z.array(catalogProgramSchema),
  /** Every visa, by code, for the program dialog. */
  visas: z.array(visaSchema),
  /**
   * From live programs: all confirmed → verified at the latest check; any not confirmed →
   * needsCheck at the oldest check among those; none live → noPrograms (checkedAt null).
   */
  verified: z.object({
    status: z.enum(["verified", "needsCheck", "noPrograms"]),
    checkedAt: z.iso.date().nullable(),
  }),
  /** Students who saved this university, one per student and route, newest first, at most 50. */
  students: z.array(
    z.object({
      userId: z.number().int(),
      name: z.string(),
      routeId: z.string().nullable(),
      source: z.literal("saved"),
    }),
  ),
});

export const catalogRouteSchema = z.object({
  id: z.string(),
  active: z.boolean(),
  program: programRefSchema,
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

// 24.1 Programs page: every program across universities.
/** all = live programs; needsCheck and noFields count live ones only; retired = retired only. */
export const programFilterSchema = z.enum([
  "all",
  "needsCheck",
  "noFields",
  "retired",
]);
// Blank or too long means no filter.
const optionalId = z
  .string()
  .max(100)
  .transform((id) => id.trim() || null)
  .catch(null)
  .default(null);
export const programListQuerySchema = z.object({
  ...pageQuery,
  /** University English or Korean name, or a department name (26.4: not the program name). */
  q: z.string().max(100).catch(""),
  routeId: optionalId,
  /** visas.id. */
  visa: optionalId,
  filter: programFilterSchema.catch("all"),
});
export const catalogProgramListRowSchema = catalogProgramSchema.extend({
  universityId: z.string(),
  universityName: z.string(),
  universityNameKo: z.string().nullable(),
});
export const catalogProgramPageSchema = z.object({
  /** By route sort_order (no route last), then university English name (any case), degree (none last) and id. */
  rows: z.array(catalogProgramListRowSchema),
  ...pageEnvelope,
  /** Chip counts under the route and visa dropdowns; they ignore the search. */
  counts: z.object({
    all: z.number().int(),
    needsCheck: z.number().int(),
    noFields: z.number().int(),
    retired: z.number().int(),
  }),
});
export type ProgramFilter = z.infer<typeof programFilterSchema>;
export type ProgramListQuery = z.infer<typeof programListQuerySchema>;
export type CatalogProgramListRow = z.infer<typeof catalogProgramListRowSchema>;
export type CatalogProgramPage = z.infer<typeof catalogProgramPageSchema>;

export type Region = z.infer<typeof regionSchema>;
export type CatalogUniversityRow = z.infer<typeof catalogUniversityRowSchema>;
export type CatalogProgram = z.infer<typeof catalogProgramSchema>;
export type CatalogUniversity = z.infer<typeof catalogUniversitySchema>;
export type CatalogVerified = CatalogUniversity["verified"];
export type CatalogStudent = CatalogUniversity["students"][number];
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

/** university_programs.degree values in use; also routes.degrees (25.1). */
export const degreeCodes = [
  "associate",
  "bachelor",
  "master",
  "phd",
  "language",
] as const;

// 25.1 route identity. Rules match the routes_name_en_ok / routes_name_mm_ok /
// routes_name_en_first / routes_code_format CHECKs (zod trims more whitespace than btrim does).
/** routes.code (and id): typed once on add, read-only after. */
export const ROUTE_CODE_PATTERN = /^[a-z][a-z0-9_]{0,29}$/;
/** Characters a route name may not hold: control (incl. CR/LF and tab), bidi and zero-width. No g flag, so test() keeps no state. */
export const ROUTE_NAME_FORBIDDEN =
  /[\p{Cc}\u200B-\u200F\u202A-\u202E\u2066-\u2069]/u;
const routeName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  // Stricter than the SQL CHECKs (they refuse only CR/LF): no control, bidi or zero-width characters.
  .refine((value) => !ROUTE_NAME_FORBIDDEN.test(value));
const routeIdentity = {
  nameEn: routeName,
  /** Blank = null; mobile then shows the English name. */
  nameMm: z
    .string()
    .nullable()
    .transform((value) => value?.trim() || null)
    .pipe(routeName.nullable()),
  degrees: z
    .array(z.enum(degreeCodes))
    .min(1)
    .transform((list) => [...new Set(list)]),
};

export const saveRouteSettingsInputSchema = z.object({
  routeId: routeIdSchema,
  expectedVersion: z.int32().min(1),
  ...routeIdentity,
  settings: routeSettingsInputSchema,
  tags: tagsInput,
});

/**
 * 25.1 Add route. The server sets id = code, label_key, matching_rule = {}, version 1 and
 * active = false (an active value sent here is dropped). sortOrder null = after the last route.
 */
export const createRouteInputSchema = z.object({
  code: z.string().regex(ROUTE_CODE_PATTERN),
  ...routeIdentity,
  settings: routeSettingsInputSchema.omit({ active: true }),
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

/** GET /api/universities/route-names: every route, active or not, by sort order then id. */
export const routeNamesSchema = z.object({
  routes: z.array(
    z.object({
      id: z.string(),
      /** null = not set; show the dictionary name, then the code. */
      nameEn: z.string().nullable(),
      nameMm: z.string().nullable(),
      active: z.boolean(),
    }),
  ),
});

/** GET /api/universities/routes/[routeId]. */
export const routeSettingsSchema = z.object({
  id: z.string(),
  nameEn: z.string().nullable(),
  nameMm: z.string().nullable(),
  /** routes.program_type text, kept equal to the program's code (mobile import); null = no program. */
  programType: z.string().nullable(),
  /** 26.1: set from the Programs page only; the route save never changes it. */
  program: programRefSchema,
  /** degreeCodes, in stored order. */
  degrees: z.array(z.string()),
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
export type CreateRouteInput = Loose<z.input<typeof createRouteInputSchema>>;
export type CreateRouteResult =
  | { ok: true; id: string; version: number }
  | { ok: false; error: "INVALID" | "DUPLICATE_CODE" };
export type RouteNames = z.infer<typeof routeNamesSchema>;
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

// 26.1 program types. Rules match the program_types CHECKs in meetta-v3/docs/sql/26.1-program-types.sql;
// names follow the 25.1 route name rules (zod trims more whitespace than btrim does).
/** program_types.code (and id): typed once on add, read-only after. */
export const PROGRAM_TYPE_CODE_PATTERN = /^[A-Za-z0-9_-]{1,30}$/;
const programTypeIdSchema = z.string().regex(PROGRAM_TYPE_CODE_PATTERN);
const programTypeNames = {
  nameEn: routeName,
  /** Blank or missing = null; both apps then show the English name. */
  nameMm: z
    .string()
    .nullish()
    .transform((value) => value?.trim() || null)
    .pipe(routeName.nullable()),
  /** program_types.sort_order: null or 0..2147483647. */
  sortOrder: z.int32().min(0).nullable(),
};

/** New programs start active at version 1; sortOrder null = after the last program. */
export const createProgramTypeInputSchema = z.object({
  code: programTypeIdSchema,
  ...programTypeNames,
  sortOrder: programTypeNames.sortOrder.default(null),
});
/** Rename, sort, deactivate or reactivate at version; the code never changes. */
export const saveProgramTypeInputSchema = z.object({
  id: programTypeIdSchema,
  version: z.int32().min(1),
  ...programTypeNames,
  active: z.boolean(),
});
/** Only a program with no routes; checked again in the delete statement. */
export const deleteProgramTypeInputSchema = z.object({
  id: programTypeIdSchema,
  version: z.int32().min(1),
});
/** Connect, remove (to null) or move a route; expectedFrom is the program the client saw (null = none). */
export const setRouteProgramInputSchema = z.object({
  routeId: routeIdSchema,
  expectedFrom: programTypeIdSchema.nullable(),
  to: programTypeIdSchema.nullable(),
});

export type CreateProgramTypeInput = z.input<
  typeof createProgramTypeInputSchema
>;
export type SaveProgramTypeInput = z.input<typeof saveProgramTypeInputSchema>;
export type DeleteProgramTypeInput = z.input<
  typeof deleteProgramTypeInputSchema
>;
export type SetRouteProgramInput = z.input<typeof setRouteProgramInputSchema>;
/** A program as a write result names it. */
export type ProgramRef = { id: string; nameEn: string };
// 26.1 results name the refusal `code` (the doc's contract); older actions use `error`.
export type CreateProgramTypeResult =
  | { ok: true; id: string; version: number }
  | { ok: false; code: "DUPLICATE_CODE" | "DUPLICATE_NAME" | "INVALID" };
export type SaveProgramTypeResult =
  | { ok: true; version: number }
  | {
      ok: false;
      code: "STALE_VERSION" | "NOT_FOUND" | "DUPLICATE_NAME" | "INVALID";
    };
export type DeleteProgramTypeResult =
  | { ok: true }
  | {
      ok: false;
      code: "HAS_ROUTES" | "STALE_VERSION" | "NOT_FOUND" | "INVALID";
    };
export type SetRouteProgramResult =
  | { ok: true; program: ProgramRef | null }
  /** The route is no longer in expectedFrom: current is where it is now. */
  | { ok: false; code: "ROUTE_CHANGED"; current: ProgramRef | null }
  | { ok: false; code: "PROGRAM_INACTIVE" | "NOT_FOUND" | "INVALID" };

// 26.5 Departments page. departments is (id text, name varchar(160) UNIQUE), no version: rename and
// delete compare on the name the client saw. Response shapes live in src/lib/server/departments.ts.
/** GET /api/universities/departments?page&pageSize&q: bad values fall back to the defaults. */
export const departmentPageQuerySchema = z.object({
  ...pageQuery,
  q: z.string().max(100).catch(""),
});
/** departments.id ("dep-" + hex today); anything else is not a department. */
export const DEPARTMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const departmentId = z.string().regex(DEPARTMENT_ID_PATTERN);
/**
 * Control characters (CR/LF and tab included), the Unicode line and paragraph separators, and format
 * characters (\p{Cf}: bidi overrides and isolates, zero-width space, BOM, soft hyphen) except ZWNJ
 * U+200C and ZWJ U+200D, which Myanmar text needs. No g flag.
 */
export const DEPARTMENT_NAME_FORBIDDEN =
  /[\p{Cc}\u2028\u2029]|(?![\u200C\u200D])\p{Cf}/u;
/** departments.name is varchar(160), counted in characters. */
export const MAX_DEPARTMENT_NAME = 160;
/** Most departments one offering may link (the offering dialog and the Departments page). */
export const MAX_OFFERING_DEPARTMENTS = 20;
const departmentName = z
  .string()
  .transform((value) => value.normalize("NFC").trim())
  .pipe(
    z
      .string()
      .min(1)
      .max(MAX_DEPARTMENT_NAME)
      .refine((value) => !DEPARTMENT_NAME_FORBIDDEN.test(value)),
  );
/** The stored name the client saw, compared exactly. */
const expectedDepartmentName = z.string().min(1).max(MAX_DEPARTMENT_NAME);
export const createDepartmentInputSchema = z.object({ name: departmentName });
export const renameDepartmentInputSchema = z.object({
  id: departmentId,
  expectedName: expectedDepartmentName,
  name: departmentName,
});
export const deleteDepartmentInputSchema = z.object({
  id: departmentId,
  expectedName: expectedDepartmentName,
});
export type DepartmentPageQuery = z.infer<typeof departmentPageQuerySchema>;
export type CreateDepartmentInput = z.input<typeof createDepartmentInputSchema>;
export type RenameDepartmentInput = z.input<typeof renameDepartmentInputSchema>;
export type DeleteDepartmentInput = z.input<typeof deleteDepartmentInputSchema>;
export type DepartmentRef = { id: string; name: string };
/** STALE: the department's name is no longer expectedName; current is what it is now. */
type DepartmentStale = { ok: false; code: "STALE"; current: DepartmentRef };
export type CreateDepartmentResult =
  | { ok: true; department: DepartmentRef }
  | { ok: false; code: "DUPLICATE_NAME" | "INVALID" };
export type RenameDepartmentResult =
  | { ok: true; department: DepartmentRef }
  | DepartmentStale
  | { ok: false; code: "DUPLICATE_NAME" | "NOT_FOUND" | "INVALID" };
export type DeleteDepartmentResult =
  | { ok: true }
  | DepartmentStale
  | { ok: false; code: "IN_USE" | "NOT_FOUND" | "INVALID" };

// 17.3 university and program editing. Names are trimmed; other text is stored as typed,
// and text that is only spaces counts as empty (null).

export const ownershipSchema = z.enum(["public", "private"]);
/** Field codes a program can list; "any" is stored as no rows. */
export const programFieldCodes = fieldCodes.filter(
  (code) => code !== "any",
) as Exclude<(typeof fieldCodes)[number], "any">[];

const name = (max: number) => z.string().trim().min(1).max(max);
const text = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((value) => (value?.trim() ? value : null));
// bigint columns; above 2^53 is a typo, not an amount.
const krw = z.int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
const idText = z.string().min(1).max(100);
/** universities.id as text (a positive bigint). */
const universityId = z
  .string()
  .refine(
    (id) =>
      /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= BigInt("9223372036854775807"),
  );
const version = z.int32().min(1);

// 17.4 page data input (rules on PAGE_FIELDS).
const trimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);
/**
 * An https link with a host. The regex matches the universities_guideline_url_https CHECK
 * (case-sensitive "^https://"), which z.url alone would let "HTTPS://" or "https:x" through.
 */
const httpsUrl = (max: number) =>
  trimmed(max).pipe(
    z
      .url({ protocol: /^https$/, hostname: z.regexes.domain })
      .regex(/^https:\/\//)
      .nullable(),
  );
const pageInputSchema = (
  field: PageField,
): z.ZodType<string | null, string | null> =>
  field.kind === "date"
    ? z.iso.date().nullable()
    : field.kind === "url"
      ? httpsUrl(field.max)
      : trimmed(field.max);

export const universityFieldsSchema = z
  .object({
    name: name(200),
    nameKo: name(200).nullable(),
    city: name(100).nullable(),
    region: regionSchema.nullable(),
    ownership: ownershipSchema.nullable(),
    regionalVisa: z.boolean(),
    ...pageFieldMap(pageInputSchema),
  })
  .refine(
    (f) =>
      f.applicationOpens === null ||
      f.applicationCloses === null ||
      f.applicationCloses >= f.applicationOpens, // "YYYY-MM-DD" compares as text
    { path: ["applicationCloses"] },
  );

/** No id: a new university (expectedVersion ignored). With id: an edit at expectedVersion. */
export const saveUniversityInputSchema = z.union([
  z.object({
    id: universityId,
    expectedVersion: version,
    fields: universityFieldsSchema,
  }),
  z.object({ id: z.undefined().optional(), fields: universityFieldsSchema }),
]);

/** One program row of the sheet import (17.5), which names its programs. */
export const programInputSchema = z.object({
  /** programs.name. */
  name: name(120),
  /** Checked against routes on the server. */
  routeId: idText,
  /** Checked against visas on the server; null = no visa. */
  visaId: idText.nullable(),
  degree: z.enum(degreeCodes).nullable(),
  /** Free text; each links to a departments row by name (any case) or creates one. */
  departments: z
    // 26.5: the Departments page's rule (departments.name is varchar(160)).
    .array(departmentName)
    .max(MAX_OFFERING_DEPARTMENTS)
    .transform((list) =>
      list.filter(
        (dep, i) =>
          list.findIndex(
            (other) => other.toLowerCase() === dep.toLowerCase(),
          ) === i,
      ),
    ),
  /** None = all fields. */
  fields: z
    .array(z.enum(programFieldCodes))
    .transform((list) => [...new Set(list)]),
  topikRequirement: text(200),
  // university_programs.min_topik is numeric(3,1).
  minTopik: z.number().min(0).max(6).multipleOf(0.5).nullable(),
  bankProofKrw: krw,
  tuitionKrw: krw,
  applicationFeeKrw: krw,
  deadline: z.iso.date().nullable(),
  rounds: text(200),
  selection: text(200),
  source: text(500),
  note: text(2000),
  confirmed: z.boolean(),
  checkedAt: z.iso.date().nullable(),
});

/**
 * 26.4: the offering dialog's input: a program row without a name. The server names a new
 * offering and an edit keeps the stored name; an old client's name is stripped.
 */
const offeringInputSchema = programInputSchema.omit({ name: true });

/** No id: a new program at universityId. With id: an edit at expectedVersion. */
export const saveProgramInputSchema = z.union([
  z.object({
    id: idText,
    universityId,
    expectedVersion: version,
    program: offeringInputSchema,
  }),
  z.object({
    id: z.undefined().optional(),
    universityId,
    program: offeringInputSchema,
  }),
]);

export const retireProgramInputSchema = z.object({
  id: idText,
  expectedVersion: version,
});

// 26.5: link or unlink one department and one offering from the Departments page, at the offering's
// version (the same version the offering dialog saves at).
export const linkDepartmentInputSchema = z.object({
  departmentId,
  /** The department's name as the client saw it; STALE when it changed. */
  expectedName: expectedDepartmentName,
  offeringId: idText,
  expectedVersion: version,
});
export const unlinkDepartmentInputSchema = z.object({
  departmentId,
  offeringId: idText,
  expectedVersion: version,
});
/** GET /api/universities/departments/[id]/offerings?universityId: required; anything else is a 404. */
export const departmentOfferingsQuerySchema = z.object({ universityId });
export type LinkDepartmentInput = z.input<typeof linkDepartmentInputSchema>;
export type UnlinkDepartmentInput = z.input<typeof unlinkDepartmentInputSchema>;
/** STALE: the offering's version or the department's name changed; refetch and try again. */
export type LinkDepartmentResult =
  | { ok: true; version: number }
  | {
      ok: false;
      code: "STALE" | "NOT_FOUND" | "ALREADY_LINKED" | "LIMIT" | "INVALID";
    };
export type UnlinkDepartmentResult =
  | { ok: true; version: number }
  | { ok: false; code: "STALE" | "NOT_FOUND" | "IN_USE" | "INVALID" };

/** GET /api/universities/[universityId]/history?page: 10 rows a page, bad page → 1. */
export const HISTORY_PAGE_SIZE = 10;
export const historyQuerySchema = z.object({ page: pageQuery.page });

const snapshotSchema = z.record(z.string(), z.unknown());
/**
 * One save, retire or restore, newest first. before/after hold the record's fields under the
 * detail's keys (university: name … guidelineUrl, version; program: name, routeId … checkedAt,
 * departments, fields, retiredAt, version). before is null for a created record.
 */
export const catalogHistoryRowSchema = z.object({
  id: z.string(),
  /** Set on program rows. */
  programId: z.string().nullable(),
  /** The program's current name; null on university rows. */
  programName: z.string().nullable(),
  before: snapshotSchema.nullable(),
  after: snapshotSchema,
  changedByName: z.string().nullable(),
  changedAt: z.iso.datetime(),
});
export const catalogUniversityHistoryPageSchema = z.object({
  rows: z.array(catalogHistoryRowSchema),
  ...pageEnvelope,
});

export type Ownership = z.infer<typeof ownershipSchema>;
export type Degree = (typeof degreeCodes)[number];
export type UniversityFields = z.infer<typeof universityFieldsSchema>;
export type ProgramInput = z.infer<typeof programInputSchema>;
export type OfferingInput = z.infer<typeof offeringInputSchema>;
export type Visa = z.infer<typeof visaSchema>;
/** Inputs take plain strings (form state); the server checks the codes. */
export type SaveUniversityInput = {
  id?: string;
  expectedVersion?: number;
  fields: Loose<z.input<typeof universityFieldsSchema>>;
};
export type SaveProgramInput = {
  id?: string;
  universityId: string;
  expectedVersion?: number;
  program: Loose<z.input<typeof offeringInputSchema>>;
};
export type RetireProgramInput = z.input<typeof retireProgramInputSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
export type CatalogHistoryRow = z.infer<typeof catalogHistoryRowSchema>;
export type CatalogUniversityHistoryPage = z.infer<
  typeof catalogUniversityHistoryPageSchema
>;
export type SaveUniversityResult =
  | { ok: true; id: string; version: number }
  | {
      ok: false;
      error: "STALE_VERSION" | "DUPLICATE_NAME" | "INVALID" | "NOT_FOUND";
    };
export type SaveProgramResult =
  | { ok: true; id: string; version: number }
  | {
      ok: false;
      /** DUPLICATE_OFFERING (26.4): a live offering already has this university, route and degree; nothing was written. */
      error: "STALE_VERSION" | "INVALID" | "NOT_FOUND" | "DUPLICATE_OFFERING";
    }
  /** 26.3: the save would remove these departments (A to Z), which a plan or an employer uses; nothing was written. */
  | { ok: false; error: "DEPARTMENT_IN_USE"; departments: string[] };
/** retireProgram and restoreProgram. */
export type RetireProgramResult =
  | { ok: true; version: number }
  | { ok: false; error: "STALE_VERSION" | "NOT_FOUND" | "INVALID" };

// ---- 29.1 campus photo ----

const photoUniversityId = z.coerce
  .number()
  .int()
  .positive()
  .max(2147483647);
/** setUniversityPhoto's FormData text fields; FormData has no null, so an empty expectedKey means no photo. */
export const setUniversityPhotoFieldsSchema = z.object({
  universityId: photoUniversityId,
  expectedKey: z
    .string()
    .max(200)
    .nullable()
    .transform((key) => key || null),
});
/** The key the staff member saw; only compared, never stored. */
export const removeUniversityPhotoInputSchema = z.object({
  universityId: photoUniversityId,
  expectedKey: z.string().min(1).max(200),
});
export type UniversityPhoto = z.infer<typeof universityPhotoSchema>;
export type RemoveUniversityPhotoInput = z.input<
  typeof removeUniversityPhotoInputSchema
>;
/** stale: the photo changed since the page loaded (refetch). Remove returns photo null. */
export type UniversityPhotoResult =
  | { ok: true; photo: UniversityPhoto | null }
  | {
      ok: false;
      error: "stale" | "not_found" | "invalid_file" | "upload_failed";
    };
