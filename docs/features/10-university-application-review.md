# 10 — University application review

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/10-university-application.md)

## Goal
Staff review the student's application uploads (self-introduction, study plan), record the steps Meetta and the university own (application submitted, interview, result, admission certificate), and see the tuition receipt, so the student's Application stage advances on real data.

## Current state (from code)
- No application-stage screen in the admin. What exists:
  - Documents row `application` ("Application form", Documents stage) reviewed through `DocumentReviewView` like Passport; fixture status `approved`, detail "v1 · approved by Hsu Wai" (`en.json`).
  - `JourneyProgress.tsx` shows stage 3 "University application" with a hardcoded note "by Jan 15" (`studentWorkspace.stageNotes`).
  - Dashboard `WaitingPanel` mock item "University result · Kunjang · Check Oct 20" (`src/features/dashboard/mocks/my-work-data.ts`).
  - Universities catalog (`src/features/universities/`) stores per-university milestones (`interview`, `result`, `tuition`, `certificate`, `orientation`), application window (`opensOn`/`closesOn`) and student `assignments` (primary/backup) — localStorage only, not linked to student records.
- DB template (`meetta-v3/server/task-templates/tasks.ts`), task `university-application`, prerequisites: plan confirmed + passport, photo, legalized papers, TOPIK complete. Sequential steps:

| Step | Kind / actor | Completion | Children |
|---|---|---|---|
| `application-introduction` | external_milestone / student | children | `self-introduction`, `study-plan` (upload, `review`, attempt) |
| `application-submit` | external_milestone / meetta | recorded_outcome | `application-form-preview`, `application-documents` (information) |
| `school-interview` | appointment / student | recorded_outcome | actions `book-practice`, `complete-practice`, `complete-school-interview` |
| `application-result` | external_milestone / university | recorded_outcome `accepted` | — |
| `acceptance-tuition` | external_milestone / student | recorded_outcome `admission-certificate-received` | `tuition-receipt` (upload, `submission`, no review), `tuition-invoice` (information) |

## Steps

The ordered step list lives in [10-university-application.md](../../../meetta-v3/docs/features/10-university-application.md#steps). This doc details steps 10.2.

### 10.2 Application review and outcomes

_Details at this step's grill._

## User flow
1. Process view (06) shows the Application task once prerequisites complete.
2. Self-introduction / study plan attempts appear as `Checking`; staff review each like Passport (07).
3. When both are approved, staff submit to the university outside the app, then record "Application submitted" (date, optional note).
4. Interview: staff book/record the practice session and record the school interview as done.
5. Staff record the university result (`accepted` or not) with date.
6. Student uploads the tuition receipt (no review, visible to staff); staff record "Admission certificate received", which unlocks Visa (11).

## Data
- `tasks` / `task_steps` (`status`, `progress`, `completed_at`, `recorded_by`) for the step keys above.
- Mobile-owned submission tables for uploads; admin writes `submission_reviews` (07).
- `student_plans.university_program_id` / `university_assignments` to show which school the application is for.
- **Open:** where outcome details live (result date, rejection reason, certificate file): `task_steps.progress` jsonb vs a new column.

## API contract
- Reviews: `getReview` / `decideSubmission` from [07](07-passport-review.md#api-contract).
- `recordStepOutcome` Server Action: `{ journeyId, stepId, expectedStatus, outcome: string, occurredOn: date, note?: string }` → `{ ok }`. Allowed only on `recorded_outcome` steps whose actor is `meetta` or `university` (and the interview step). Sets `recorded_by` = staff user, completes the step when `outcome` matches `config.completionOutcome`, unlocks next steps (06 rules), writes `activity`. Errors: `UNAUTHORIZED`, `NOT_FOUND`, `STEP_LOCKED`, `STALE_STATUS`, `OUTCOME_INVALID`.
- Student uploads and student actions: [mobile 10](../../../meetta-v3/docs/features/10-university-application.md).

## Rules and edge cases
- Record outcomes only on unlocked steps, in sequence; same input twice is a no-op.
- A non-`accepted` result does not complete the step. **Open:** what happens next — backup school (plan change, 04/05) or retry?
- Tuition receipt is `submission`: staff can view it but there is no approve action. **Open:** should staff be able to flag a wrong receipt?
- **Open:** does the student or staff mark the practice interview and school interview complete?
- **Open:** do admin university milestones (catalog dates) prefill `due_at` for these steps?

## Mocks to delete
- `waitingItems` "university" entry in `my-work-data.ts`.
- `stageNotes.application` hardcoded date and the `application` fixture status/detail in `students-data.ts` / dictionaries.
- `assignments` in `src/features/universities/mocks/university-data.ts` once assignments come from `university_assignments` (coordinate with 13).

## Acceptance checks
- [ ] Self-introduction and study plan review works per attempt with history.
- [ ] Staff records application submitted, interview done, result accepted, certificate received; mobile advances after each.
- [ ] Recording on a locked step returns `STEP_LOCKED`; a repeat returns the same state.
- [ ] Certificate received unlocks the Visa task on mobile.
- [ ] Every recorded outcome shows staff name and time in history.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile 10](../../../meetta-v3/docs/features/10-university-application.md) · [07 Passport review](07-passport-review.md) · [11 Visa review](11-visa-review.md) · [17 Catalog management](17-catalog-management.md)
