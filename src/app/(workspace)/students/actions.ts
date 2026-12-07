"use server";

import type {
  CreateStudentInput,
  CreateStudentResult,
  RecordContactInput,
  RecordContactResult,
  UpdateIntakeInput,
  UpdateIntakeResult,
  UpdateUnclaimedStudentInput,
  UpdateUnclaimedStudentResult,
} from "@/features/students/types/create";
import type {
  ChangeOwnerInput,
  ChangeOwnerResult,
  SetNextActionInput,
  SetNextActionResult,
} from "@/features/students/types/detail";
import type {
  ConfirmForStudentInput,
  ConfirmForStudentResult,
  DeclineChangeRequestInput,
  DeclineChangeRequestResult,
  SendPlanInput,
  SendPlanResult,
  WithdrawPlanReplacementResult,
} from "@/features/students/types/plan";
import type {
  ChangeOutcomeInput,
  OutcomeResult,
  RecordOutcomeInput,
  RescheduleInput,
  WalkInInput,
} from "@/features/students/lib/consultation-outcome";
import { changeOwnerWith } from "@/features/students/lib/change-owner";
import { createOutcomeActions } from "@/lib/server/consultation-outcome";
import { createDetailActions, dbDetailStore } from "@/lib/server/student-detail";
import { createPlanActions } from "@/lib/server/student-plan";
import { createIntakeActions } from "@/lib/server/student-intake-actions";
import { getStaff } from "@/lib/server/staff";
import { chat } from "@/lib/server/chat";

// No staff session returns FORBIDDEN (no redirect); each action re-checks the role.
const actions = createIntakeActions({ getStaff, studentCreated: (studentId) => chat.studentCreated(studentId) });
const detailActions = createDetailActions({ getStaff });
const planActions = createPlanActions({ getStaff });
const outcomeActions = createOutcomeActions({ getStaff });
const runChangeOwner = changeOwnerWith({
  getStaff,
  changeOwner: dbDetailStore.changeOwner,
  journeyOwner: dbDetailStore.journeyOwner,
  log: (line) => console.info(line),
});

export async function createStudent(input: CreateStudentInput): Promise<CreateStudentResult> {
  return actions.createStudent(input);
}

export async function updateUnclaimedStudent(
  input: UpdateUnclaimedStudentInput,
): Promise<UpdateUnclaimedStudentResult> {
  return actions.updateUnclaimedStudent(input);
}

export async function updateIntake(input: UpdateIntakeInput): Promise<UpdateIntakeResult> {
  return actions.updateIntake(input);
}

export async function recordContact(input: RecordContactInput): Promise<RecordContactResult> {
  return actions.recordContact(input);
}

export async function setNextAction(input: SetNextActionInput): Promise<SetNextActionResult> {
  return detailActions.setNextAction(input);
}

// 15.3: any active staff member changes a student's owner.
export async function changeOwner(input: ChangeOwnerInput): Promise<ChangeOwnerResult> {
  return runChangeOwner(input);
}

// 02.7 consultation outcome, reschedule and walk-in.
export async function recordOutcome(input: RecordOutcomeInput): Promise<OutcomeResult> {
  return outcomeActions.recordOutcome(input);
}

export async function changeOutcome(input: ChangeOutcomeInput): Promise<OutcomeResult> {
  return outcomeActions.changeOutcome(input);
}

export async function rescheduleBooking(input: RescheduleInput): Promise<OutcomeResult> {
  return outcomeActions.rescheduleBooking(input);
}

export async function recordWalkIn(input: WalkInInput): Promise<OutcomeResult> {
  return outcomeActions.recordWalkIn(input);
}

export async function sendPlan(input: SendPlanInput): Promise<SendPlanResult> {
  return planActions.sendPlan(input);
}

export async function confirmForStudent(input: ConfirmForStudentInput): Promise<ConfirmForStudentResult> {
  return planActions.confirmForStudent(input);
}

export async function declineChangeRequest(
  input: DeclineChangeRequestInput,
): Promise<DeclineChangeRequestResult> {
  return planActions.declineChangeRequest(input);
}

/** 09.0: withdraw a replacement plan; `{ studentId, expectedPlanVersion }`, staff from the session. */
export async function withdrawPlanReplacement(input: unknown): Promise<WithdrawPlanReplacementResult> {
  return planActions.withdrawPlanReplacement(input);
}
