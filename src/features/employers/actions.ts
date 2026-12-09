"use server";

import {
  createEmployerActions,
  dbEmployerWriter,
} from "@/lib/server/employers";
import { requireStaff } from "@/lib/server/staff";
import type {
  EmployerActionResult,
  EmployerInput,
  EmployerUpdateInput,
  EmployerVersionInput,
} from "./schemas";

const run = createEmployerActions({
  requireStaff,
  writer: dbEmployerWriter,
  log: (line) => console.info(line),
});

/** Any staff member. A new employer at version 1; DUPLICATE_NAME for a name in use (any case, retired too). */
export async function createEmployer(
  input: EmployerInput,
): Promise<EmployerActionResult> {
  return run.createEmployer(input);
}

/** Any staff member. STALE_VERSION when changed since `version`, RETIRED when retired; links replaced. */
export async function updateEmployer(
  input: EmployerUpdateInput,
): Promise<EmployerActionResult> {
  return run.updateEmployer(input);
}

/** Any staff member. Already retired is ok with the current version. */
export async function retireEmployer(
  input: EmployerVersionInput,
): Promise<EmployerActionResult> {
  return run.retireEmployer(input);
}

/** Any staff member. Already active is ok with the current version. */
export async function restoreEmployer(
  input: EmployerVersionInput,
): Promise<EmployerActionResult> {
  return run.restoreEmployer(input);
}
