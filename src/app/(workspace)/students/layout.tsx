import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { requireStaff } from "@/lib/server/staff";
export default async function StudentsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireStaff();
  return <StudentWorkspace>{children}</StudentWorkspace>;
}
