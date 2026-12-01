import { z } from "zod";
import { actorSchema, dateSchema } from "./student";

// Students list contract (feature doc 02.1): GET /api/students?page=&pageSize=&q=&turn=

export const journeyStages = [
  "consultation",
  "documents",
  "application",
  "visa",
  "arrival",
  "study",
] as const;

/** Query params. Omit `q`/`turn` for "everyone"; a bad page, size or turn is a 400. */
export const studentsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // The sizes the shared Pagination offers.
  pageSize: z.enum(["5", "10", "25", "100"]).default("5").transform(Number),
  // Name or email, case-insensitive; blank means no search.
  q: z
    .string()
    .trim()
    .max(100)
    // Postgres rejects NUL; no control character belongs in a name or email search.
    .refine((q) => !/[\u0000-\u001f\u007f]/.test(q))
    .optional()
    .transform((q) => q || undefined),
  turn: actorSchema.optional(),
});

export const studentListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string().nullable(),
  image: z.string().nullable(),
  // notSignedUp: staff-created and not claimed yet (`at` null); signedUp: claimedAt or createdAt.
  signUp: z.discriminatedUnion("state", [
    z.object({ state: z.literal("notSignedUp"), at: z.null() }),
    z.object({ state: z.literal("signedUp"), at: z.iso.datetime() }),
  ]),
  // From the active journey; all null when the student has none.
  stage: z.enum(journeyStages).nullable(),
  customAction: z.string().nullable(),
  nextCheck: dateSchema.nullable(),
  turn: actorSchema.nullable(),
  owner: z.object({ id: z.number().int(), name: z.string() }).nullable(),
});

export const studentsListSchema = z.object({
  rows: z.array(studentListRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

export type StudentsListQuery = z.infer<typeof studentsListQuerySchema>;
export type StudentListRow = z.infer<typeof studentListRowSchema>;
export type StudentsList = z.infer<typeof studentsListSchema>;
export type JourneyStage = (typeof journeyStages)[number];
