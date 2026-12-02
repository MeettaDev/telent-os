"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/server/staff";
import {
  changeStaffAccountRole,
  createStaffAccount,
  resetStaffPassword as resetStaffAccountPassword,
} from "@/lib/server/staff-accounts";
import { changeStaffRoleWith, type ChangeStaffRoleResult } from "./change-staff-role";
import { createStaffWith, type CreateStaffResult } from "./create-staff";
import { resetStaffPasswordWith, type ResetStaffPasswordResult } from "./reset-staff-password";
import type { ChangeStaffRoleInput, CreateStaffInput, ResetStaffPasswordInput } from "./schemas";

export type { ChangeStaffRoleInput, ChangeStaffRoleResult, CreateStaffResult, ResetStaffPasswordResult };

const log = (line: string) => console.info(line);

const runCreateStaff = createStaffWith({
  requireSuperAdmin,
  createStaffAccount: (input, actorId) => createStaffAccount(input, { source: "admin", actorId }),
  revalidatePath: (path) => revalidatePath(path),
  log,
});

/** Super admins only. Expected failures come back as error codes, never as a thrown 500. */
export async function createStaff(input: CreateStaffInput): Promise<CreateStaffResult> {
  return runCreateStaff(input);
}

const runResetStaffPassword = resetStaffPasswordWith({
  requireSuperAdmin,
  resetStaffPassword: (userId, password, actorId) =>
    resetStaffAccountPassword(userId, password, { source: "admin", actorId }, { allowSuperAdmin: false }),
  revalidatePath: (path) => revalidatePath(path),
  log,
});

/** Super admins only, never for themselves. Ends all of the target's sessions. */
export async function resetStaffPassword(input: ResetStaffPasswordInput): Promise<ResetStaffPasswordResult> {
  return runResetStaffPassword(input);
}

const runChangeStaffRole = changeStaffRoleWith({
  requireSuperAdmin,
  changeStaffRole: (actorId, userId, role) => changeStaffAccountRole(actorId, userId, role),
  revalidatePath: (path) => revalidatePath(path),
  log,
});

/** Super admins only, never for themselves; the last super admin can't be demoted. */
export async function changeStaffRole(input: ChangeStaffRoleInput): Promise<ChangeStaffRoleResult> {
  return runChangeStaffRole(input);
}
