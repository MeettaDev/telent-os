import { EmployerDetail } from "@/features/employers/components/EmployerDetail";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ employerId: string }>;
}) {
  await requireStaff();
  const { employerId } = await params;
  // An unknown id is a 404 from the API; the view turns that into not-found.
  return <EmployerDetail key={employerId} id={employerId} />;
}
