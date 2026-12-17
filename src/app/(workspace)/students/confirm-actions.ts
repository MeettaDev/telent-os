"use server";

import {
  chooseHospitalForStudent as chooseHospital,
  confirmForStudent as confirm,
  markItemDoneForStudent as markDone,
  type ChooseHospitalForStudentInput,
  type ConfirmForStudentInput,
  type ConfirmForStudentResult,
  type MarkItemDoneForStudentInput,
} from "@/lib/server/confirm-for-student";
import { getStaff } from "@/lib/server/staff";

// 36.4 Staff confirms and choices for the student: Finish papers / Confirm (Visa papers, Before flight,
// Confirm arrival), Choose hospital (TB), Mark done on a staff-added student confirmation step. No staff
// session returns UNAUTHORIZED (no redirect); the actor is the session user.

export async function confirmForStudent(input: ConfirmForStudentInput): Promise<ConfirmForStudentResult> {
  return confirm(input, { getStaff });
}

export async function chooseHospitalForStudent(input: ChooseHospitalForStudentInput): Promise<ConfirmForStudentResult> {
  return chooseHospital(input, { getStaff });
}

export async function markItemDoneForStudent(input: MarkItemDoneForStudentInput): Promise<ConfirmForStudentResult> {
  return markDone(input, { getStaff });
}
