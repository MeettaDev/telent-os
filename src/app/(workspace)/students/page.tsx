import { StudentJourneys } from "@/features/students/components/StudentJourneys";
import { requireStaff } from "@/lib/server/staff";

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();
  const params = await searchParams;
  const initialQuery = typeof params.search === "string" ? params.search : "";

  return <StudentJourneys initialQuery={initialQuery} />;
}
