import { StaffView } from "@/features/staff/components/StaffView";
import { listStaff } from "@/lib/server/staff-directory";
import { requireSuperAdmin } from "@/lib/server/staff";

export default async function StaffPage() {
  const me = await requireSuperAdmin();
  return <StaffView staff={await listStaff()} currentUserId={me.userId} />;
}
