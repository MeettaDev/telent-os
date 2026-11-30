"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/server/staff";
import { createStaffAccount } from "@/lib/server/staff-accounts";
import { createStaffWith, type CreateStaffResult } from "./create-staff";
import type { CreateStaffInput } from "./schemas";

export type { CreateStaffResult };

const runCreateStaff = createStaffWith({
  requireSuperAdmin,
  createStaffAccount: (input) => createStaffAccount(input),
  revalidatePath: (path) => revalidatePath(path),
  log: (line) => console.info(line),
});

/** Super admins only. Expected failures come back as error codes, never as a thrown 500. */
export async function createStaff(input: CreateStaffInput): Promise<CreateStaffResult> {
  return runCreateStaff(input);
}
