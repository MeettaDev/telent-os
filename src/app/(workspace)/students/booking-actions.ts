"use server";

import {
  bookPracticeForStudent as book,
  cancelBookingForStudent as cancel,
  logPlanChangeForStudent as logChange,
  movePracticeForStudent as move,
  type BookPracticeInput,
  type BookPracticeResult,
  type CancelBookingInput,
  type CancelBookingResult,
  type LogPlanChangeInput,
  type LogPlanChangeResult,
  type MovePracticeInput,
  type MovePracticeResult,
} from "@/lib/server/staff-bookings";
import { getStaff } from "@/lib/server/staff";

// 36.5 Staff bookings and plan for the student: Cancel (any open booking), Book or Move interview
// practice, Log a plan change request. No staff session returns UNAUTHORIZED (no redirect); the actor
// is the session user. Logic and SQL: src/lib/server/staff-bookings.ts.

export async function cancelBookingForStudent(input: CancelBookingInput): Promise<CancelBookingResult> {
  return cancel(input, { getStaff });
}

export async function bookPracticeForStudent(input: BookPracticeInput): Promise<BookPracticeResult> {
  return book(input, { getStaff });
}

export async function movePracticeForStudent(input: MovePracticeInput): Promise<MovePracticeResult> {
  return move(input, { getStaff });
}

export async function logPlanChangeForStudent(input: LogPlanChangeInput): Promise<LogPlanChangeResult> {
  return logChange(input, { getStaff });
}
