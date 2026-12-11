import type { ReactNode } from "react";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { requireStaff } from "@/lib/server/staff";

export default async function AnnouncementsLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireStaff();
  return <StudentWorkspace>{children}</StudentWorkspace>;
}
