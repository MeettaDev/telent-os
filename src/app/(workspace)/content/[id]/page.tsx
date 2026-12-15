import { ContentEditor } from "@/features/content/components/ContentEditor";
import { requireStaff } from "@/lib/server/staff";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireStaff();
  const { id } = await params;
  // An unknown id is a 404 from the API; the editor shows "This item was deleted."
  return <ContentEditor key={id} id={id} />;
}
