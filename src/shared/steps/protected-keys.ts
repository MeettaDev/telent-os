// 35.4: keys that app code or later areas rely on (moved from telent-os src/features/task-templates/tree-schema.ts).
// These nodes can't be deleted, and their key, kind and completion never change. Papers are `<stepKey>/<code>`.
// A step key outside this list is staff-added. The SQL step_records_writer trigger holds a copy of the task and
// step keys (meetta-v3 docs/sql/35.4-staff-added-item-records.sql); server/steps/items.db.test.ts compares them.
// Byte-identical in meetta-v3/shared/steps and telent-os/src/shared/steps.

export const PROTECTED_KEYS: Readonly<Record<string, string>> = {
  // Consultation (03/04/05)
  consultation:
    "05 marks it complete at checklist copy; runsBeforeChecklistAssignment",
  "consultation-call": "03 call screen; 05 marks it completed at copy",
  "plan-sent": "04 plan screen; 05 marks it completed at copy",
  "plan-confirmed":
    "04 plan screen; prerequisite of every Documents task and of university-application",
  // Documents (07/08/09)
  "passport-copy":
    "07 passport review; mobile document routes; visa `passport` paper reuses it",
  "passport-copy:upload":
    "07 passport review attempt model (upload/review/attempt)",
  "photo-x2": "08 photo review; mobile document routes",
  "photo-x2:upload": "08 photo review",
  "application-form": "08 application form upload; mobile document routes",
  "application-form:upload": "08 application form upload",
  "legalized-papers":
    "08 multi-stage screen; visa `school`/`identity` papers reuse it",
  "legalized-papers:stage-originals":
    "08 paper-scope review stage; sequential chain",
  "legalized-papers:stage-notary":
    "08 paper-scope review stage; sequential chain",
  "legalized-papers:stage-mofa":
    "08 paper-scope review stage; sequential chain",
  "legalized-papers:stage-embassy":
    "08 paper-scope review stage; sequential chain",
  topik:
    "09 long-term screens; university-application prerequisite; visa `topik` reuse",
  "topik:study": "09 TOPIK step UI (suffix `study`)",
  "topik:register": "09 registration slip auto-complete",
  "topik:test": "09 test date (opensAt testDate)",
  "topik:score": "09 outcome target-level-reached; topik:upload depends on it",
  "topik:upload": "09 certificate review",
  "bank-balance": "09 long-term screens and bank amount screen",
  "bank-balance:plan": "09 bank step UI (suffix `plan`)",
  "bank-balance:save": "09 goal check-in",
  "bank-balance:hold": "09; prerequisite of bank-balance:upload",
  "bank-balance:certificate":
    "09; target of opensAtStep and approvalCompletesStep",
  "bank-balance:upload": "09 expectedPapers review",
  // Application (10)
  "university-application": "10 application review; prerequisite chain to visa",
  "application-introduction": "10 per-step UI",
  "self-introduction": "10 evidence row",
  "study-plan": "10 evidence row",
  "application-submit": "10 per-step UI",
  "application-form-preview": "10 evidence row",
  "application-documents": "10 evidence row",
  "school-interview": "10 interview flow and its action slugs",
  "application-result": "10 outcome accepted; acceptance-tuition depends on it",
  "acceptance-tuition":
    "10 outcome admission-certificate-received; visa-application depends on it",
  "tuition-receipt": "10 receipt screen",
  "tuition-invoice": "10 evidence row",
  // Visa (11)
  "visa-application": "11 visa review",
  "visa-number": "11 visa phase mapping and progress payload",
  "tb-test": "11 TB certificate and accepted hospitals",
  "visa-papers": "11 paper-scope review",
  "embassy-submit": "11 embassy receipt",
  "visa-result": "11 outcome issued; arrival depends on it",
  "visa-papers/tb": "11 TB certificate detail screen and reuse",
  "visa-papers/bank-statement": "11 visa papers reuse logic",
  "visa-papers/identity": "11 reuses legalized papers",
  "visa-papers/school": "11 reuses the school paper",
  "visa-papers/passport": "11 reuses passport-copy",
  // Arrival and study (12)
  arrival: "12 arrival screens",
  "book-flight": "12 arrival UI",
  "before-flight": "12 arrival UI",
  "confirm-arrival":
    "12 arrival time is its completed_at; study-career depends on it",
  "school-check-in": "12 arrival UI",
  "alien-registration": "12 arrival UI",
  "study-career": "12 study screens",
  "semester-check-in": "12 typed study step id",
  "topik-goal": "12 typed study step id",
  "part-time-permit": "12 typed study step id (optional by id)",
  "stay-reminder": "12 typed study step id",
  "graduation-career": "12 typed study step id",
};

/** Whether a task, step or (with `code`) paper is protected. */
export const isProtectedKey = (key: string, code?: string) =>
  Object.hasOwn(PROTECTED_KEYS, code === undefined ? key : `${key}/${code}`);
