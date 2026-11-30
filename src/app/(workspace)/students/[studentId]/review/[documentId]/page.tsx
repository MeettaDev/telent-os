import { DocumentReviewView } from "@/features/students/components/DocumentReviewView";
import { requireStaff } from "@/lib/server/staff";
export default async function ReviewPage({
  params,
}: {
  params: Promise<{ studentId: string; documentId: string }>;
}) {
  await requireStaff();
  const { studentId, documentId } = await params;
  return <DocumentReviewView studentId={studentId} documentId={documentId} />;
}
