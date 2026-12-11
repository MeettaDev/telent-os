import { reviewDocuments, type ReviewDocumentId } from "@/features/students/review-documents";
import type { NotificationItem } from "../types";

const documentFor = (stepKey: string | undefined) => {
  if (!stepKey) return undefined;
  return (Object.keys(reviewDocuments) as ReviewDocumentId[]).find(
    (id) => (reviewDocuments[id].stepKeys as readonly string[]).includes(stepKey) || reviewDocuments[id].taskKey === stepKey,
  );
};

/** Where a row opens. A target this app can't resolve opens the student's page. */
export function notificationHref(item: Pick<NotificationItem, "studentId" | "target">) {
  const student = `/students/${item.studentId}`;
  const { kind, stepKey } = item.target;
  if (kind === "review") {
    const document = documentFor(typeof stepKey === "string" ? stepKey : undefined);
    return document ? `${student}/review/${document}` : student;
  }
  if (kind === "plan") return `${student}/plan`;
  return student;
}

export const inboxHref = (studentId: number) => `/inbox?student=${studentId}`;
