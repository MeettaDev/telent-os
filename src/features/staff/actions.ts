"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/server/staff";
import { createStaffAccount, resetStaffPassword as resetStaffAccountPassword } from "@/lib/server/staff-accounts";
import { createStaffWith, type CreateStaffResult } from "./create-staff";
import { resetStaffPasswordWith, type ResetStaffPasswordResult } from "./reset-staff-password";
import type { CreateStaffInput, ResetStaffPasswordInput } from "./schemas";

export type { CreateStaffResult, ResetStaffPasswordResult };

const log = (line: string) => console.info(line);

const runCreateStaff = createStaffWith({
  requireSuperAdmin,
  createStaffAccount: (input) => createStaffAccount(input),
  revalidatePath: (path) => revalidatePath(path),
  log,
});

/** Super admins only. Expected failures come back as error codes, never as a thrown 500. */
export async function createStaff(input: CreateStaffInput): Promise<CreateStaffResult> {
  return runCreateStaff(input);
}

const runResetStaffPassword = resetStaffPasswordWith({
  requireSuperAdmin,
  resetStaffPassword: (userId, password) => resetStaffAccountPassword(userId, password, undefined, { allowSuperAdmin: false }),
  revalidatePath: (path) => revalidatePath(path),
  log,
});

/** Super admins only, never for themselves. Ends all of the target's sessions. */
export async function resetStaffPassword(input: ResetStaffPasswordInput): Promise<ResetStaffPasswordResult> {
  return runResetStaffPassword(input);
}
