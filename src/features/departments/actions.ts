"use server";

import {
  createDepartmentActions,
  dbDepartmentWriter,
} from "@/lib/server/departments";
import { requireStaff } from "@/lib/server/staff";
import type {
  CreateDepartmentInput,
  CreateDepartmentResult,
  DeleteDepartmentInput,
  DeleteDepartmentResult,
  LinkDepartmentInput,
  LinkDepartmentResult,
  RenameDepartmentInput,
  RenameDepartmentResult,
  UnlinkDepartmentInput,
  UnlinkDepartmentResult,
} from "@/features/universities/catalog-schemas";

const departments = createDepartmentActions({
  requireStaff,
  writer: dbDepartmentWriter,
  log: (line) => console.info(line),
});

/** Any staff member. 26.5: a new department, name only. DUPLICATE_NAME when any department has it (any case). */
export async function createDepartment(
  input: CreateDepartmentInput,
): Promise<CreateDepartmentResult> {
  return departments.createDepartment(input);
}

/**
 * Any staff member. Renames everywhere it is linked (mobile included), only while the name is still
 * expectedName (STALE carries the current one); a case-only change of itself is allowed.
 */
export async function renameDepartment(
  input: RenameDepartmentInput,
): Promise<RenameDepartmentResult> {
  return departments.renameDepartment(input);
}

/** Any staff member. Only with no offering links (IN_USE otherwise), at expectedName. */
export async function deleteDepartment(
  input: DeleteDepartmentInput,
): Promise<DeleteDepartmentResult> {
  return departments.deleteDepartment(input);
}

/**
 * Any staff member. Links the department to a live offering at the offering's version (the dialog
 * saves at the same version), while the name is still expectedName; at most 20 per offering.
 * Bumps the version and writes the offering's history row. STALE / NOT_FOUND / ALREADY_LINKED /
 * LIMIT, and INVALID for a retired offering.
 */
export async function linkDepartment(
  input: LinkDepartmentInput,
): Promise<LinkDepartmentResult> {
  return departments.linkDepartment(input);
}

/** Any staff member. Removes the link at the offering's version unless a plan or an employer uses it (IN_USE). */
export async function unlinkDepartment(
  input: UnlinkDepartmentInput,
): Promise<UnlinkDepartmentResult> {
  return departments.unlinkDepartment(input);
}
