"use server";

import type {
  CreateStudentInput,
  CreateStudentResult,
  UpdateUnclaimedStudentInput,
  UpdateUnclaimedStudentResult,
} from "@/features/students/types/create";
import { createIntakeActions } from "@/lib/server/student-intake-actions";
import { getStaff } from "@/lib/server/staff";

// No staff session returns FORBIDDEN (no redirect); each action re-checks the role.
const actions = createIntakeActions({ getStaff });

export async function createStudent(input: CreateStudentInput): Promise<CreateStudentResult> {
  return actions.createStudent(input);
}

export async function updateUnclaimedStudent(
  input: UpdateUnclaimedStudentInput,
): Promise<UpdateUnclaimedStudentResult> {
  return actions.updateUnclaimedStudent(input);
}
