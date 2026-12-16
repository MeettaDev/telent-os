"use server";

import { getStaff } from "@/lib/server/staff";
import {
  skipLongTermTask as skip,
  undoLongTermSkip as undo,
  type LongTermSkipResult,
} from "@/lib/server/long-term-skip";
import * as entries from "@/lib/server/long-term-entries";
import {
  uploadForStudent as upload,
  type UploadForStudentInput,
  type UploadForStudentResult,
} from "@/lib/server/long-term-uploads";
import type {
  AddBankReportInput,
  ConfirmBankStepInput,
  ConfirmTopikStudyInput,
  ConfirmTopikTestInput,
  LongTermEntryResult,
  RecordTopikHeldInput,
  RemoveBankReportInput,
  RetakeTopikInput,
} from "@/lib/server/long-term-entries";

// 28.1 Skip for now / Undo skip on TOPIK or Bank balance; 28.2 staff entries on their steps; 28.3 staff uploads. No staff
// session returns UNAUTHORIZED (no redirect); the actor is the session user.

export async function skipLongTermTask(input: unknown): Promise<LongTermSkipResult> {
  return skip(input, { getStaff });
}

export async function undoLongTermSkip(input: unknown): Promise<LongTermSkipResult> {
  return undo(input, { getStaff });
}

export async function confirmTopikStudy(input: ConfirmTopikStudyInput): Promise<LongTermEntryResult> {
  return entries.confirmTopikStudy(input, { getStaff });
}

export async function recordTopikHeld(input: RecordTopikHeldInput): Promise<LongTermEntryResult> {
  return entries.recordTopikHeld(input, { getStaff });
}

export async function confirmTopikTest(input: ConfirmTopikTestInput): Promise<LongTermEntryResult> {
  return entries.confirmTopikTest(input, { getStaff });
}

export async function retakeTopik(input: RetakeTopikInput): Promise<LongTermEntryResult> {
  return entries.retakeTopik(input, { getStaff });
}

export async function confirmBankStep(input: ConfirmBankStepInput): Promise<LongTermEntryResult> {
  return entries.confirmBankStep(input, { getStaff });
}

export async function addBankReport(input: AddBankReportInput): Promise<LongTermEntryResult> {
  return entries.addBankReport(input, { getStaff });
}

export async function removeBankReport(input: RemoveBankReportInput): Promise<LongTermEntryResult> {
  return entries.removeBankReport(input, { getStaff });
}

/**
 * 28.3: staff upload of the TOPIK certificate or the bank papers (taskKey), approved at once; 36.1: from a
 * review page ({ documentId, expectedStepId }: the read's upload.stepId).
 */
export async function uploadForStudent(input: UploadForStudentInput): Promise<UploadForStudentResult> {
  return upload(input, { getStaff });
}
