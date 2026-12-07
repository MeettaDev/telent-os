import { z } from "zod";
import { CHAT_CONTENT_PAGE_SIZE, type ChatContentPage, type ChatContentResult, type GuideItem, type TemplateItem } from "./lib/contract";

export { CHAT_CONTENT_PAGE_SIZE };
export type { GuideItem, TemplateItem, ChatContentResult };
export type ChatContentPageOf<T> = ChatContentPage<T>;

const text = z.object({ en: z.string(), mm: z.string() });
const meta = {
  id: z.string(),
  version: z.number().int(),
  archived: z.boolean(),
  editedBy: z.string(),
  editedAt: z.string(),
};
export const guideItemSchema = z.object({ ...meta, title: text, summary: text, body: text });
export const templateItemSchema = z.object({ ...meta, label: text, body: text });

export const contentPageSchema = <T extends z.ZodType>(row: T) =>
  z.object({ rows: z.array(row), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() });

export type ContentFilter = "active" | "archived";
export type ContentTab = "guides" | "templates";
export type ContentListParams = { page: number; q: string; filter: ContentFilter };
