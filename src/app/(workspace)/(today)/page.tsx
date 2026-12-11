import { Suspense } from "react";
import { MyWorkDashboard } from "@/features/dashboard/components/MyWorkDashboard";
import { requireStaff } from "@/lib/server/staff";

export default async function DashboardPage() {
  await requireStaff();
  // The queue's All/Mine pills read the URL.
  return (
    <Suspense>
      <MyWorkDashboard />
    </Suspense>
  );
}
