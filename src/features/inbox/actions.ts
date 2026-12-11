"use server";

import type { AttachmentGateway, DeleteAttachmentResult } from "@/lib/server/chat-attachments";
import type { BookCallInput, BookCallResult } from "@/lib/server/inbox-book-call";
import type { ChatReadChangedResult } from "@/lib/server/inbox";
import type { AskForFileInput, AskForFileResult, UndoFileRequestResult } from "@/lib/server/inbox-file-request";
import type { ShareGuideInput, ShareGuideResult } from "@/lib/server/inbox-share-guide";

export type {
  AskForFileInput,
  AskForFileResult,
  BookCallInput,
  BookCallResult,
  ChatReadChangedResult,
  DeleteAttachmentResult,
  ShareGuideInput,
  ShareGuideResult,
  UndoFileRequestResult,
};

// Server modules load on first call: queries.ts imports these actions, and the auth, chat and
// database clients must not load with it (node tests import queries.ts without server env).
const getStaff = async () => (await import("@/lib/server/staff")).getStaff();

let gateway: AttachmentGateway | null = null;

/**
 * Active staff only, own messages with at least one image or file: removes the files from Stream
 * storage, then soft-deletes the message ("Message deleted"). A repeat on an already-deleted own
 * message is ok. On ok, invalidate `inboxKeys` (thread previews).
 */
export async function deleteStaffAttachmentMessage(messageId: string): Promise<DeleteAttachmentResult> {
  const { createDeleteStaffAttachmentMessage } = await import("@/lib/server/chat-attachments");
  const { streamAttachmentGateway } = await import("@/lib/server/stream-gateway");
  return createDeleteStaffAttachmentMessage({
    getStaff,
    gateway: () => (gateway ??= streamAttachmentGateway()),
  })(messageId);
}

const fileRequest = async () => {
  const m = await import("@/lib/server/inbox-file-request");
  return m.fileRequestDeps(getStaff);
};

/**
 * Active staff only. Re-checks the paper under the journey lock, sets the step's due date (23:59:59
 * Yangon), then posts the card as the signed-in staff member. CHAT_FAILED: the date IS set; retry
 * with the same requestId posts the card only. On ok, invalidate the requestable-files key.
 */
export async function askForFile(input: AskForFileInput): Promise<AskForFileResult> {
  const { createAskForFile } = await import("@/lib/server/inbox-file-request");
  return createAskForFile(await fileRequest())(input);
}

/** The sender only, within 15 s of the card: soft-deletes it and restores the previous due date if unchanged. */
export async function undoFileRequest(input: { requestId: string }): Promise<UndoFileRequestResult> {
  const { createUndoFileRequest } = await import("@/lib/server/inbox-file-request");
  return createUndoFileRequest(await fileRequest())(input);
}

/**
 * Active staff only. Books a consultation for the student under the 03 rules, then posts the 13.3
 * consultation_booked event (and the first-booking introduction). A double click returns the same
 * booking. On ok, invalidate the Consultations keys and the booking-slots key.
 */
export async function bookCallForStudent(input: BookCallInput): Promise<BookCallResult> {
  const { bookCallDeps, createBookCallForStudent } = await import("@/lib/server/inbox-book-call");
  return createBookCallForStudent(bookCallDeps(getStaff))(input);
}

/**
 * Active staff only. Posts the guide card (13.5) as the signed-in staff member: text = the note, or
 * "📘 <title>" when blank. ARCHIVED / NOT_FOUND: reload the picker. A retry with the same requestId
 * posts nothing twice. On ok, invalidate `inboxKeys` (thread previews).
 */
export async function shareGuide(input: ShareGuideInput): Promise<ShareGuideResult> {
  const { createShareGuide, shareGuideDeps } = await import("@/lib/server/inbox-share-guide");
  return createShareGuide(shareGuideDeps(getStaff))(input);
}

/**
 * Active staff only, no input (13.6): call after `markRead` resolves. Drops the server's shared 30 s
 * Stream cache, so the next dashboard and notifications read sees the new read state; then
 * invalidate the dashboard and notifications keys.
 */
export async function chatReadChanged(): Promise<ChatReadChangedResult> {
  const { createChatReadChanged } = await import("@/lib/server/inbox");
  return createChatReadChanged({ getStaff })();
}
