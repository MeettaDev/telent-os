import { z } from "zod";

export const notificationItemSchema = z.object({
  id: z.string(),
  eventCode: z.string(),
  studentId: z.number().int(),
  studentName: z.string(),
  params: z.record(z.string(), z.unknown()),
  target: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  read: z.boolean(),
});
export type NotificationItem = z.infer<typeof notificationItemSchema>;

/** `unreadCount` and `messages` are filled on the first page only (later pages send null) and are also null when Stream failed: the bell shows "–", stored rows still load. */
export const notificationsPageSchema = z.object({
  unreadCount: z.number().int().nonnegative().nullable(),
  messages: z
    .array(z.object({ studentId: z.number().int(), studentName: z.string(), lastAt: z.string() }))
    .nullable(),
  items: z.array(notificationItemSchema),
  nextBefore: z.string().nullable(),
});
export type NotificationsPage = z.infer<typeof notificationsPageSchema>;
