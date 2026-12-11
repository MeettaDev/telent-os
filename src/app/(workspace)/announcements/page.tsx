import { AnnouncementsPage } from "@/features/announcements/components/AnnouncementsPage";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  // Guard only: the list loads in the client and stays cached across page switches.
  await requireStaff();
  return <AnnouncementsPage />;
}
