"use server";

import type { SendAnnouncementInput, SendAnnouncementResult } from "./schemas";

// Server modules load on first call, so client code can import this action without loading the
// auth, database and Firebase clients (same pattern as features/notifications/actions.ts).
const actions = async () => {
  const [{ createAnnouncementActions, dbAnnouncementStore }, { getStaff }, { fcmSender }] = await Promise.all([
    import("@/lib/server/announcements"),
    import("@/lib/server/staff"),
    import("@/lib/server/firebase-admin"),
  ]);
  return createAnnouncementActions({
    getStaff,
    store: dbAnnouncementStore,
    sender: fcmSender,
    log: (line) => console.info(line),
  });
};

/**
 * 22.1: any active staff member sends to every active student. Same requestKey and text: the stored
 * result, no second send. Counts are null while the alerts are still going out. Invalidate the
 * announcements list after any answer.
 */
export async function sendAnnouncement(input: SendAnnouncementInput): Promise<SendAnnouncementResult> {
  return (await actions()).sendAnnouncement(input);
}
