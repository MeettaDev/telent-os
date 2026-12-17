import { z } from "zod";
import { CATALOG_PAGE_SIZES } from "@/features/universities/catalog-schemas";
import { yangonToday } from "@/shared/checklist/status";

// 21.1 employers: the one rule source for the form and the server. Every message is a key under
// employers.errors in the dictionaries.

/** Must match the SQL CHECK on employers.region. */
export const EMPLOYER_REGIONS = [
  "Seoul",
  "Busan",
  "Daegu",
  "Incheon",
  "Gwangju",
  "Daejeon",
  "Ulsan",
  "Sejong",
  "Gyeonggi",
  "Gangwon",
  "Chungbuk",
  "Chungnam",
  "Jeonbuk",
  "Jeonnam",
  "Gyeongbuk",
  "Gyeongnam",
  "Jeju",
] as const;
/** Must match the SQL CHECK employer_routes_route_allowed. */
export const EMPLOYER_ROUTES = ["e7m", "root", "care", "care_ba"] as const;
export const PARTNER_STATUSES = ["agreement", "introduction"] as const;
export const MAX_JOBS = 10;
export const MAX_DEPARTMENTS = 20;
export const MIN_CHECKED_ON = "2000-01-01";

export type EmployerRegion = (typeof EMPLOYER_REGIONS)[number];
export type EmployerRouteId = (typeof EMPLOYER_ROUTES)[number];
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

/** Trimmed, inner whitespace collapsed to one space: how names are stored. */
export const normalizeCompanyName = (name: string) =>
  name.trim().replace(/\s+/g, " ");

/** Keeps the first of values equal under `key`. */
const unique = <T>(list: T[], key: (value: T) => unknown = (v) => v) => {
  const seen = new Set<unknown>();
  return list.filter((value) => {
    const k = key(value);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

// 37.1: text the website shows refuses control, zero-width (ZWNJ and ZWJ stay: Burmese uses them),
// line-separator and direction-override characters; the same set as the SQL CHECK
// employers_website_line_chars. Code points, not a regex, so the list reads like the SQL.
const isHidden = (cp: number) =>
  cp <= 0x1f ||
  cp === 0x7f ||
  cp === 0x200b ||
  cp === 0x200e ||
  cp === 0x200f ||
  (cp >= 0x2028 && cp <= 0x202e) ||
  (cp >= 0x2066 && cp <= 0x2069) ||
  cp === 0xfeff;
export const hasHiddenCharacters = (value: string) =>
  [...value].some((char) => isHidden(char.codePointAt(0) ?? 0));
export const WEBSITE_LINE_MAX = 160;

/** Company name and field are public on the website (37.1), so they refuse hidden characters too. */
const text = (max: number, clean: (value: string) => string) =>
  z
    .string({ error: "required" })
    .transform(clean)
    .pipe(
      z
        .string()
        .min(1, "required")
        .max(max, "tooLong")
        .refine((value) => !hasHiddenCharacters(value), "websiteCharacters"),
    );

/** A letter, number, punctuation, symbol or combining mark: not only joiners, soft hyphens or spaces. */
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}\p{M}]/u;

/**
 * Required (an old client that omits it gets INVALID, never a silent untick). Trimmed, NFC; blank is
 * null. At most 160 characters as Postgres counts them, and at least one visible character.
 */
const websiteLine = z
  .string({ error: "INVALID" })
  .nullable()
  .transform((value) => (value ?? "").normalize("NFC").trim() || null)
  .pipe(
    z
      .string()
      .refine(
        (value) => [...value].length <= WEBSITE_LINE_MAX,
        "websiteLineTooLong",
      )
      .refine(
        (value) => !hasHiddenCharacters(value) && VISIBLE.test(value),
        "websiteCharacters",
      )
      .nullable(),
  );

const isRealDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

const employerFields = z.object({
  companyName: text(160, normalizeCompanyName),
  field: text(80, (value) => value.trim()),
  region: z.enum(EMPLOYER_REGIONS, {
    error: (issue) => (issue.input ? "invalidRegion" : "required"),
  }),
  // Trimmed, blanks dropped, duplicates (any case) dropped before the caps.
  jobs: z
    .array(z.string())
    .transform((jobs) =>
      unique(jobs.map((job) => job.trim()).filter(Boolean), (job) =>
        job.toLowerCase(),
      ),
    )
    .refine((jobs) => jobs.length <= MAX_JOBS, "tooManyJobs")
    .refine((jobs) => jobs.every((job) => job.length <= 80), "jobTooLong"),
  departmentIds: z
    .array(z.string().min(1).max(64))
    .transform((ids) => unique(ids))
    .refine((ids) => ids.length <= MAX_DEPARTMENTS, "tooManyDepartments"),
  routes: z
    .array(z.enum(EMPLOYER_ROUTES, { error: "invalidRoute" }))
    .transform((routes) => unique(routes))
    .refine((routes) => routes.length > 0, "noRoute"),
  partnerStatus: z.enum(PARTNER_STATUSES, {
    error: (issue) => (issue.input ? "INVALID" : "required"),
  }),
  checkedBy: z
    .number({ error: "required" })
    .int("required")
    .positive("required")
    .max(2_147_483_647, "required"),
  checkedOn: z.string({ error: "required" }).superRefine((value, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (!value) return fail("required");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !isRealDate(value))
      return fail("INVALID");
    if (value < MIN_CHECKED_ON) return fail("dateTooOld");
    // Yangon today, the same on the form and the server (and the SQL trigger).
    if (value > yangonToday()) return fail("futureDate");
  }),
  // 37.1: tick only after the company agreed to be named; a ticked row needs its line.
  // Required, no default: an update that omits it must not untick the employer.
  showOnWebsite: z.boolean({ error: "INVALID" }),
  websiteLine,
});
export const EMPLOYER_FIELD_KEYS = Object.keys(employerFields.shape);

/** Ticked with no line is an error on the line (SQL CHECK employers_website_ready). */
const tickNeedsLine = <
  T extends z.ZodType<{ showOnWebsite: boolean; websiteLine: string | null }>,
>(
  schema: T,
) =>
  schema.refine((v) => !v.showOnWebsite || v.websiteLine !== null, {
    path: ["websiteLine"],
    message: "websiteLineRequired",
    // Also when other fields fail, so the form shows every error at once.
    when: ({ value }) =>
      typeof value === "object" &&
      value !== null &&
      "showOnWebsite" in value &&
      value.showOnWebsite === true,
  });

export const employerInputSchema = tickNeedsLine(employerFields);

/** A bigint id as text (1 to 2^63 - 1). */
const employerIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  // Same-length digit strings compare like numbers.
  .refine((id) => id.length < 19 || id <= "9223372036854775807");
const versionFields = {
  id: employerIdSchema,
  version: z.number().int().min(1).max(2_147_483_647),
};
export const employerUpdateInputSchema = tickNeedsLine(
  employerFields.extend(versionFields),
);
export const employerVersionInputSchema = z.object(versionFields);

export type EmployerInput = z.input<typeof employerInputSchema>;
export type EmployerValues = z.output<typeof employerInputSchema>;
export type EmployerUpdateInput = z.input<typeof employerUpdateInputSchema>;
export type EmployerVersionInput = z.input<typeof employerVersionInputSchema>;

export type EmployerFieldKey = keyof EmployerValues;
export type EmployerActionResult =
  | { ok: true; id: string; version: number }
  | {
      ok: false;
      code:
        | "INVALID"
        | "DUPLICATE_NAME"
        | "STALE_VERSION"
        | "RETIRED"
        | "NOT_FOUND"
        | "INACTIVE_CHECKER"
        | "FORBIDDEN";
      /** employers.errors keys per field. */
      fieldErrors?: Partial<Record<EmployerFieldKey, string>>;
    };

// GET /api/employers?q&route&retired&page&pageSize: bad values fall back to the defaults.
export const EMPLOYER_ROUTE_FILTERS = ["all", "e7m", "root", "care"] as const;
export type EmployerRouteFilter = (typeof EMPLOYER_ROUTE_FILTERS)[number];
export const employerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
  pageSize: z.coerce
    .number()
    .pipe(z.union(CATALOG_PAGE_SIZES.map((size) => z.literal(size))))
    .catch(5),
  // A longer search is not a real name or job; drop it rather than send it to the database.
  q: z.string().max(100).catch(""),
  route: z.enum(EMPLOYER_ROUTE_FILTERS).catch("all"),
  retired: z
    .literal("1")
    .transform(() => true)
    .catch(false),
});
export type EmployerListQuery = z.infer<typeof employerListQuerySchema>;

// Response shapes (docs/features/21-employers.md, Response shapes).
export const employerRowSchema = z.object({
  id: z.string(),
  companyName: z.string(),
  field: z.string(),
  region: z.enum(EMPLOYER_REGIONS),
  jobs: z.array(z.string()),
  routes: z.array(z.enum(EMPLOYER_ROUTES)),
  partnerStatus: z.enum(PARTNER_STATUSES),
  checkedBy: z.object({
    id: z.number().int(),
    name: z.string(),
    deactivated: z.boolean(),
  }),
  checkedOn: z.string(),
  retired: z.boolean(),
  version: z.number().int(),
  // 37.1: a retired row is never ticked; the line is kept.
  showOnWebsite: z.boolean(),
  websiteLine: z.string().nullable(),
});
export const employersListSchema = z.object({
  rows: z.array(employerRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  counts: z.object({
    all: z.number().int(),
    e7m: z.number().int(),
    root: z.number().int(),
    caregiver: z.number().int(),
  }),
});
export const employerDetailSchema = z.object({
  employer: employerRowSchema.extend({
    departments: z.array(
      // routeId (added): as in the department options.
      z.object({
        id: z.string(),
        label: z.string(),
        retired: z.boolean(),
        routeId: z.string().nullable(),
      }),
    ),
    createdBy: z.object({ name: z.string() }),
    createdAt: z.string(),
  }),
});
export const departmentOptionsSchema = z.object({
  // routeId (added): the same university and department can be offered on two routes.
  options: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      routeId: z.string().nullable(),
    }),
  ),
});
export type EmployerRow = z.infer<typeof employerRowSchema>;
export type EmployersList = z.infer<typeof employersListSchema>;
export type EmployerDetail = z.infer<typeof employerDetailSchema>;
export type DepartmentOptions = z.infer<typeof departmentOptionsSchema>;
