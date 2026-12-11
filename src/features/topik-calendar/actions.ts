"use server";

import { requireStaff } from "@/lib/server/staff";
import { yangonToday } from "@/shared/checklist/status";
import {
  createTopikSessionActions,
  createTopikStudentActions,
  dbTopikSessionStore,
  dbTopikStaffStore,
} from "@/lib/server/topik-sessions";
import { createPastExamActions, dbPastExamStore } from "@/lib/server/topik-past-exams";
import type {
  CreatePastExamUploadInput,
  CreatePastExamUploadResult,
  DeletePastExamResult,
  PastExamFileLinkResult,
  PastExamIdInput,
  SavePastExamInput,
  SavePastExamResult,
  DeleteTopikSessionInput,
  RecordTopikResultInput,
  RecordTopikStudentInput,
  TopikActionResult,
  TopikStudentResult,
  TopikSessionForm,
  TopikSessionIdInput,
  UpdateTopikSessionInput,
} from "./schema";

const run = createTopikSessionActions({
  requireStaff,
  store: dbTopikSessionStore,
  log: (line) => console.info(line),
});

const students = createTopikStudentActions({
  requireStaff,
  store: dbTopikStaffStore,
  log: (line) => console.info(line),
  today: () => yangonToday(),
});

/** Any staff member. DUPLICATE_TEST_DATE when an active session has that test date. */
export async function createTopikSession(input: TopikSessionForm): Promise<TopikActionResult> {
  return run.createTopikSession(input);
}

/** Any staff member. DATES_LOCKED once a student picked it; STALE_VERSION when it changed since expectedVersion. */
export async function updateTopikSession(input: UpdateTopikSessionInput): Promise<TopikActionResult> {
  return run.updateTopikSession(input);
}

/** Any staff member. Students who picked it keep their dates; retiring a retired session is ok. */
export async function retireTopikSession(input: TopikSessionIdInput): Promise<TopikActionResult> {
  return run.retireTopikSession(input);
}

/** Any staff member. DUPLICATE_TEST_DATE while another active session has the same test date. */
export async function restoreTopikSession(input: TopikSessionIdInput): Promise<TopikActionResult> {
  return run.restoreTopikSession(input);
}

/** Any staff member (09.5). Only a session no registration ever named; IN_USE otherwise, STALE after a 5 s lock wait. */
export async function deleteTopikSession(input: DeleteTopikSessionInput): Promise<TopikActionResult> {
  return run.deleteTopikSession(input);
}

/** Any staff member (09.4). Registers the student for the session (Study done too); with a level, also Test and Score. */
export async function recordTopikStudent(input: RecordTopikStudentInput): Promise<TopikStudentResult> {
  return students.recordTopikStudent(input);
}

/** Any staff member (09.4). Her level for the current-cycle registration, from the session's test date (Q37). */
export async function recordTopikResult(input: RecordTopikResultInput): Promise<TopikStudentResult> {
  return students.recordTopikResult(input);
}

const pastExams = createPastExamActions({
  requireStaff,
  store: dbPastExamStore,
  log: (line) => console.info(line),
  // The error's name only: an SDK or driver error can carry request details or keys.
  logError: (line, error) => console.error(line, { name: error instanceof Error ? error.name : typeof error }),
});

/** Any staff member (09.5). A file row and a presigned PUT to staging; sweeps unlinked files older than 24 h first. */
export async function createPastExamUpload(input: CreatePastExamUploadInput): Promise<CreatePastExamUploadResult> {
  return pastExams.createPastExamUpload(input);
}

/** Any staff member (09.5). Create (no id) or edit (id + expectedVersion); moves a staged file into place. */
export async function savePastExam(input: SavePastExamInput): Promise<SavePastExamResult> {
  return pastExams.savePastExam(input);
}

/** Any staff member (09.5). Removes the exam and its file; NOT_FOUND when already gone. */
export async function deletePastExam(input: PastExamIdInput): Promise<DeletePastExamResult> {
  return pastExams.deletePastExam(input);
}

/** Any staff member (09.5). A 5-minute view link for the exam's file. */
export async function pastExamFileLink(input: PastExamIdInput): Promise<PastExamFileLinkResult> {
  return pastExams.pastExamFileLink(input);
}
