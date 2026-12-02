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

No new grill questions: the area grill settled checks, reasons, staff note, side effects, queue, design and reopen (Decisions below). Lead calls for this step are marked.

**Scope.** `/students/[studentId]/review/passport` becomes real for all staff (admin and super_admin): the latest attempt's files, the student's ticked lines, the 4 checks, Approve, Request fix, Request a new copy, and the history of every attempt and decision. Other document ids stay 404 until 08–11. My Work gets the **Documents to review** tile and `/students?review=waiting`. The student page's Checking Passport row links to the review page.

**Read (`src/lib/server/evidence-review.ts`, staff session).** By student id: active journey → active checklist → `passport-copy` task → `passport-copy:upload` step. Returns the step (status, guidance lines from the copied step content), attempts newest first (number, status, sent time, acknowledgments, files with a 5-minute signed view link, carried-from attempt number), and per attempt its reviews (status, checks, reasons, feedback, staff note, reviewer name, time). Carried attempts show the original's reviews through `carried_from_id`. No Passport step → the page says "No Passport step yet" (plan not confirmed); unknown or non-numeric student → 404.

**R2 in the admin.** The Object Read & Write token (`R2_*` in `.env.local`; write because staff will upload for students later, user's call 2026-12-02) signs view links with `aws4fetch` (same library as meetta-v3, lead call): GET, 5 minutes, `response-content-type` = stored type, inline, no file name. Images show in the page; a PDF opens in a new tab. A missing object shows "File unavailable".

**Decide (`decideSubmission` Server Action, one Pool transaction).** Input `{ studentId, submissionId, expectedSequence, decision: 'approved' | 'changes_requested', checks: Record<'guidance-n', 'ok' | 'fix'>, reasons: string[], feedback?, staffNote? }`, validated with zod in `src/features/students/types/review.ts` (one rule source for form and server).
1. Lock the journey row (`FOR UPDATE`); the attempt must be the latest on a step of the **active** checklist (else `STALE_ATTEMPT`) and its review count must equal `expectedSequence` (else `ALREADY_DECIDED`, the page refetches and shows who decided).
2. Approve: attempt `submitted`, every check `ok` (else `CHECKS_INCOMPLETE`). Request fix: attempt `submitted`, at least one `fix` check or the reason `other`, and feedback 1–2000 chars (else `REASON_REQUIRED` / `FEEDBACK_REQUIRED`). Request a new copy: attempt `approved` and step `completed`, same reason and feedback rules.
3. Insert `submission_reviews` (sequence = count + 1, reviewer = session user; reasons = the `fix` check ids plus `other` when chosen; `staff_note` trimmed, null when empty).
4. Approve: attempt `approved`, step `completed` + `completed_at`, then the task, unlocks and `current_stage` by the same functions as the 05.1 confirm (moved out of `plan-confirmation.ts` into `src/lib/server/checklist-status.ts`, lead call): a task completes when every required step is completed; a locked task whose prerequisites are now met becomes `current`. Fix: attempt and step `changes_requested`, task `current`. Reopen: the same plus step `completed_at` cleared; tasks it unlocked stay open and `current_stage` never moves back.
5. Retrying the same decision after a timeout sees `ALREADY_DECIDED` with the same reviewer and decision and returns success (idempotent); anything else is the error.

**Page (existing `DocumentReviewView` design, rewritten on real data).** Header: student name, "Passport copy", status badge (Checking, Fix needed, Approved), attempt N. Left: file previews with zoom. Right: the student's ticked lines (read-only), the 4 checks as OK/Fix (labels = the copied guidance lines in the staff's language; Myanmar falls back to English), Staff note (staff only, labelled so), **Approve** (enabled when all 4 are OK) and **Request fix**. The fix dialog (existing `ReviewFixDialog`) lists the Fix checks as reasons, an optional Other, and the message to the student prefilled from them in English or Myanmar (a language switch, as today) and editable; its "effects" list drops the chat card, next-check and clock promises. Approved shows **Request a new copy** (same dialog). History below: every attempt newest first with its files and each decision (status, reasons, message, staff note, reviewer, time; "carried from attempt N" when carried). Phone width: one column (previews, checks, actions, history), actions full width (design-system Layouts).

**Queue.** `GET /api/students/summary` gains `documentsToReview`; `/students?review=waiting` filters the same SQL: active journeys whose active checklist has a step with a `submitted` latest attempt (Passport now; 08–11 add their steps by being steps). The tile sits with the existing tiles, destructive tone when > 0, linking to the filter. Counts are no-store like the others; the review page is dynamic, so a mobile send shows on reload.

**Status and stale actions:** the tables in the [mobile 07.1 section](../../../meetta-v3/docs/features/07-passport.md#071-file-storage-and-passport-upload) apply; staff-side rows: two staff decide at once → second gets `ALREADY_DECIDED` and the page refetches; plan replaced after the page loaded → `STALE_ATTEMPT`, page refetches the carried attempt; student can't send while staff look (only one open attempt).

**Mocks deleted:** Passport in `createPapers`/`initialDocumentStatuses` and the Passport paths in `students-store.ts` (`updatePaper`/`decidePaper` stay for the other documents until 08–11), the grey placeholder preview, and the legalized checks shown for Passport; store tests updated.

**Files.**
- backend (telent-os): `src/lib/server/evidence-review.ts` (+ test), `src/lib/server/checklist-status.ts` (moved from `plan-confirmation.ts`, + test), the decide Server Action, `src/lib/server/r2.ts`, `students.ts` (`review` filter, `documentsToReview`), `src/features/students/types/review.ts`, `aws4fetch` dependency.
- ui + ux (telent-os): the review page route and `DocumentReviewView.tsx`, `ReviewFixDialog.tsx`, the tile in `SummaryMetrics.tsx`, the `review` filter in the toolbar, the Passport row link in `StageTasksCard.tsx`, dictionary keys under `studentWorkspace.review.*`.

**Acceptance checks.**
- [ ] The UAT student's Passport attempt 1 shows with its 2 real files, ticked lines and 4 checks; the tile shows 1 and the filter lists that student.
- [ ] Request fix with a Fix check and an edited message → attempt and step Fix needed, mobile shows Fix needed after refresh, the staff note is in no Expo response; history shows the decision with reviewer and time.
- [ ] Approve (after a 07.3 resend, or on a seeded attempt in a rolled-back test) → step and task completed, `university-application` stays locked until its other prerequisites are met, mobile shows Approved.
- [ ] Request a new copy on approved → Fix needed, `completed_at` cleared, unlocked tasks unchanged.
- [ ] `ALREADY_DECIDED`, `STALE_ATTEMPT`, `CHECKS_INCOMPLETE`, `REASON_REQUIRED`, `FEEDBACK_REQUIRED` and the idempotent retry have `node --test` tests (rolled-back database test for the transaction).
- [ ] en and my, light and dark, desktop and 375 px.
- [ ] Test data: the decision on attempt 1 is permanent (accepted); note it in history.

**Added scope (user request, 2026-12-02, from 02.5; changed by the user during 07.2):** the student page's stage card shows no uploaded files. Instead, each row under **Checking** whose document has a review page gets an outlined **Open review** pill on the right (links to `/students/<id>/review/<document>`), and its subtitle reads "Sent <date> · v<attempt>" from the latest attempt. Also from the user's design (2026-12-02): **To do · student** rows get **Remind** (logs a click only, until notifications in 19); **Approved** rows of a reviewable document get **View** (the review page) with "v<attempt> · approved by <name>"; Fix needed rows "Sent back <date> · v<attempt>" with Open review; **Long-term** rows (TOPIK, bank balance) open the student's checklist view at that task. Passport now; 08–11 add their documents.

## User flow
1. Staff opens a student (02) → Documents row "Passport" shows `Checking` when the latest attempt is `submitted`.
2. Staff opens `/students/[studentId]/review/passport`. Page loads the latest attempt, its files (short-lived signed preview URLs), the student's ticked checklist, and earlier attempts with their decisions.
3. Staff sets each check `ok`/`fix`, optionally writes a staff-only note.
4. Approve: all checks `ok` → step `completed`, document `Approved`, newly eligible tasks unlocked (06 rules).
5. Request correction: pick reason(s), edit the student message (en or my) → attempt `changes_requested`, step `changes_requested`, student sees the message and a re-upload action. A resend creates attempt N+1, which returns to the queue.
6. History panel shows every decision with reviewer name, time, attempt number.

## Data
- Read: `student_journeys`, `tasks`, `task_steps` (step `passport-copy:upload`), plus the mobile-owned `submission`, `submission_file`, `evidence_files`.
- Write: `submission_reviews` (append-only): `submission_id`, `paper_id` (null for Passport), `sequence`, `status` (`approved|changes_requested`), `checks` jsonb keyed by stable criterion IDs, `reasons` jsonb, `feedback` (student-visible text), `reviewer_id`, `reviewed_at`. Also `submission.status`, `task_steps.status`/`completed_at`, task status and unlocks (no `activity` table exists yet; the review rows are the audit trail).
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
- Save decision, `submission.status`, step status and unlocked tasks in one transaction under the journey lock.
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
