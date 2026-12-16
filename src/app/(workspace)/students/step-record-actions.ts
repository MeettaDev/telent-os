"use server";

import { getStaff } from "@/lib/server/staff";
import {
  markItemDone as markDone,
  recordStepOutcome as record,
  setItemAppointment as setAppointment,
  undoItemDone as undoDone,
  type RecordResult,
} from "@/lib/server/step-records";

// 09.0 staff step records (area 11: embassy details and visa result). No staff session returns
// UNAUTHORIZED (no redirect); the recorder is the session user. Area 10 has its own actions.

export async function recordStepOutcome(input: unknown): Promise<RecordResult> {
  return record(input, { getStaff });
}

// 35.4 staff-added items: Set appointment, Mark done, Undo done (inputs in lib/server/step-records.ts).

export async function setItemAppointment(input: unknown): Promise<RecordResult> {
  return setAppointment(input, { getStaff });
}

export async function markItemDone(input: unknown): Promise<RecordResult> {
  return markDone(input, { getStaff });
}

export async function undoItemDone(input: unknown): Promise<RecordResult> {
  return undoDone(input, { getStaff });
}
