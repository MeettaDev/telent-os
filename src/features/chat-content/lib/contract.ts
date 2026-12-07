// Guides and reply templates (13.5): the shapes the list routes and Server Actions return, and the
// input schemas (same limits as the chat_bilingual_ok CHECKs). Client-safe: no server imports.
import { z } from "zod";

export const CHAT_CONTENT_PAGE_SIZE = 30;
export const chatContentFilters = ["all", "active", "archived"] as const;
export type ChatContentFilter = (typeof chatContentFilters)[number];

/** False for text jsonb refuses: a NUL character or an unpaired UTF-16 surrogate. */
export const jsonSafe = (s: string) => !/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

/** English required (not blank), Myanmar optional; both up to `max` characters, stored as typed. */
const bilingual = (max: number) =>
  z.strictObject({
    en: z.string().max(max).refine((s) => s.trim().length > 0, "required").refine(jsonSafe, "invalid characters"),
    mm: z.string().max(max).refine(jsonSafe, "invalid characters").optional(),
  });

export const guideFieldsSchema = z.strictObject({ title: bilingual(120), summary: bilingual(240), body: bilingual(20000) });
export const templateFieldsSchema = z.strictObject({ label: bilingual(80), body: bilingual(1000) });
export type GuideFields = z.input<typeof guideFieldsSchema>;
export type TemplateFields = z.input<typeof templateFieldsSchema>;

/** Stored text as read back: `mm` is "" when staff left it empty (show `en` then). */
export type ChatText = { en: string; mm: string };

type ItemMeta = {
  id: string;
  /** Send it back with an update; a changed row answers STALE. */
  version: number;
  archived: boolean;
  /** Last editor's name (the creator until the first edit) and when, ISO. */
  editedBy: string;
  editedAt: string;
};
export type GuideItem = ItemMeta & { title: ChatText; summary: ChatText; body: ChatText };
export type TemplateItem = ItemMeta & { label: ChatText; body: ChatText };

/** GET /api/guides | /api/reply-templates `?page=&q=&filter=all|active|archived` (active first, newest first). */
export type ChatContentPage<T> = { rows: T[]; total: number; page: number; pageSize: number };

export type ChatContentResult<T> =
  | { ok: true; item: T }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "STALE" };

export type UpdateGuideInput = GuideFields & { id: string; version: number };
export type UpdateTemplateInput = TemplateFields & { id: string; version: number };
