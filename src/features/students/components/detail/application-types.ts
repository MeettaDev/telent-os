// GET /api/students/[id]/application (backend contract, 10.2).
export type Text = { en: string; mm: string };
export type StepStatus = "locked" | "current" | "submitted" | "changes_requested" | "completed";
export type RecordKind =
  | "application_sent"
  | "practice_done"
  | "school_interview"
  | "application_result"
  | "tuition_invoice"
  | "admission_certificate";
export type RecordFile = {
  id: string;
  name: string;
  mimeType: string;
  url: string | null;
  expiresAt: string | null;
};
export type ApplicationRecord = {
  id: string;
  stepId: string;
  stepKey: "application-submit" | "school-interview" | "application-result" | "acceptance-tuition";
  kind: RecordKind;
  outcome: string | null;
  details: Record<string, unknown>;
  staffNote: string | null;
  recordedBy: { id: number; name: string };
  recordedAt: string;
  files: RecordFile[];
};
export type ApplicationStepRead = {
  id: string;
  key: string;
  parentKey: string | null;
  status: StepStatus;
  title: Text;
};
export type Attempt = {
  id: string;
  attempt: number;
  status: "submitted" | "changes_requested" | "approved";
  submittedAt: string;
};
export type PracticeBooking = {
  id: string;
  mode: string;
  startsAt: string;
  timezone: string;
  status: "scheduled" | "delayed" | "completed" | "no_show" | "cancelled";
  meetingLink: string | null;
  completedAt: string | null;
};
export type EarlierApplication = {
  checklistId: string;
  school: string | null;
  program: string | null;
  result: { outcome: "accepted" | "rejected"; decidedOn: string } | null;
  reachedStepKey: string | null;
  date: string;
  records: ApplicationRecord[];
};
/** 36.2: a send row's pill facts (server staff-upload-steps.ts sendBlock). */
export type SendBlock = {
  stepId: string;
  formats: ("image" | "pdf")[];
  maxBytes: number;
  minFiles: number;
  maxFiles: number;
  guidance: { en: string; mm: string }[];
};
export type ApplicationCase = {
  task: { id: string; status: StepStatus };
  school: string | null;
  program: string | null;
  steps: ApplicationStepRead[];
  /** Current application, newest first: the first row of a kind is the latest. */
  records: ApplicationRecord[];
  attempts: {
    selfIntroduction: Attempt | null;
    studyPlan: Attempt | null;
    tuitionReceipt: (Attempt & { files: RecordFile[] }) | null;
  };
  /** 36.2: the tuition row's Send for student pill (null: hidden). */
  send: { tuitionReceipt: SendBlock | null };
  practice: { bookings: PracticeBooking[]; open: PracticeBooking | null };
  visaStarted: boolean;
  pendingReplacementPlan: { version: number } | null;
  earlierApplications: EarlierApplication[];
};
export type ApplicationRead = { task: null } | ApplicationCase;
