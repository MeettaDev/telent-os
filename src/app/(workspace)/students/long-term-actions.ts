"use server";

import { getStaff } from "@/lib/server/staff";
import {
  skipLongTermTask as skip,
  undoLongTermSkip as undo,
  type LongTermSkipResult,
} from "@/lib/server/long-term-skip";

// 28.1 Skip for now / Undo skip on TOPIK or Bank balance. No staff session returns UNAUTHORIZED (no
// redirect); the actor is the session user.

export async function skipLongTermTask(input: unknown): Promise<LongTermSkipResult> {
  return skip(input, { getStaff });
}

export async function undoLongTermSkip(input: unknown): Promise<LongTermSkipResult> {
  return undo(input, { getStaff });
}
