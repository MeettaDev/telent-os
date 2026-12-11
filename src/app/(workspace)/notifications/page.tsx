import { NotificationsView } from "@/features/notifications/components/NotificationsView";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return <NotificationsView />;
}
