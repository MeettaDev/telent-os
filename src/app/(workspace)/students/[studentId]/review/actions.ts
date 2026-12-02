"use server";

import type {
  DecideResult,
  ReviewInput,
} from "@/features/students/types/review";
import { decideSubmission as decide } from "@/lib/server/evidence-review-actions";
import { getStaff } from "@/lib/server/staff";

// No staff session returns UNAUTHORIZED (no redirect); the reviewer is the session user.

export async function decideSubmission(
  input: ReviewInput,
): Promise<DecideResult> {
  return decide(input, { getStaff });
}
