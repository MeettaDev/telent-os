"use server";

import { requireStaff } from "@/lib/server/staff";
import {
  createTemplateDraftActions,
  dbDraftWriter,
} from "@/lib/server/task-template-draft";
import type {
  DiscardDraftInput,
  DiscardDraftResult,
  DraftResult,
  SaveTextInput,
  StartDraftResult,
} from "./tree-schema";

const draft = createTemplateDraftActions({
  requireStaff,
  writer: dbDraftWriter,
  log: (line) => console.info(line),
});

/** Any staff member. Creates the shared draft from the latest published revision; joins the existing one (created: false) if there is one. */
export async function startDraft(): Promise<StartDraftResult> {
  return draft.startDraft();
}

/** Any staff member. STALE_VERSION when the draft changed since `version` (nothing is deleted then); NO_DRAFT when there is none. */
export async function discardDraft(
  input: DiscardDraftInput,
): Promise<DiscardDraftResult> {
  return draft.discardDraft(input);
}

/** Any staff member. Replaces one item's or sub-item's text in the draft; INVALID if a {{placeholder}} is added or dropped. */
export async function saveText(input: SaveTextInput): Promise<DraftResult> {
  return draft.saveText(input);
}
