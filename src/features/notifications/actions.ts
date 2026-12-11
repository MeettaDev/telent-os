"use server";

import type { MarkAllReadInput, MarkReadInput, MarkReadResult } from "@/lib/server/notifications";

export type { MarkAllReadInput, MarkReadInput, MarkReadResult };

// Server modules load on first call, so client code (queries.ts) can import these actions without
// loading the auth and database clients (same pattern as features/inbox/actions.ts).
const actions = async () => {
  const [{ createNotificationActions }, { getStaff }] = await Promise.all([
    import("@/lib/server/notifications"),
    import("@/lib/server/staff"),
  ]);
  return createNotificationActions({ getStaff });
};

/** 19.1 bell: marks these stored rows read for the session staff (only rows in their recipient set). Invalidate the notifications key on ok. */
export async function markNotificationsRead(input: MarkReadInput): Promise<MarkReadResult> {
  return (await actions()).markNotificationsRead(input);
}

/** Every visible stored row with id <= upToId (the newest shown); a newer row stays unread. */
export async function markAllNotificationsRead(input: MarkAllReadInput): Promise<MarkReadResult> {
  return (await actions()).markAllNotificationsRead(input);
}
