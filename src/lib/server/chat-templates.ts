import "server-only";
import { templateFieldsSchema, type TemplateItem } from "@/features/chat-content/lib/contract";
import { createContentService, itemMeta, storedText, type ContentDeps, type ContentKind } from "./chat-content";
import { runDb } from "./sql";

// Reply templates (13.5): staff-only text that fills the Inbox composer. Engine and rules: chat-content.ts.

const templateKind: ContentKind<TemplateItem> = {
  table: "chat_reply_templates",
  columns: ["label", "body"],
  fields: templateFieldsSchema,
  row: itemMeta.extend({ label: storedText, body: storedText }),
};

export const templateService = (deps: ContentDeps) => createContentService(templateKind, deps);
export const appTemplateService = (getStaff: ContentDeps["getStaff"]) => templateService({ getStaff, run: runDb });
