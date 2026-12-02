# 07 — Passport review

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/07-passport.md)

## Goal
Staff review a student's real Passport submission attempt: open the uploaded file, run the checks, then approve or request a correction with reasons. This is the first evidence review; 08–11 reuse the review action and rules defined here.

## Current state (from code)
- Route `src/app/(workspace)/students/[studentId]/review/[documentId]/page.tsx` renders `DocumentReviewView` (`src/features/students/components/DocumentReviewView.tsx`). `documentId` is one of `documentIds` in `src/features/students/types/student.ts`: `legalized`, `passport`, `photo`, `application`, `topik`, `bank`.
- 100% mock. Data lives in the zustand store `src/features/students/stores/students-store.ts` (localStorage key `meetta-student-workspace-v1`), seeded by `createWorkspace()` / `createPapers()` in `src/features/students/mocks/students-data.ts`.
- Review state per `studentId:documentId` is a `PaperReview[]` (`paperSchema`): `status` (`checking|approved|fix`), `version`, `checks` (exactly 3 × `ok|fix`), `reasons`, `note`, `fixMessage`. Passport is a single "paper" with id `passport`.
- Document status per row (`documentStatusSchema`): `checking|toSend|approved|longTerm|fix`. `toSend`/`longTerm` show "awaiting upload" and disable decisions.
- `updatePaper` saves checks/reasons/note while staff type. `decidePaper` enforces: document not `toSend`/`longTerm`; approve only when all 3 checks are `ok` (`reviewCanDecide` in `src/features/students/lib/student-workflow.ts`); fix needs a reason from `reviewReasons` (`missingBack`, `blurry`, `nameMismatch`, `wrongPaper`, `cutOff`) or `other`, a non-empty message, matching `version` (stale guard), and paper not already `fix`. A fix posts a chat message with a `file` action and sets the student's `now` to `fixRequested`, `turn` to `student`, `nextCheck` +2 days.
- `ReviewFixDialog.tsx` builds an editable message from the reason template, in en or my, and lists effects (app status, chat card, other papers keep approval, review clock pauses until v+1, next check). Copy promises "Recorded with your name, time, and file v{version}" but history only stores `detail` text with the author name joined in.
- The preview is a grey placeholder (no file). The 3 check labels in `en.json` (`studentWorkspace.review.checks`: names match NRC, clear photo, both sides) are legalized-paper checks shown for every document, including Passport.
- **Staff note leaks to the student today.** The "note" field is labelled "Add a note for the student" and is merged into the fix message preview and the dialog's default message. There is no staff-only note.
- Store tests: `src/features/students/stores/students-store.test.mjs`.
- DB: `tasks`, `task_steps` exist (`meetta-v3/prisma/consultation/checklist.prisma`). The template step `passport-copy:upload` is `kind=upload`, `completion=review`, `reviewScope=attempt` (revision 1, `meetta-v3/prisma/task-templates/revision-1.json`). Submission, evidence file and review tables are only planned in `meetta-v3/docs/reference/meetta.dbml` (`submission`, `evidence_files`, `submission_file`, `submission_reviews`); the mobile 07 doc owns adding them.

## Steps

The ordered step list lives in [07-passport.md](../../../meetta-v3/docs/features/07-passport.md#steps). This doc details steps 07.2.

### 07.2 Passport review

_Details at this step's grill._

**Added scope (user request, 2026-12-02, from 02.5):** the student page's shared stage card (`src/features/students/components/detail/StageTasksCard.tsx`: Document · App shows · Whose turn · Due, grouped by status) shows each task's uploaded files under its row, grouped or labelled by paper type (passport, photo, NRC, …): images as small thumbnails, PDFs and other files as file chips. Clicking a file opens a preview through the same short-lived signed URLs as the review page; a task with no upload shows nothing extra. Built here because 07.1 adds the first file storage; 08–11 papers appear on the same card as their uploads go real.

## User flow
1. Staff opens a student (02) → Documents row "Passport" shows `Checking` when the latest attempt is `submitted`.
2. Staff opens `/students/[studentId]/review/passport`. Page loads the latest attempt, its files (short-lived signed preview URLs), the student's ticked checklist, and earlier attempts with their decisions.
3. Staff sets each check `ok`/`fix`, optionally writes a staff-only note.
4. Approve: all checks `ok` → step `completed`, document `Approved`, newly eligible tasks unlocked (06 rules).
5. Request correction: pick reason(s), edit the student message (en or my) → attempt `changes_requested`, step `changes_requested`, student sees the message and a re-upload action. A resend creates attempt N+1, which returns to the queue.
6. History panel shows every decision with reviewer name, time, attempt number.

## Data
- Read: `student_journeys`, `tasks`, `task_steps` (step `passport-copy:upload`), plus the mobile-owned `submission`, `submission_file`, `evidence_files`.
- Write: `submission_reviews` (append-only): `submission_id`, `paper_id` (null for Passport), `sequence`, `status` (`approved|changes_requested`), `checks` jsonb keyed by stable criterion IDs, `reasons` jsonb, `feedback` (student-visible text), `reviewer_id`, `reviewed_at`. Also `submission.status`, `task_steps.status`/`completed_at`, `activity`.
- **Proposed additive column:** `submission_reviews.staff_note text` (never selected by Expo student endpoints). The dbml has only `feedback`.
- Criterion IDs come from the step `config`/`content` checks, not from the admin dictionary.

## API contract
Server Actions in `telent-os` (staff session from 01; roles admin/counselor):

| Action | Input | Result |
| --- | --- | --- |
| `getReview(journeyId, stepId)` | — | latest + earlier attempts, files (signed URLs), student acknowledgments, decisions |
| `decideSubmission` | `{ submissionId, paperId?: null \| uuid, expectedAttempt, decision: 'approved' \| 'changes_requested', checks: Record<criterionId,'ok'\|'fix'>, reasons: string[], feedback?: string, staffNote?: string, nextCheck?: date }` | `{ ok: true, reviewId }` |

Errors: `UNAUTHORIZED`, `NOT_FOUND`, `STALE_ATTEMPT` (a newer attempt exists or `expectedAttempt` mismatch), `ALREADY_DECIDED`, `CHECKS_INCOMPLETE` (approve with a `fix` check), `REASON_REQUIRED`, `FEEDBACK_REQUIRED`.

Upload and student-read endpoints are owned by the [mobile doc](../../../meetta-v3/docs/features/07-passport.md).

## Rules and edge cases
- Any staff user may review any student (dbml note). Reviewer is the session user, never a client field.
- Queue, `getReview` and `decideSubmission` see only steps of the journey's active checklist, re-checked under the journey lock; an attempt on an inactive checklist (left behind by carry-over) returns `STALE_ATTEMPT` (mobile 07.1).
- Request a new copy on an approved attempt is the one exception to the single decision; its end state is defined in mobile 07.1.
- Decide only the latest `submitted` attempt; one terminal decision per attempt. Retry with the same input returns the same review (idempotent on `submissionId` + decision).
- Save decision, `submission.status`, step status, unlocked tasks and `activity` in one transaction under the journey lock.
- `staffNote` is staff-only: never copied into `feedback`, chat, notifications or any Expo response. Replace today's "note for the student" field with a separate student message and staff note.
- Correction keeps all earlier files and decisions; nothing is overwritten.
- `feedback` stored as typed (en or my); reason codes are stable IDs translated in each UI.
- **Open:** single reason (today's UI) or multiple reasons per correction?
- **Open:** does a correction also post a chat message (today's mock does) before 13 builds real chat?
- **Open:** keep the 2-day review promise / `nextCheck` auto-set, and where it is stored (`student_journeys.next_check`?).

## Mocks to delete
- Passport entries in `createPapers`/`initialDocumentStatuses` (`src/features/students/mocks/students-data.ts`) and the placeholder preview in `DocumentReviewView.tsx`.
- `updatePaper`/`decidePaper` in `students-store.ts` once all reviewed documents are real (07–11); delete Passport paths now. Update `students-store.test.mjs` accordingly.

## Acceptance checks
- [ ] Passport review page shows the real file of the latest attempt for a real student.
- [ ] Approve with all checks `ok` completes the step; mobile shows Approved after refresh.
- [ ] Correction with reason + message: mobile shows the message; resend creates attempt 2; attempt 1 and its decision stay visible to staff.
- [ ] Staff note never appears in any Expo API response (test on the server read model).
- [ ] Deciding a stale attempt returns `STALE_ATTEMPT`; double submit creates one review row.
- [ ] Decision history shows reviewer name and time.
- [ ] `decideSubmission` logic has `node --test` tests; UI checked in en and my.
- [ ] The student page stage card shows a real student's Passport upload under its task row (image thumbnail or file chip, labelled by paper type) and opens it through a short-lived signed URL; staff only, never in an Expo response.

## Decisions from grilling

Area grill, 2026-12-02; full list in the [mobile doc](../../../meetta-v3/docs/features/07-passport.md#decisions-from-grilling). Admin-side summary: the 4 Passport guidance lines are the review checks (replacing the 3 Legalized checks); Fix checks become reasons (many) plus Other, with an editable prefilled message; a separate staff-only note (`submission_reviews.staff_note`); no chat card or next-check date; a "Documents to review" My Work tile opening `/students?review=waiting`; approved Passports can be reopened with "Request a new copy"; existing review page design kept.

## Links
- [Mobile 07 Passport](../../../meetta-v3/docs/features/07-passport.md) — attempt/evidence model, storage, upload API
- [06 Checklist process view](06-checklist-process-view.md) · [01 Admin foundation](01-admin-foundation.md)
- `meetta-v3/docs/reference/meetta.dbml` (submission tables) · `meetta-v3/docs/reference/task-mock-alignment-plan.md` §4
