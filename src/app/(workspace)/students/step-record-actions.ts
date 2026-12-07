"use server";

import { getStaff } from "@/lib/server/staff";
import { recordStepOutcome as record, type RecordResult } from "@/lib/server/step-records";

// 09.0 staff step records (area 11: embassy details and visa result). No staff session returns
// UNAUTHORIZED (no redirect); the recorder is the session user. Area 10 has its own actions.

export async function recordStepOutcome(input: unknown): Promise<RecordResult> {
  return record(input, { getStaff });
}
