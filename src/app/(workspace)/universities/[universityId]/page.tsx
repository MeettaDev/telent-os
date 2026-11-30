import { UniversityDetail } from "@/features/universities/components/UniversityDetail";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ universityId: string }>;
}) {
  await requireStaff();
  const { universityId } = await params;
  return <UniversityDetail key={universityId} id={universityId} />;
}
