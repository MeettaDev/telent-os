import { z } from "zod";

// 22.1 announcements: the one rule source for the form and the server (docs/features/22-announcements.md).
// Mirrors the SQL CHECKs on announcements; every message is a key under announcements.errors.

export const TITLE_MAX = 80;
export const BODY_MAX = 1000;
export const ANNOUNCEMENTS_PAGE_SIZE = 20;

/** Characters as Postgres char_length counts them (code points), for the limits and the form counters. */
export const charCount = (value: string) => Array.from(value).length;

const text = (max: number) =>
  z
    .string({ error: "required" })
    .trim()
    .refine((value) => value.length > 0, "required")
    .refine((value) => charCount(value) <= max, "tooLong");

/** The dialog's Write view. */
export const announcementFormSchema = z.object({
  title: text(TITLE_MAX).refine((value) => !/[\r\n]/.test(value), "lineBreak"),
  body: text(BODY_MAX),
});
export type AnnouncementFormInput = z.input<typeof announcementFormSchema>;
export type AnnouncementFormValues = z.output<typeof announcementFormSchema>;

/** sendAnnouncement's input: the form plus the dialog's request key. */
export const sendAnnouncementInputSchema = announcementFormSchema
  .extend({ requestKey: z.uuid() })
  .strict();
export type SendAnnouncementInput = z.input<typeof sendAnnouncementInputSchema>;
export type SendAnnouncementValues = z.output<typeof sendAnnouncementInputSchema>;

/** sendAnnouncement's answer. Counts are null while the alerts are still going out (or were cut off). */
export type SendAnnouncementResult =
  | { id: string; recipients: number; phonesTargeted: number | null; phonesReached: number | null }
  | { error: "UNAUTHORIZED" | "INVALID" | "FAILED" | "ALREADY_SENT"; id?: string };

export const ANNOUNCEMENT_STATUSES = ["sending", "unfinished", "done"] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

/** One row of GET /api/announcements. */
export const announcementListItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  sentByName: z.string(),
  sentAt: z.string(),
  recipients: z.number().int(),
  phonesTargeted: z.number().int().nullable(),
  phonesReached: z.number().int().nullable(),
  finishedAt: z.string().nullable(),
  status: z.enum(ANNOUNCEMENT_STATUSES),
});
export type AnnouncementListItem = z.infer<typeof announcementListItemSchema>;

/** GET /api/announcements?page=: newest first, ANNOUNCEMENTS_PAGE_SIZE per page. */
export const announcementsListSchema = z.object({
  total: z.number().int(),
  items: z.array(announcementListItemSchema),
});
export type AnnouncementsList = z.infer<typeof announcementsListSchema>;

/** GET /api/announcements/recipients: active students now. */
export const recipientsSchema = z.object({ count: z.number().int() });
export type RecipientsCount = z.infer<typeof recipientsSchema>;

/** GET /api/announcements?page=: a bad page falls back to 1. */
export const announcementListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
});

export type AnnouncementListQuery = z.infer<typeof announcementListQuerySchema>;
