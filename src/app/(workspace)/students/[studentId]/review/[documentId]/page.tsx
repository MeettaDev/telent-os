import { notFound } from "next/navigation";
import type { AttemptDocumentId } from "@/features/students/queries";
import { DocumentReviewView } from "@/features/students/components/DocumentReviewView";
import {
  isReviewDocument,
  type ReviewDocumentId,
  reviewDocuments,
  staffItemDocumentId,
  staffItemStepKey,
} from "@/features/students/review-documents";
import { LegalizedReviewView } from "@/features/students/components/legalized/LegalizedReviewView";
import { requireStaff } from "@/lib/server/staff";

const isAttemptDocument = (id: ReviewDocumentId): id is AttemptDocumentId =>
  reviewDocuments[id].scope === "attempt";

// Attempt-scope documents (Passport, Photo, Application form, TOPIK, introduction, study plan, TB, embassy
// receipt) open DocumentReviewView; paper-scope ones (Legalized, Bank, Visa papers) LegalizedReviewView.
export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ studentId: string; documentId: string }>;
  searchParams: Promise<{ stage?: string | string[] }>;
}) {
  await requireStaff();
  const { studentId, documentId } = await params;
  // 35.4: a staff-added upload opens the attempt view at "item-<stepKey>"; the read checks the step.
  const itemKey = staffItemStepKey(documentId);
  if (itemKey) return <DocumentReviewView studentId={studentId} page={staffItemDocumentId(itemKey)} />;
  if (!isReviewDocument(documentId)) notFound();
  if (!isAttemptDocument(documentId)) {
    const { stage } = await searchParams;
    const pinned = typeof stage === "string" && stage ? stage : null;
    return (
      <LegalizedReviewView
        key={pinned ?? ""}
        studentId={studentId}
        stage={pinned}
        page={documentId}
      />
    );
  }
  return <DocumentReviewView studentId={studentId} page={documentId} />;
}
