"use server";

import { getStaff } from "@/lib/server/staff";
import {
  uploadPaperForStudent as upload,
  type UploadPaperForStudentInput,
  type UploadPaperForStudentResult,
} from "@/lib/server/paper-uploads";

// 36.3 Staff upload on per-paper steps (Legalized stages, Visa papers). No staff session returns
// UNAUTHORIZED (no redirect); the actor is the session user.

export async function uploadPaperForStudent(input: UploadPaperForStudentInput): Promise<UploadPaperForStudentResult> {
  return upload(input, { getStaff });
}
