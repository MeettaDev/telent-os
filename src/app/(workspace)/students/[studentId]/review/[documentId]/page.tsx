import { notFound } from "next/navigation";
import { DocumentReviewView } from "@/features/students/components/DocumentReviewView";
import { requireStaff } from "@/lib/server/staff";

// Passport is real (feature 07); the other documents stay 404 until 08-11 make them real.
export default async function ReviewPage({
  params,
}: {
  params: Promise<{ studentId: string; documentId: string }>;
}) {
  await requireStaff();
  const { studentId, documentId } = await params;
  if (documentId !== "passport") notFound();
  return <DocumentReviewView studentId={studentId} />;
}
