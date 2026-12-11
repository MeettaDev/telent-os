import { z } from "zod";
import type { Dictionary, Locale } from "@/common/i18n/dictionaries";
import type { NotificationItem } from "../types";

type Copy = Dictionary["notifications"];

export const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((out, [key, value]) => out.replaceAll(`{${key}}`, String(value)), text);

export function timeAgo(iso: string | null | undefined, copy: Copy["time"], now = Date.now()) {
  const time = iso ? new Date(iso).getTime() : Number.NaN;
  if (Number.isNaN(time)) return "";
  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  if (minutes < 1) return copy.now;
  if (minutes < 60) return fill(copy.minutes, { count: minutes });
  if (minutes < 1440) return fill(copy.hours, { count: Math.floor(minutes / 60) });
  return fill(copy.days, { count: Math.floor(minutes / 1440) });
}

/** "Mon, Dec 14, 3:30 PM" on the Asia/Yangon clock. */
export function yangonStartsAt(iso: string | undefined, locale: Locale) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "my" ? "my" : "en", {
    timeZone: "Asia/Yangon",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

const localizedTitle = z.object({ en: z.string(), mm: z.string().optional() });

export function notificationText(item: NotificationItem, copy: Copy, locale: Locale) {
  const events: Record<string, string | undefined> = copy.events;
  const parsed = localizedTitle.safeParse(item.params.title);
  const title = parsed.success ? (locale === "my" && parsed.data.mm ? parsed.data.mm : parsed.data.en) : copy.titleFallback;
  const startsAt = typeof item.params.startsAt === "string" ? item.params.startsAt : undefined;
  return fill(events[item.eventCode] ?? copy.events.unknown, {
    student: item.studentName || copy.studentFallback,
    title,
    startsAt: yangonStartsAt(startsAt, locale),
  });
}

export function messageText(studentName: string | null | undefined, copy: Copy) {
  return fill(copy.message, { student: studentName || copy.studentFallback });
}

