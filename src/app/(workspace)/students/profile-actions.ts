"use server";

import { after } from "next/server";
import { chat } from "@/lib/server/chat";
import { getStaff } from "@/lib/server/staff";
import {
  saveOnboardingForStudent as saveOnboarding,
  updateStudentProfile as updateProfile,
  type SaveOnboardingForStudentInput,
  type SaveOnboardingForStudentResult,
  type UpdateStudentProfileInput,
  type UpdateStudentProfileResult,
} from "@/lib/server/student-profile";

// 36.6 Staff profile and onboarding for a signed-up student: name and city, and one onboarding snapshot.
// No staff session returns UNAUTHORIZED (no redirect); written_by is always the session user, never input.
// Logic and SQL: src/lib/server/student-profile.ts.

/**
 * Her Stream name after a rename, run after the response (`after`), so a slow Stream call never holds the
 * save: chat.ts ensureStudentChannel re-reads it; never throws (logs by id).
 */
const refreshChat = async (studentId: number) => after(() => chat.studentCreated(studentId));

export async function updateStudentProfile(input: UpdateStudentProfileInput): Promise<UpdateStudentProfileResult> {
  return updateProfile(input, { getStaff, refreshChat });
}

export async function saveOnboardingForStudent(input: SaveOnboardingForStudentInput): Promise<SaveOnboardingForStudentResult> {
  return saveOnboarding(input, { getStaff, refreshChat });
}
