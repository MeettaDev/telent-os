"use server";

import { requireStaff } from "@/lib/server/staff";
import { createVisa, deleteVisa, updateVisa } from "@/lib/server/visas";
import type {
  CreateVisaInput,
  DeleteVisaInput,
  UpdateVisaInput,
  VisaResult,
} from "./schemas";

/** Any staff member. A new visa; DUPLICATE_CODE when the code (any case) exists. */
export async function createVisaAction(
  input: CreateVisaInput,
): Promise<VisaResult> {
  await requireStaff();
  return createVisa(input);
}

/** Any staff member. Label key and active flag; the code never changes. */
export async function updateVisaAction(
  input: UpdateVisaInput,
): Promise<VisaResult> {
  await requireStaff();
  return updateVisa(input);
}

/** Any staff member. Only a visa nothing uses (IN_USE otherwise). */
export async function deleteVisaAction(
  input: DeleteVisaInput,
): Promise<VisaResult> {
  await requireStaff();
  return deleteVisa(input);
}
