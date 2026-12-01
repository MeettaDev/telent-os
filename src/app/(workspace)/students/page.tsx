import { StudentJourneys } from "@/features/students/components/StudentJourneys";
import { requireStaff } from "@/lib/server/staff";

export default async function StudentsPage() {
  await requireStaff();
  return <StudentJourneys />;
}
