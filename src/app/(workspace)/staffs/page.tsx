import { StaffView } from "@/features/staff/components/StaffView";
import { listStaff } from "@/lib/server/staff-directory";
import { requireStaff } from "@/lib/server/staff";

export default async function StaffPage() {
  // Every staff member sees the list; adding and resetting stay super-admin only (in the actions).
  const me = await requireStaff();
  return <StaffView staff={await listStaff()} currentUserId={me.userId} canManage={me.role === "super_admin"} />;
}
