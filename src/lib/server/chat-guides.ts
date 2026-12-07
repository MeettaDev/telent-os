import "server-only";
import { guideFieldsSchema, type GuideItem } from "@/features/chat-content/lib/contract";
import { createContentService, itemMeta, storedText, type ContentDeps, type ContentKind } from "./chat-content";
import { runDb } from "./sql";

// Guides (13.5): staff-written text pages shared in chat as a card. Engine and rules: chat-content.ts.

const guideKind: ContentKind<GuideItem> = {
  table: "chat_guides",
  columns: ["title", "summary", "body"],
  fields: guideFieldsSchema,
  row: itemMeta.extend({ title: storedText, summary: storedText, body: storedText }),
};

export const guideService = (deps: ContentDeps) => createContentService(guideKind, deps);
export const appGuideService = (getStaff: ContentDeps["getStaff"]) => guideService({ getStaff, run: runDb });
