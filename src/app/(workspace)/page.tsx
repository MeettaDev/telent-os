import { MyWorkDashboard } from "@/features/dashboard/components/MyWorkDashboard";
import { requireStaff } from "@/lib/server/staff";

export default async function DashboardPage() {
  await requireStaff();
  return <MyWorkDashboard />;
}
