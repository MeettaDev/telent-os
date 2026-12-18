import { z } from "zod";
import { BODY_MAX_BYTES, bodyBytes, CONTENT_KEY_PATTERN, tiptapProblem } from "./tiptap-schema";

// 30.1 content: the one rule source for the form and the server (docs/features/30-content.md). Every field rule
// mirrors a SQL CHECK on content_items; every message is a key under content.errors in the dictionaries.

export const CONTENT_KINDS = ["video", "short", "post"] as const;
export const CONTENT_STATUSES = ["draft", "in_review", "published", "archived"] as const;
export const CONTENT_LANGUAGES = ["my", "en", "ko"] as const;
export const CONTENT_CATEGORIES = [
  "student_stories",
  "career_paths",
  "scholarships",
  "life_in_korea",
  "study_guide",
  "learn_korean",
  "inside_meetta",
] as const;
/** Onboarding goals ("Show in results for"); must match the SQL CHECK content_goals. */
export const CONTENT_GOALS = ["degree", "job", "scholar", "fast", "family"] as const;
export const CONTENT_CTAS = ["find_my_path", "scholarship_options", "learn_korean", "free_consultation"] as const;
/** The five publish ticks (Q10), stored on the published event in this shape. */
export const CHECKLIST_KEYS = ["consent", "style", "cta", "facts", "promises"] as const;
/** History actions; must match the SQL CHECK on content_item_events.action. */
export const CONTENT_EVENT_ACTIONS = [
  "created",
  "sent_to_review",
  "changes_requested",
  "published",
  "updated",
  "archived",
  "restored",
] as const;
const MAX_ROUTES = 20;
export const CONTENT_PAGE_SIZE = 20;

export type ContentKind = (typeof CONTENT_KINDS)[number];
export type ContentStatus = (typeof CONTENT_STATUSES)[number];
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number];
export type ContentCategory = (typeof CONTENT_CATEGORIES)[number];
export type ContentGoal = (typeof CONTENT_GOALS)[number];
export type ContentCta = (typeof CONTENT_CTAS)[number];
export type ContentEventAction = (typeof CONTENT_EVENT_ACTIONS)[number];

const VIDEO_HOSTS = /^https:\/\/((www|m|web|vt|vm)\.)?(youtube\.com|youtu\.be|facebook\.com|fb\.watch|tiktok\.com)\//i;
const SOURCE_URL = /^https:\/\/[^\s/]+\.\S*$/i;

const isRealDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Trims spaces, tabs and line breaks at the ends (as the SQL btrim); blank is null. */
const optionalText = (max: number) =>
  z
    .string({ error: "invalid" })
    .nullable()
    .transform((v) => (v === null ? null : v.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "") || null))
    .refine((v) => v === null || v.length <= max, "tooLong");

/** 31.1: longest Paths line, in code points (the SQL char_length in content_path_lines). */
export const PATH_LINE_MAX = 80;
/** 31.1: characters a Paths line refuses, the same class as the SQL CHECK content_path_lines (NUL, control characters
 * and line breaks, zero-width space, direction marks and overrides, line separators, BOM; ZWNJ and ZWJ pass). */
const PATH_LINE_REFUSED = /[\u0000-\u001f\u007f\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;
/** Trimmed as the SQL btrim, blank is null; 1–80 code points (the SQL char_length); needs a letter or number (zod
 * only, so a line of only NBSP, ZWNJ or ZWJ is refused). */
const pathLine = z
  .string({ error: "invalid" })
  .nullable()
  .transform((v) => (v === null ? null : v.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "") || null))
  .refine((v) => v === null || Array.from(v).length <= PATH_LINE_MAX, "tooLong")
  .refine((v) => v === null || (!PATH_LINE_REFUSED.test(v) && /[\p{L}\p{N}]/u.test(v)), "invalid");

/** 31.1: what a Paths tick is missing (SQL CHECK content_paths_ready): both lines and a summary. {} when unticked. */
export function pathsProblems(v: {
  showInPaths: boolean;
  pathBefore: string | null;
  pathAfter: string | null;
  summary: string | null;
}): Partial<Record<"pathBefore" | "pathAfter" | "summary", string>> {
  if (!v.showInPaths) return {};
  const out: Partial<Record<"pathBefore" | "pathAfter" | "summary", string>> = {};
  if (v.pathBefore === null) out.pathBefore = "required";
  if (v.pathAfter === null) out.pathAfter = "required";
  if (v.summary === null) out.summary = "requiredForPaths";
  return out;
}

const optionalDate = z
  .string({ error: "invalid" })
  .nullable()
  .transform((v) => v || null)
  .refine((v) => v === null || isRealDate(v), "invalidDate");

const unique = <T>(list: T[]) => [...new Set(list)];

/** The form's fields; dates are YYYY-MM-DD, ids are text. */
export const contentFieldsSchema = z
  .object({
    kind: z.enum(CONTENT_KINDS, { error: "required" }),
    language: z.enum(CONTENT_LANGUAGES, { error: "required" }),
    category: z.enum(CONTENT_CATEGORIES, { error: "required" }),
    title: z
      .string({ error: "required" })
      .transform((v) => v.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ""))
      .pipe(
        z
          .string()
          .min(1, "required")
          .max(140, "tooLong")
          .refine((v) => !/[\r\n]/.test(v), "oneLine"),
      ),
    summary: optionalText(300),
    coverKey: z
      .string({ error: "invalid" })
      .nullable()
      .transform((v) => v || null)
      .refine((v) => v === null || CONTENT_KEY_PATTERN.test(v), "invalid"),
    videoUrl: optionalText(500).refine(
      (v) => v === null || (!/[\s<>"'\\]/.test(v) && VIDEO_HOSTS.test(v)),
      "videoUrlInvalid",
    ),
    videoMinutes: z
      .number({ error: "invalid" })
      .int("invalid")
      .min(1, "minutesRange")
      .max(600, "minutesRange")
      .nullable(),
    body: z
      .unknown()
      .transform((v) => v ?? null)
      .superRefine((v, ctx) => {
        if (v === null) return;
        if (bodyBytes(v) > BODY_MAX_BYTES) return ctx.addIssue({ code: "custom", message: "bodyTooLong" });
        // Structure and links here; image sources are checked against the bucket URL on the server.
        const problem = tiptapProblem(v, null);
        if (problem && problem !== "imageNotOurs") ctx.addIssue({ code: "custom", message: problem });
      }),
    universityId: z
      .string({ error: "invalid" })
      .nullable()
      .transform((v) => v || null)
      .refine((v) => v === null || /^[1-9]\d{0,17}$/.test(v), "invalid"),
    routeIds: z
      .array(z.string().min(1).max(64), { error: "invalid" })
      .transform(unique)
      .refine((ids) => ids.length <= MAX_ROUTES, "tooManyRoutes"),
    showForGoals: z.array(z.enum(CONTENT_GOALS), { error: "invalid" }).transform(unique),
    cta: z.enum(CONTENT_CTAS, { error: "invalid" }).nullable(),
    featuredUntil: optionalDate,
    sourceUrl: optionalText(500).refine((v) => v === null || SOURCE_URL.test(v), "sourceUrlInvalid"),
    applicationsOpenOn: optionalDate,
    deadlineOn: optionalDate,
    studentShown: optionalText(80),
    consentSignedOn: optionalDate,
    // 31.1 Paths: required in the input (no default), so a form from before the deploy can't silently untick.
    showInPaths: z.boolean({ error: "invalid" }),
    pathBefore: pathLine,
    pathAfter: pathLine,
  })
  .superRefine((v, ctx) => {
    const fail = (field: string, message: string) => ctx.addIssue({ code: "custom", path: [field], message });
    if (v.kind === "post") {
      if (v.videoUrl !== null) fail("videoUrl", "notForPosts");
      if (v.videoMinutes !== null) fail("videoMinutes", "notForPosts");
    } else if (v.body !== null) fail("body", "postsOnly");
    if (v.applicationsOpenOn && v.deadlineOn && v.applicationsOpenOn > v.deadlineOn)
      fail("deadlineOn", "deadlineBeforeOpen");
    if (v.consentSignedOn !== null && v.studentShown === null) fail("consentSignedOn", "consentNeedsStudent");
    // 31.1: the tick needs both lines and a summary (SQL CHECK content_paths_ready).
    for (const [field, message] of Object.entries(pathsProblems(v))) fail(field, message);
  });

/** A bigint id as text. */
export const contentIdSchema = z.string().regex(/^[1-9]\d{0,17}$/);
const version = z.number().int().min(1).max(2_147_483_647);

/** Each tick must be true to publish (the form holds booleans). */
const tick = z.boolean().refine((v) => v, "checklistIncomplete");
export const checklistSchema = z.object({ consent: tick, style: tick, cta: tick, facts: tick, promises: tick });

export const createContentInputSchema = z.object({ createKey: z.uuid(), fields: contentFieldsSchema });
export const saveContentInputSchema = z.object({ id: contentIdSchema, version, fields: contentFieldsSchema });
/** From a draft: with fields (saved and published in one step). From in review (30.2): without fields. */
export const publishContentInputSchema = z.object({
  id: contentIdSchema,
  version,
  checklist: checklistSchema,
  fields: contentFieldsSchema.optional(),
});
export const contentVersionInputSchema = z.object({ id: contentIdSchema, version });
/** 30.2: draft → in review, the form saved with it (publish rules, no ticks). */
export const sendToReviewInputSchema = saveContentInputSchema;
/** 30.2: in review → draft with a comment to the editor, trimmed as the SQL btrim, 1–1000. */
export const requestChangesInputSchema = z.object({
  id: contentIdSchema,
  version,
  comment: z
    .string({ error: "commentRequired" })
    .transform((v) => v.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ""))
    .pipe(z.string().min(1, "commentRequired").max(1000, "commentTooLong")),
});

export type ContentFieldsInput = z.input<typeof contentFieldsSchema>;
export type ContentFields = z.output<typeof contentFieldsSchema>;
export type ContentFieldKey = keyof ContentFields;
export type ContentChecklist = z.output<typeof checklistSchema>;
export type CreateContentInput = z.input<typeof createContentInputSchema>;
export type SaveContentInput = z.input<typeof saveContentInputSchema>;
export type PublishContentInput = z.input<typeof publishContentInputSchema>;
export type ContentVersionInput = z.input<typeof contentVersionInputSchema>;
export type SendToReviewInput = z.input<typeof sendToReviewInputSchema>;
export type RequestChangesInput = z.input<typeof requestChangesInputSchema>;

// GET /api/content?page&q&kind&status: bad values fall back to the defaults.
export const CONTENT_KIND_FILTERS = ["all", ...CONTENT_KINDS] as const;
export type ContentKindFilter = (typeof CONTENT_KIND_FILTERS)[number];
/** 30.2: the In review chip (?status=in_review). */
export const CONTENT_STATUS_FILTERS = ["all", "in_review"] as const;
/** The In review chip stands alone: with it, the kind falls back to all (server and URL agree). */
export const contentListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
    q: z
      .string()
      .catch("")
      .transform((v) => v.normalize("NFC").trim().slice(0, 100))
      .default(""),
    kind: z.enum(CONTENT_KIND_FILTERS).catch("all").default("all"),
    status: z.enum(CONTENT_STATUS_FILTERS).catch("all").default("all"),
  })
  .transform((q) => (q.status === "in_review" ? { ...q, kind: "all" as const } : q));
export type ContentListQuery = z.output<typeof contentListQuerySchema>;
