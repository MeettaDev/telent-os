"use server";

import { revalidatePath } from "next/cache";
import { chat } from "@/lib/server/chat";
import { requireSuperAdmin } from "@/lib/server/staff";
import {
  changeStaffAccountRole,
  createStaffAccount,
  setStaffAccountDeactivated,
  resetStaffPassword as resetStaffAccountPassword,
} from "@/lib/server/staff-accounts";
import { changeStaffRoleWith, type ChangeStaffRoleResult } from "./change-staff-role";
import { createStaffWith, type CreateStaffResult } from "./create-staff";
import { setStaffDeactivatedWith, type DeactivateStaffResult } from "./deactivate-staff";
import { resetStaffPasswordWith, type ResetStaffPasswordResult } from "./reset-staff-password";
import type { ChangeStaffRoleInput, CreateStaffInput, ResetStaffPasswordInput, StaffUserIdInput } from "./schemas";

export type {
  ChangeStaffRoleInput,
  ChangeStaffRoleResult,
  CreateStaffResult,
  DeactivateStaffResult,
  ResetStaffPasswordResult,
  StaffUserIdInput,
};

const log = (line: string) => console.info(line);

const runCreateStaff = createStaffWith({
  requireSuperAdmin,
  createStaffAccount: (input, actorId) => createStaffAccount(input, { source: "admin", actorId }),
  revalidatePath: (path) => revalidatePath(path),
  log,
  staffCreated: (userId) => chat.staffCreated(userId),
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

const deactivationDeps = {
  requireSuperAdmin,
  setDeactivated: setStaffAccountDeactivated,
  revalidatePath: (path: string) => revalidatePath(path),
  log,
  chat: {
    staffDeactivated: (userId: number) => chat.staffDeactivated(userId),
    staffReactivated: (userId: number) => chat.staffReactivated(userId),
  },
};
const runDeactivateStaff = setStaffDeactivatedWith(deactivationDeps, "deactivate");
const runReactivateStaff = setStaffDeactivatedWith(deactivationDeps, "reactivate");

/** Super admins only, never themselves or the last active super admin. Ends their sessions and unassigns their students. */
export async function deactivateStaff(input: StaffUserIdInput): Promise<DeactivateStaffResult> {
  return runDeactivateStaff(input);
}

/** Super admins only. Gives access back with the old password; their students stay unassigned. */
export async function reactivateStaff(input: StaffUserIdInput): Promise<DeactivateStaffResult> {
  return runReactivateStaff(input);
}
