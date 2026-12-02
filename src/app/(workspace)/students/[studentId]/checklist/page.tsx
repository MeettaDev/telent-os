import { StudentChecklistView } from "@/features/students/components/StudentChecklistView";
import { requireStaff } from "@/lib/server/staff";

export default async function ChecklistPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  await requireStaff();
  const { studentId } = await params;
  return <StudentChecklistView studentId={studentId} />;
}
