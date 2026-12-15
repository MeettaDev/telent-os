import { notFound } from "next/navigation";
import { LongTermTaskView } from "@/features/students/components/long-term/LongTermTaskView";
import { requireStaff } from "@/lib/server/staff";

export default async function LongTermTaskPage({
  params,
}: {
  params: Promise<{ studentId: string; taskKey: string }>;
}) {
  await requireStaff();
  const { studentId, taskKey } = await params;
  if (taskKey !== "topik" && taskKey !== "bank-balance") notFound();
  return <LongTermTaskView studentId={studentId} taskKey={taskKey} />;
}
