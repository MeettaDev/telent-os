"use server";

import type {
  DecideResult,
  PaperReviewInput,
  ReviewInput,
} from "@/features/students/types/review";
import { decideSubmission as decide } from "@/lib/server/evidence-review-actions";
import { getStaff } from "@/lib/server/staff";

// No staff session returns UNAUTHORIZED (no redirect); the reviewer is the session user.
// Attempt scope takes ReviewInput; paper scope (Legalized papers) takes PaperReviewInput (paperId).

export async function decideSubmission(
  input: ReviewInput | PaperReviewInput,
): Promise<DecideResult> {
  return decide(input, { getStaff });
}
