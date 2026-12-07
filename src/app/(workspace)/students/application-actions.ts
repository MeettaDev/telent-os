"use server";

import { getStaff } from "@/lib/server/staff";
import * as records from "@/lib/server/application-records";
import type { ApplicationRecordResult } from "@/lib/server/application-records";

// 10.2 University application records. No staff session returns UNAUTHORIZED (no redirect); the
// recorder is the session user. Inputs: src/features/students/lib/application-records.ts.

export async function recordApplicationSent(input: unknown): Promise<ApplicationRecordResult> {
  return records.recordApplicationSent(input, { getStaff });
}

export async function recordSchoolInterview(input: unknown): Promise<ApplicationRecordResult> {
  return records.recordSchoolInterview(input, { getStaff });
}

export async function recordApplicationResult(input: unknown): Promise<ApplicationRecordResult> {
  return records.recordApplicationResult(input, { getStaff });
}

export async function changeTuitionInvoice(input: unknown): Promise<ApplicationRecordResult> {
  return records.changeTuitionInvoice(input, { getStaff });
}

export async function recordAdmissionCertificate(input: unknown): Promise<ApplicationRecordResult> {
  return records.recordAdmissionCertificate(input, { getStaff });
}

export type { ApplicationRecordCode, ApplicationRecordResult } from "@/lib/server/application-records";
