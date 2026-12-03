import { z } from "zod";
import { staffRoleSchema } from "@/lib/staff-role";
import { staffAccountSchema, staffPasswordSchema } from "@/lib/staff-schemas";

/** The Add staff form and createStaff action: the shared staff account rules. */
export const createStaffSchema = staffAccountSchema;

export type CreateStaffInput = z.infer<typeof createStaffSchema>;

// users.id is a Postgres int4; larger IDs would reach the database and fail as a 500.
const userIdSchema = z.number().int().positive().max(2_147_483_647);

/** The Reset password dialog and resetStaffPassword action. */
export const resetStaffPasswordSchema = z.object({ userId: userIdSchema, password: staffPasswordSchema });

export type ResetStaffPasswordInput = z.infer<typeof resetStaffPasswordSchema>;

/** The Change role dialog and changeStaffRole action. */
export const changeStaffRoleSchema = z.object({ userId: userIdSchema, role: staffRoleSchema });

export type ChangeStaffRoleInput = z.infer<typeof changeStaffRoleSchema>;

/** The Deactivate and Reactivate dialogs and their actions. */
export const staffUserIdSchema = z.object({ userId: userIdSchema });

export type StaffUserIdInput = z.infer<typeof staffUserIdSchema>;
