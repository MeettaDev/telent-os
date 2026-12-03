import { Suspense } from "react";
import { InboxView } from "@/features/inbox/components/InboxView";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { requireStaff } from "@/lib/server/staff";

export default async function Page() {
  await requireStaff();
  return (
    <StudentWorkspace>
      <Suspense>
        <InboxView />
      </Suspense>
    </StudentWorkspace>
  );
}
