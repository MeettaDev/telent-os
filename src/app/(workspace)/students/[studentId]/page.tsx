import { StudentDetailView } from "@/features/students/components/StudentDetailView";
import { requireStaff } from "@/lib/server/staff";
export default async function StudentDetailPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  await requireStaff();
  const { studentId } = await params;
  return <StudentDetailView studentId={studentId} />;
}
