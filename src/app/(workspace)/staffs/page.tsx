import { StaffView } from "@/features/staff/components/StaffView";
import { requireStaff } from "@/lib/server/staff";

export default async function StaffPage() {
  // Guard only: the list loads in the client (useStaffList) and stays cached across page switches.
  // Every staff member sees it; adding and resetting stay super-admin only (in the actions).
  const me = await requireStaff();
  return <StaffView currentUserId={me.userId} canManage={me.role === "super_admin"} />;
}
