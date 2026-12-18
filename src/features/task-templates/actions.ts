"use server";

import { requireStaff } from "@/lib/server/staff";
import {
  createTemplateDraftActions,
  dbDraftWriter,
} from "@/lib/server/task-template-draft";
import { dbCatalog } from "@/lib/server/task-template-applies";
import {
  createTemplateSampleActions,
  r2SampleStore,
} from "@/lib/server/template-samples";
import {
  createPublishActions,
  dbPublishStore,
} from "@/lib/server/task-template-publish";
import type {
  AddItemInput,
  AddNodeResult,
  AddPaperInput,
  AddPaperResult,
  AddSubItemInput,
  DeleteNodeInput,
  DeletePaperInput,
  MoveNodeInput,
  MoveToStageInput,
  MoveToStageResult,
  AddStageInput,
  DeleteStageInput,
  MoveStageInput,
  UpdateStageInput,
  MovePaperInput,
  UpdatePaperInput,
  DiscardDraftInput,
  DiscardDraftResult,
  DraftResult,
  SaveTextInput,
  SetAppliesInput,
  SetPaperAppliesInput,
  PublishDraftInput,
  PublishResult,
  SignTemplateSamplesInput,
  SignTemplateSamplesResult,
  TemplateSampleUploadResult,
  StartDraftInput,
  StartDraftResult,
} from "./tree-schema";

const draft = createTemplateDraftActions({
  requireStaff,
  writer: dbDraftWriter,
  catalog: dbCatalog,
  log: (line) => console.info(line),
});

const samples = createTemplateSampleActions({
  requireStaff,
  store: r2SampleStore,
  log: (line) => console.info(line),
});

const publisher = createPublishActions({
  requireStaff,
  writer: dbDraftWriter,
  store: dbPublishStore,
  log: (line) => console.info(line),
});

/**
 * Any staff member. Without input: creates the shared draft from the latest published revision,
 * or joins the existing one (created: false). 18.5: `{ fromRevision }` copies that revision
 * (DRAFT_EXISTS when a draft exists); `{ fromRevision, replace: true, version }` overwrites it.
 */
export async function startDraft(
  input?: StartDraftInput,
): Promise<StartDraftResult> {
  return draft.startDraft(input);
}

/** Any staff member. PUBLISH_BLOCKED (with the problem count) unless publish-check lists none; STALE_VERSION when the draft or the live revision moved. */
export async function publishDraft(
  input: PublishDraftInput,
): Promise<PublishResult> {
  return publisher.publishDraft(input);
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

// ---- 18.3: add, delete, reorder. Any staff member; version-checked; codes only. ----

/** Documents: a new task with its first step (a single item); elsewhere a last top-level step of the stage's task. */
export async function addItem(input: AddItemInput): Promise<AddNodeResult> {
  return draft.addItem(input);
}

/** Documents: a new step of the item's task; elsewhere a child step of the item's step. */
export async function addSubItem(
  input: AddSubItemInput,
): Promise<AddNodeResult> {
  return draft.addSubItem(input);
}

/** Removes the item or sub-item with its children and papers. PROTECTED for a locked node. */
export async function deleteNode(input: DeleteNodeInput): Promise<DraftResult> {
  return draft.deleteNode(input);
}

/**
 * `direction`: swaps with the neighbour among its own siblings (INVALID at either end).
 * `toIndex` (35.2 drag): puts it at that place among its own siblings (INVALID past the end).
 */
export async function moveNode(input: MoveNodeInput): Promise<DraftResult> {
  return draft.moveNode(input);
}

/**
 * 35.2: moves an item (not a sub-item) to the end of another stage; `id` is its page id there
 * (a new task key when it enters Documents). CANT_MOVE, PROTECTED, REFERENCED, LAST_ITEM, UNKNOWN_STAGE.
 */
export async function moveToStage(
  input: MoveToStageInput,
): Promise<MoveToStageResult> {
  return draft.moveToStage(input);
}

/** Adds a paper to an upload step; returns its new code. */
export async function addPaper(input: AddPaperInput): Promise<AddPaperResult> {
  return draft.addPaper(input);
}

/** Replaces a paper's editable fields (the code never changes). */
export async function updatePaper(
  input: UpdatePaperInput,
): Promise<DraftResult> {
  return draft.updatePaper(input);
}

/** PROTECTED for a locked paper. */
export async function deletePaper(
  input: DeletePaperInput,
): Promise<DraftResult> {
  return draft.deletePaper(input);
}

/** Swaps with the neighbouring paper of the same step; INVALID at either end. */
export async function movePaper(input: MovePaperInput): Promise<DraftResult> {
  return draft.movePaper(input);
}

// ---- 18.4: Applies to. Any staff member; version-checked; ids must exist and be active. ----

/** An item's conditions ([] = all students); a sub-item is INVALID (it follows its item). */
export async function setApplies(input: SetAppliesInput): Promise<DraftResult> {
  return draft.setApplies(input);
}

/** A paper's conditions: they only narrow its item. */
export async function setPaperApplies(
  input: SetPaperAppliesInput,
): Promise<DraftResult> {
  return draft.setPaperApplies(input);
}

// ---- 35.3: staff stages. Any staff member; version-checked; codes only. ----

/** A staff stage, last in the list; `id` is its key ("stage-<slug>" of the English title, "-2"… when taken). TOO_MANY_STAGES. */
export async function addStage(input: AddStageInput): Promise<AddNodeResult> {
  return draft.addStage(input);
}

/** A staff stage's title and icon (its key never changes). PROTECTED for a built-in. */
export async function updateStage(
  input: UpdateStageInput,
): Promise<DraftResult> {
  return draft.updateStage(input);
}

/** An empty staff stage. STAGE_NOT_EMPTY while it holds items; PROTECTED for a built-in. */
export async function deleteStage(
  input: DeleteStageInput,
): Promise<DraftResult> {
  return draft.deleteStage(input);
}

/** Puts a stage at `toIndex` in the list. CONSULTATION_FIRST for Consultation or index 0. */
export async function moveStage(input: MoveStageInput): Promise<DraftResult> {
  return draft.moveStage(input);
}

// ---- 39.1: guide sample images (private bucket). Any staff member. ----

/** FormData "file": JPEG, PNG or WebP up to 5 MB; returns the key for guide.samples[].image and a 300 s preview link. */
export async function uploadTemplateSample(
  formData: FormData,
): Promise<TemplateSampleUploadResult> {
  return samples.uploadTemplateSample(formData);
}

/** 300 s preview links for stored sample keys (template-samples/ keys only). */
export async function signTemplateSamples(
  input: SignTemplateSamplesInput,
): Promise<SignTemplateSamplesResult> {
  return samples.signTemplateSamples(input);
}
