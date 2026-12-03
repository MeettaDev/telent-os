import { z } from "zod";
import { staffRoleSchema } from "@/lib/staff-role";

// The one set of staff account field rules, shared by client forms, Server Actions, the server
// layer and the CLI. Messages are copy keys; forms map them to en/my text, the CLI to English.
export const staffNameSchema = z.string().trim().min(1, { message: "required" }).max(100, { message: "nameLength" });

export const staffEmailSchema = z.string().trim().toLowerCase().pipe(z.email({ message: "invalidEmail" }));

// Better Auth's limits: 8 (configured) to 128 (its default max).
export const staffPasswordSchema = z
  .string()
  .min(8, { message: "passwordLength" })
  .max(128, { message: "passwordLength" })
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { message: "invalidCharacters" });

export const staffAccountSchema = z.object({
  name: staffNameSchema,
  email: staffEmailSchema,
  password: staffPasswordSchema,
  role: staffRoleSchema,
});

/** One row of the staff list, as the server sends it and the client parses it. */
export const staffMemberSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string(),
  role: staffRoleSchema,
  createdAt: z.string(),
  deactivated: z.boolean(),
});

export type StaffMember = z.infer<typeof staffMemberSchema>;
