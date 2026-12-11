import { formatTimestamp } from "@/features/universities/format";
import type { AnnouncementListItem } from "./schemas";

type PhonesCopy = { phones: string; sending: string; unfinished: string };

const yangonTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yangon",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "12 Dec 2026, 09:30" in Myanmar time, as the Consultations list prints dates. */
export function formatSent(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${formatTimestamp(iso)}, ${yangonTime.format(date)}`;
}

/** The Phones cell: counts when done, "Sending…" under two minutes, a warning when the alerts never finished. */
export function phonesText(item: AnnouncementListItem, copy: PhonesCopy) {
  if (item.status === "sending") return { text: copy.sending, warn: false };
  if (item.status === "unfinished") return { text: copy.unfinished, warn: true };
  return {
    text: copy.phones
      .replace("{reached}", String(item.phonesReached ?? 0))
      .replace("{targeted}", String(item.phonesTargeted ?? 0)),
    warn: false,
  };
}
