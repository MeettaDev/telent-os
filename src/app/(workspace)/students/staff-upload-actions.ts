"use server";

import { getStaff } from "@/lib/server/staff";
import {
  completeStaffUpload as complete,
  createStaffUpload as create,
  type CompleteStaffUploadResult,
  type CreateStaffUploadResult,
} from "@/lib/server/staff-uploads";

/** Starts a staff file upload: `{studentId, stepId, name, mimeType, sizeBytes}` → a presigned PUT. */
export async function createStaffUpload(input: unknown): Promise<CreateStaffUploadResult> {
  return create(input, { getStaff });
}

/** Finishes it after the PUT: `{studentId, fileId}` → the stored file. Retry-safe. */
export async function completeStaffUpload(input: unknown): Promise<CompleteStaffUploadResult> {
  return complete(input, { getStaff });
}
