"use server";

import type {
  CreateStudentInput,
  CreateStudentResult,
  UpdateUnclaimedStudentInput,
  UpdateUnclaimedStudentResult,
} from "@/features/students/types/create";
import type { SetNextActionInput, SetNextActionResult } from "@/features/students/types/detail";
import { createDetailActions } from "@/lib/server/student-detail";
import { createIntakeActions } from "@/lib/server/student-intake-actions";
import { getStaff } from "@/lib/server/staff";

// No staff session returns FORBIDDEN (no redirect); each action re-checks the role.
const actions = createIntakeActions({ getStaff });
const detailActions = createDetailActions({ getStaff });

export async function createStudent(input: CreateStudentInput): Promise<CreateStudentResult> {
  return actions.createStudent(input);
}

export async function updateUnclaimedStudent(
  input: UpdateUnclaimedStudentInput,
): Promise<UpdateUnclaimedStudentResult> {
  return actions.updateUnclaimedStudent(input);
}

export async function setNextAction(input: SetNextActionInput): Promise<SetNextActionResult> {
  return detailActions.setNextAction(input);
}
