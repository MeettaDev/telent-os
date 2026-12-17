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
  DeactivateStudentResult,
  ReactivateStudentInput,
  SetNextActionInput,
  SetNextActionResult,
  StudentAccountInput,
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
import { getStaff, requireStaff } from "@/lib/server/staff";
import {
  createTaskReminderActions,
  type RemindTaskInput,
  type RemindTaskResult,
  type TaskReminderInfoInput,
  type TaskReminderInfoResult,
} from "@/lib/server/task-reminders";
import { chat } from "@/lib/server/chat";
import {
  setStudentAccountDeactivated,
  studentAccountActionWith,
  studentAccountChat,
} from "@/lib/server/student-accounts";

export type { DeactivateStudentResult, ReactivateStudentInput, StudentAccountInput };
export type { RemindTaskInput, RemindTaskResult, TaskReminderInfoInput, TaskReminderInfoResult };

// No staff session returns FORBIDDEN (no redirect); each action re-checks the role.
const actions = createIntakeActions({ getStaff, studentCreated: (studentId) => chat.studentCreated(studentId) });
const detailActions = createDetailActions({ getStaff });
const planActions = createPlanActions({ getStaff });
const outcomeActions = createOutcomeActions({ getStaff });
const reminderActions = createTaskReminderActions({ getStaff });
const runChangeOwner = changeOwnerWith({
  getStaff,
  changeOwner: dbDetailStore.changeOwner,
  journeyOwner: dbDetailStore.journeyOwner,
  log: (line) => console.info(line),
});

// 16.2: any active staff member deactivates or reactivates a student (requireStaff redirects otherwise).
const studentAccountDeps = {
  requireStaff,
  deactivate: (actorId: number, studentId: number) => setStudentAccountDeactivated(actorId, studentId, "deactivate"),
  reactivate: (actorId: number, studentId: number, expectedKind: "self" | "staff") =>
    setStudentAccountDeactivated(actorId, studentId, "reactivate", { expectedKind }),
  log: (line: string) => console.info(line),
  chat: studentAccountChat({
    ensureStudentChannel: (studentId) => chat.ensureStudentChannel(studentId),
    // The gateway's revokeTokens; the helper's "staff" name predates student tokens.
    revokeTokens: (userId) => chat.revokeStaffTokens(userId),
  }),
};
const runDeactivateStudent = studentAccountActionWith(studentAccountDeps, "deactivate");
const runReactivateStudent = studentAccountActionWith(studentAccountDeps, "reactivate");

/** Signs the student out, cancels upcoming bookings and freezes chat. Also on a self-deleted student. */
export async function deactivateStudent(input: StudentAccountInput): Promise<DeactivateStudentResult> {
  return runDeactivateStudent(input);
}

/** Clears either kind of marker (the one the page showed, else "changed"); chat reopens. Cancelled bookings stay cancelled. */
export async function reactivateStudent(input: ReactivateStudentInput): Promise<DeactivateStudentResult> {
  return runReactivateStudent(input);
}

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

/** 27.2: the task's last reminder (38.1: of one step when stepKey is given) and the student's Task updates switch, for the Remind dialog. */
export async function taskReminderInfo(input: TaskReminderInfoInput): Promise<TaskReminderInfoResult> {
  return reminderActions.taskReminderInfo(input);
}

/** 27.2: remind the student of a To do task (38.1: of one open step with stepId); one requestKey per opened dialog (a retry is one row). */
export async function remindTask(input: RemindTaskInput): Promise<RemindTaskResult> {
  return reminderActions.remindTask(input);
}
