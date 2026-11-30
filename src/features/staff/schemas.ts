import { z } from "zod";
import { staffAccountSchema, staffPasswordSchema } from "@/lib/staff-schemas";

/** The Add staff form and createStaff action: the shared staff account rules. */
export const createStaffSchema = staffAccountSchema;

export type CreateStaffInput = z.infer<typeof createStaffSchema>;

/** The Reset password dialog and resetStaffPassword action. */
export const resetStaffPasswordSchema = z.object({
  // users.id is a Postgres int4; larger IDs would reach the database and fail as a 500.
  userId: z.number().int().positive().max(2_147_483_647),
  password: staffPasswordSchema,
});

export type ResetStaffPasswordInput = z.infer<typeof resetStaffPasswordSchema>;
