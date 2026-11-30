import { UniversityDetail } from "@/features/universities/components/UniversityDetail";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ universityId: string }>;
}) {
  await requireStaff();
  const { universityId } = await params;
  // An unknown id is a 404 from the API; the view turns that into not-found.
  return <UniversityDetail key={universityId} id={universityId} />;
}
