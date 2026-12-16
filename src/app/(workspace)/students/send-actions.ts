"use server";

import { getStaff } from "@/lib/server/staff";
import {
  sendForStudent as send,
  type SendForStudentInput,
  type SendForStudentResult,
} from "@/lib/server/send-for-student";

// 36.2 Send for student on a complete-on-send step (tuition receipt, embassy receipt, ticket, dorm
// contract, ARC). No staff session returns UNAUTHORIZED (no redirect); the actor is the session user.

export async function sendForStudent(input: SendForStudentInput): Promise<SendForStudentResult> {
  return send(input, { getStaff });
}
