import { z } from "zod";

// The one definition of staff roles, shared by the server layer and client session types.
export const STAFF_ROLES = ["super_admin", "admin"] as const;
export const staffRoleSchema = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof staffRoleSchema>;
