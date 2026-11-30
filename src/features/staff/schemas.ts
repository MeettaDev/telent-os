import type { z } from "zod";
import { staffAccountSchema } from "@/lib/staff-schemas";

/** The Add staff form and createStaff action: the shared staff account rules. */
export const createStaffSchema = staffAccountSchema;

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
