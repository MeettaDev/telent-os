import { StudentPlanView } from "@/features/students/components/StudentPlanView";
import { requireStaff } from "@/lib/server/staff";

export default async function PlanPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  await requireStaff();
  const { studentId } = await params;
  return <StudentPlanView studentId={studentId} />;
}
