import { notFound } from "next/navigation";
import type { AttemptDocumentId } from "@/features/students/queries";
import { DocumentReviewView } from "@/features/students/components/DocumentReviewView";
import {
  isReviewDocument,
  type ReviewDocumentId,
  reviewDocuments,
} from "@/features/students/review-documents";
import { LegalizedReviewView } from "@/features/students/components/legalized/LegalizedReviewView";
import { requireStaff } from "@/lib/server/staff";

const isAttemptDocument = (id: ReviewDocumentId): id is AttemptDocumentId =>
  reviewDocuments[id].scope === "attempt";

// Passport, Photo, Application form (attempt scope) and Legalized papers (paper scope) are real;
// the other documents stay 404 until 09-11 make them real.
export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ studentId: string; documentId: string }>;
  searchParams: Promise<{ stage?: string | string[] }>;
}) {
  await requireStaff();
  const { studentId, documentId } = await params;
  if (!isReviewDocument(documentId)) notFound();
  if (!isAttemptDocument(documentId)) {
    const { stage } = await searchParams;
    const pinned = typeof stage === "string" && stage ? stage : null;
    return (
      <LegalizedReviewView key={pinned ?? ""} studentId={studentId} stage={pinned} />
    );
  }
  return <DocumentReviewView studentId={studentId} page={documentId} />;
}
