import { reviewDocuments, reviewPageOfStep, type ReviewDocumentId } from "@/features/students/review-documents";
import type { NotificationItem } from "../types";

const documentFor = (stepKey: string | undefined) => {
  if (!stepKey) return undefined;
  return (Object.keys(reviewDocuments) as ReviewDocumentId[]).find(
    (id) => (reviewDocuments[id].stepKeys as readonly string[]).includes(stepKey) || reviewDocuments[id].taskKey === stepKey,
  );
};

/** Where a row opens. A target this app can't resolve opens the student's page. */
export function notificationHref(item: Pick<NotificationItem, "eventCode" | "studentId" | "target">) {
  const student = `/students/${item.studentId}`;
  const { kind, stepKey } = item.target;
  if (kind === "review") {
    const key = typeof stepKey === "string" ? stepKey : undefined;
    // A staff-added upload has no registry page: its send event opens "item-<stepKey>"; any other unknown key opens the student.
    const document = documentFor(key) ?? (key && item.eventCode === "evidence_received" ? reviewPageOfStep(key) : null);
    return document ? `${student}/review/${document}` : student;
  }
  if (kind === "plan") return `${student}/plan`;
  return student;
}

export const inboxHref = (studentId: number) => `/inbox?student=${studentId}`;
