"use server";

import type {
  ChatContentResult,
  GuideFields,
  GuideItem,
  TemplateFields,
  TemplateItem,
  UpdateGuideInput,
  UpdateTemplateInput,
} from "./lib/contract";

// Guides and reply templates (13.5). Active staff only; input is validated on the server
// (chat-content.ts). On ok, invalidate chatContentKeys.guides() / .templates(). STALE: someone else
// saved first, reload. Server modules load on first call (queries.ts must stay importable in node tests).
const getStaff = async () => (await import("@/lib/server/staff")).getStaff();
const guides = async () => (await import("@/lib/server/chat-guides")).appGuideService(getStaff);
const templates = async () => (await import("@/lib/server/chat-templates")).appTemplateService(getStaff);

export async function createGuide(fields: GuideFields): Promise<ChatContentResult<GuideItem>> {
  return (await guides()).create(fields);
}
/** Only at `version`; otherwise STALE. */
export async function updateGuide(input: UpdateGuideInput): Promise<ChatContentResult<GuideItem>> {
  return (await guides()).update(input);
}
/** Already archived: ok with the item. */
export async function archiveGuide(input: { id: string }): Promise<ChatContentResult<GuideItem>> {
  return (await guides()).archive(input);
}
export async function restoreGuide(input: { id: string }): Promise<ChatContentResult<GuideItem>> {
  return (await guides()).restore(input);
}

export async function createTemplate(fields: TemplateFields): Promise<ChatContentResult<TemplateItem>> {
  return (await templates()).create(fields);
}
export async function updateTemplate(input: UpdateTemplateInput): Promise<ChatContentResult<TemplateItem>> {
  return (await templates()).update(input);
}
export async function archiveTemplate(input: { id: string }): Promise<ChatContentResult<TemplateItem>> {
  return (await templates()).archive(input);
}
export async function restoreTemplate(input: { id: string }): Promise<ChatContentResult<TemplateItem>> {
  return (await templates()).restore(input);
}
