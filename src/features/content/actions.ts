"use server";

import { createContentActions, dbContentWriter } from "@/lib/server/content";
import {
  contentPublicUrl,
  createContentImageUpload,
  defaultContentImageWriter,
} from "@/lib/server/content-images";
import { getStaff } from "@/lib/server/staff";
import type {
  ContentVersionInput,
  CreateContentInput,
  PublishContentInput,
  RequestChangesInput,
  SaveContentInput,
  SendToReviewInput,
} from "./schemas";
import type {
  ContentCreateResult,
  ContentDeleteResult,
  ContentUploadResult,
  ContentWriteResult,
} from "./types";

// 30.1 and 30.2: any active staff member; a student or signed-out session gets UNAUTHORIZED (no redirect).
const log = (line: string) => console.info(line);
const run = createContentActions({
  getStaff,
  writer: dbContentWriter,
  imageBase: () => contentPublicUrl(),
  log,
});
const upload = createContentImageUpload({
  getStaff,
  writer: defaultContentImageWriter,
  publicUrl: () => contentPublicUrl(),
  log,
});

/** A new draft at version 1 (created: true); the same createKey again returns the same item (created: false). */
export async function createContent(input: CreateContentInput): Promise<ContentCreateResult> {
  return run.createContent(input);
}

/** Draft or published. A published item is rechecked against the publish rules (NOT_READY). */
export async function saveContent(input: SaveContentInput): Promise<ContentWriteResult> {
  return run.saveContent(input);
}

/** From a draft with fields (saved and published at once); from in review without fields. All five ticks. */
export async function publishContent(input: PublishContentInput): Promise<ContentWriteResult> {
  return run.publishContent(input);
}

/** 30.2: draft → in review with the form saved (publish rules, no ticks: NOT_READY with field keys). */
export async function sendToReview(input: SendToReviewInput): Promise<ContentWriteResult> {
  return run.sendToReview(input);
}

/** 30.2: in review → draft with a comment (trimmed, 1–1000; INVALID fields.comment). Any staff member. */
export async function requestChanges(input: RequestChangesInput): Promise<ContentWriteResult> {
  return run.requestChanges(input);
}

/** Published → archived (off the website). */
export async function archiveContent(input: ContentVersionInput): Promise<ContentWriteResult> {
  return run.archiveContent(input);
}

/** Archived → draft. */
export async function restoreContent(input: ContentVersionInput): Promise<ContentWriteResult> {
  return run.restoreContent(input);
}

/** A never-published draft, with its history. */
export async function deleteContentDraft(input: ContentVersionInput): Promise<ContentDeleteResult> {
  return run.deleteContentDraft(input);
}

/** FormData { file }: JPEG or WebP (by its bytes), ≤ 2 MB, no EXIF; stored in the public content bucket. */
export async function uploadContentImage(formData: FormData): Promise<ContentUploadResult> {
  return upload(formData);
}
