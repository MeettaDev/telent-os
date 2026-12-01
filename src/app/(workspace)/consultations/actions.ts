"use server";

import type {
  BookingActionInput,
  BookingActionResult,
  CreateBlockInput,
  CreateBlockResult,
  MeetingLinkInput,
  RemoveBlockInput,
  RemoveBlockResult,
} from "@/features/consultations/types";
import { createBookingActions } from "@/lib/server/consultation-actions";
import { createBlockActions } from "@/lib/server/consultation-blocks";
import { getStaff } from "@/lib/server/staff";

// No staff session returns FORBIDDEN (no redirect); each action re-checks the role.
const actions = createBookingActions({ getStaff });
const blocks = createBlockActions({ getStaff });

export async function completeBooking(
  input: BookingActionInput,
): Promise<BookingActionResult> {
  return actions.completeBooking(input);
}

export async function markNoShow(
  input: BookingActionInput,
): Promise<BookingActionResult> {
  return actions.markNoShow(input);
}

export async function markDelayed(
  input: BookingActionInput,
): Promise<BookingActionResult> {
  return actions.markDelayed(input);
}

export async function setMeetingLink(
  input: MeetingLinkInput,
): Promise<BookingActionResult> {
  return actions.setMeetingLink(input);
}

export async function createBlock(
  input: CreateBlockInput,
): Promise<CreateBlockResult> {
  return blocks.createBlock(input);
}

export async function removeBlock(
  input: RemoveBlockInput,
): Promise<RemoveBlockResult> {
  return blocks.removeBlock(input);
}
