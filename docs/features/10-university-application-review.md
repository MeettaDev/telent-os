# 10 — University application review

> Grilled 2026-12-03 (area grill, user answers Q8–Q11 and Q16; lead calls marked). Docs approved by the user 2026-12-03.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/10-university-application.md)

## Goal

Staff run a student's Application stage from the student page: review the self-introduction and study plan (07 review page), record what Meetta and the university do (application sent, school interview, result with the tuition invoice, Certificate of Admission), see the practice bookings and the tuition receipt, and correct a record with a new row. Interview practice is a booking on the Consultations page. Every record is a `step_records` row written through the [09.0 shared foundation](../../../meetta-v3/docs/features/09-topik-bank-balance.md#090-shared-foundation-areas-0911).

## Current state (from code, 2026-12-03)

- No Application screen in the admin. The student page (`src/features/students/components/StudentDetailView.tsx`) shows, under `?stage=application`, only the shared `StageTasksCard` (`components/detail/StageTasksCard.tsx`, rule `lib/stage-tasks.ts`): `university-application` lands in **Long-term** (it has `external_milestone` steps) with a step bar and no action.
- Review page `/students/[studentId]/review/[documentId]` (07.2/08.3) works for the documents in `src/features/students/review-documents.ts` (`passport`, `photo-x2`, `application-form` attempt scope; `legalized-papers` paper scope). `reviewDocumentOfTask(taskKey)` returns the first document of a task; `reviewStepKeys` feeds the Documents to review tile and `/students?review=waiting` (`WAITING_REVIEW` in `src/lib/server/students.ts`).
- Consultations page (03.4–03.6): `src/features/consultations/components/` (`ConsultationsView`, `ConsultationCalendar`, `ConsultationDaySheet`, `BookingCard`, `BookingActions`, `MeetingLinkForm`, `BlockDatesDialog`, `BlockedSlot`), reads in `src/lib/server/consultations.ts`, actions `completeBooking` / `markNoShow` / `markDelayed` / `setMeetingLink` in `src/lib/server/consultation-actions.ts` via `src/app/(workspace)/consultations/actions.ts`. Every booking is a consultation today; no `purpose`.
- Siblings to copy: 02.7 `RecordOutcomeSheet.tsx` (right-side sheet, full screen at phone width), `OutcomeNotesSheet.tsx` (history + Change), `ConsultationSteps.tsx` (numbered steps card), `ActivityCard.tsx`.
- `src/lib/server/step-records.ts` and `staff-uploads.ts` don't exist yet (09.0 adds them). `checklist-status.ts` has `settle` and `prerequisitesMet` without outcomes (09.0 adds outcome prerequisites). There is no way to withdraw a sent replacement plan (`student-plan.ts` overwrites the confirmed plan row with status `sent`; the confirmed version stays in the checklist's `plan_snapshot`).
- Old mocks named by the earlier draft (dashboard `waitingItems` "University result", `stageNotes.application`, university `assignments`) are already gone. `students-data.ts` "application" is the Application form document (08), not this area. Nothing to delete for area 10.
- Template: both live checklists copy revision 6 (steps as in the [mobile doc](../../../meetta-v3/docs/features/10-university-application.md#current-state-from-code-2026-12-03)); 09.0 publishes revision 7 with lower snake_case outcomes. Real data: both students' `university-application` steps are `locked`, no attempts.

## Steps

The ordered step list lives in the [mobile doc](../../../meetta-v3/docs/features/10-university-application.md#steps). This doc details 10.2.

### 10.2 Application review and records

Base commits (building started 2026-12-07): telent-os `50376c2`, meetta-v3 `aa40e29` (10.1 committed).

**Builds after 09.0 and 10.1.** 09.0 builds for this step (spec here): the registry entries `self-introduction`, `study-plan` (`onTaskRow: false`) and the writing reopen guard; the staff record core with `latestRecord` and every effect of the application kinds (complete, relock on Accepted → Not accepted, certificate completes the task); `staff-uploads.ts` and `step_record_files`; outcome-aware `settle`; `consultations.ts` `purpose` in the day read and `completeBooking`'s practice branch; `withdrawPlanReplacement`; `copyRows` (H1); the card slot in `StudentDetailView.tsx` and the query key `studentKeys.application`. 10.2 edits only the files in its Files list.

**Scope.**
- A new **University application** card on the student page (Overview, `?stage=application`, left column above `StageTasksCard`), one row per top-level step, numbered like `ConsultationSteps` (green check done, blue number for the first open step, grey after), each with its detail line and action buttons.
- Writing review: `self-introduction` and `study-plan` become review documents on the existing 07.2 page (one check each: the copied guidance line), counted by the Documents to review tile and filter.
- Record sheets (copy of 02.7 `RecordOutcomeSheet`): Record application sent, Record school interview, Record result (with tuition invoice when Accepted), Change invoice, Record Certificate of Admission; each also opens prefilled as **Change …**.
- Records history sheet (copy of `OutcomeNotesSheet`): every row of a step, newest first, with staff, time, staff note and files.
- Consultations page: practice bookings show with the other calls, badge **Interview practice**; **Complete** on a practice writes `practice_done` in the same transaction.
- Tuition receipt: view the student's sent receipt (read-only, no decision).
- Earlier applications: a read-only list of the journey's inactive checklists' application results (see H1).

**Repos.** `telent-os` only (the mobile side is 10.1).

**Where it lives (lead call).** The student page already switches stages by `?stage=`; Documents rows live in `StageTasksCard`. The Application card (`ApplicationSteps.tsx`, mounted by 09.0's slot with `{ studentId, stage }`) shows on the same Overview panel when `stage === 'application'`, above `StageTasksCard`, which stays (09.0 shows `university-application` as its own stage row with no pill: the two writing review documents are `onTaskRow: false`). The card shows from the moment the checklist has the task (locked included).

**Card rows (title from the copied step in the staff's language, Myanmar falls back to English).**

| # | Step | Detail line | Buttons |
|---|---|---|---|
| 1 | Self-introduction + study plan | Two sub-lines: "Self-introduction · <To send / Checking v<n> / Fix needed v<n> / Approved v<n>>", same for Study plan | **Open review** (per document, when it has an attempt and is Checking or Fix needed), **View** (Approved) |
| 2 | Send the application | open: "To send"; done: "Sent <date> · No. <number>" (number left out when empty) | **Record application sent** (open) · **Change** (done, until step 3 has a record) · **History** |
| 3 | Interview with the school | Practice sub-line: "Practice: not booked" / "Practice booked · <day> · <time> · <mode>" (links to `/consultations?day=<day>`) / "Practice missed <day>" / "Practice done <date> · <staff>"; interview: open "School interview not recorded", done "Interview <date>" | **Record school interview** (open) · **Change** (done, until step 4 has a record) · **History** |
| 4 | Result | open: "Waiting for <school>"; rejected: "Not accepted · decided <date>"; accepted: "Accepted · decided <date>" | **Record result** (open, no record) · **Change result** (a record exists, until step 5 has a receipt attempt or certificate) · **History** |
| 5 | Tuition + Certificate of Admission | Invoice: "<amount> · pay by <date>" + **View invoice**; Receipt: "Waiting for the receipt" / "Receipt sent <date>" + **View receipt**; Certificate: "Received <date>" + **View certificate** | **Change invoice** (until completed) · **Record certificate** (enabled once the receipt is sent; disabled hint "Waiting for the tuition receipt") · **Change certificate** (done, until the Visa task has a record or attempt) · **History** |

Card header badge (one, from the first open step): Locked (`secondary`) · Writing (`tint`) · Checking (`warning`, when a writing attempt waits) · To send (`tint`) · Interview (`tint`) · Waiting for result (`secondary`) · **Not accepted** (`destructive`) · Tuition (`tint`) · Certificate to record (`warning`, receipt sent) · Done (`success`). Under the rows: **Earlier applications** (only when there are any).

**Record sheets (right-side `Sheet`, full screen at phone width; fields label-above, react-hook-form + zod, Save disabled while pending; optional **Staff note (only staff see this)** ≤ 2000 chars on every sheet, stored in `step_records.staff_note`).**

| Sheet | Fields (required unless marked) | Writes (one transaction, journey locked) |
|---|---|---|
| Record application sent | Sent on (date, Yangon, not in the future); Application number (optional, trimmed, 1–60 chars) | `application_sent` on `application-submit`; step completed; `settle` (opens `school-interview`) |
| Record school interview | Interview date (any day: a future date is a scheduled interview, saved as `school_interview` with the step staying `current` and nothing opening; Change it on or after the day with a date up to today to complete the step; a completed step refuses a future date with `INVALID`). Hint when a practice is open: "An interview practice is still booked on <day>. Mark it on the Consultations page." | `school_interview` on `school-interview`; step completed; `settle` (opens `application-result`) |
| Record result | Result: Accepted · Not accepted (segmented); Decided on (date, not in the future). Accepted adds: Tuition amount (number > 0; KRW whole won ≤ 1,000,000,000, USD ≤ 2 decimals ≤ 10,000,000), Currency (KRW · USD), Pay by (date, not before Decided on), Invoice file (optional, image or PDF, ≤ 25 MB, the 09.0 staff-upload limit). Not accepted shows the note: "The app shows: Not accepted, your counselor will contact you. Next, send a new plan for the backup school from the Plan page." | Accepted: `application_result` (`accepted`) on `application-result` → step completed → `settle` (opens `acceptance-tuition`, `tuition-receipt`, `tuition-invoice`) → `tuition_invoice` on `acceptance-tuition` (+ `step_record_files` when a file). Not accepted: `application_result` (`rejected`); step stays `current` |
| Change invoice | Amount, Currency, Pay by, Invoice file (optional; keep, replace or remove) | new `tuition_invoice` row |
| Record Certificate of Admission | Received on (date, not in the future); Certificate file (required, image or PDF, ≤ 25 MB) | `admission_certificate` (`admission_certificate_received`) on `acceptance-tuition` + `step_record_files`; step completed; `settle` (task completed; Visa task `current` by the outcome prerequisite) |

Files: a staff upload on a `locked` `acceptance-tuition` is allowed only while `application-result` on the same task is `current` (so the invoice file can be added in Record result before the result opens tuition; 09–11 lead's OK, 2026-12-07; every other locked step stays `STEP_NOT_OPEN`). Files: the sheet uploads first through 09.0 `staff-uploads.ts` (presigned PUT to the student's folder, then complete), shows progress, Retry and Remove; Save sends the completed `evidenceFileId`. A file removed or a sheet closed leaves an unattached staff file that 09.0 cleanup removes after 24 h.

**Change (correction) rules (lead calls).** A change opens the same sheet prefilled from the latest row and writes a new row of the same kind (latest = max `recorded_at`, then id); nothing is overwritten or deleted. Allowed only until the next step has a record or attempt, else `RECORD_LOCKED`:
- application sent: until `school-interview` has any record (`practice_done` or `school_interview`);
- school interview: until `application-result` has a record;
- result: until `tuition-receipt` has an attempt or `acceptance-tuition` has an `admission_certificate` (the `tuition_invoice` written with the result doesn't count). Rejected → Accepted completes the step and opens tuition as above. Accepted → Not accepted puts `application-result` back to `current` and relocks `acceptance-tuition`, `tuition-receipt` and `tuition-invoice` (allowed only under the guard, so nothing there has started; Visa can't be open yet);
- invoice: until `acceptance-tuition` is completed;
- certificate: until any step of the `visa-application` task has a record or attempt; the step stays completed.
A record never "un-completes" except Accepted → Not accepted. Practice done can't be changed (a completed booking is final, 03).

**Not accepted → Accepted with a new plan waiting (lead call).** When staff change the result to Accepted while a replacement plan for another school is `sent` and not yet confirmed, the sheet warns "A new plan for another school is waiting for the student. Accepting keeps this school. Withdraw the new plan?" with **Withdraw new plan** (09.0 `withdrawPlanReplacement`: restores the confirmed plan from the active checklist's snapshot, version + 1) and **Save anyway** (keeps the new plan; if the student confirms it, the application restarts, Q17). The save is refused with `PLAN_PENDING` until one of the two is chosen.

**Writing review (07.2 page reused; registry and guard built in 09.0).** `review-documents.ts` gains `self-introduction: { taskKey: 'university-application', scope: 'attempt', nameKey: 'selfIntroduction', stepKeys: ['self-introduction'], onTaskRow: false }` and `study-plan` (same with `study-plan`, `nameKey: 'studyPlan'`). The page shows the attempt's files, the student's ticked line and one OK/Fix check (the copied guidance line); Approve, Request fix, Request a new copy and history as 07.2. Approving the second one completes `application-introduction` (`settle`, children) and opens `application-submit`. Request a new copy on an approved writing piece is allowed only while `application-submit` has no record (lead call; extends 07.2's reopen rule with this area's guard, `RECORD_LOCKED`).

**Consultations page (Q9).** `consultations.ts` day read returns `purpose` per booking (09.0); `BookingCard` (10.2) shows the badge **Interview practice** (`purple`) next to mode and status; month counts, the day panel and the My Work consultations tile include practice bookings (they are calls staff hold). Actions as 03.5 (Complete, No-show, Delayed, meeting link). `completeBooking` on a practice booking (09.0; a Pool transaction: lock the journey row, then the booking): booking `completed` as today; if the journey's active `school-interview` step is `current`, has no `practice_done` (`latestRecord`) and the booking belongs to the current application (`created_at` at or after the oldest checklist of the same program), write `practice_done` (`details.bookingId`) through the staff core in the same transaction; otherwise only the booking completes. Reschedule is refused for a practice (`PRACTICE_NOT_RESCHEDULABLE`, 09.0); the student cancels and rebooks. Complete confirm text for a practice: "Mark the interview practice as done? This can't be undone." No-show keeps the 03 text. Practice bookings never open the 02.7 Record outcome sheet or appear on the Consultation card (09.0 (Security B2) filters).

**Earlier applications.** Under the card rows: for each inactive checklist of the journey (newest first) that has `university-application` records or attempts: "<school> · <program> · <latest result or the last step reached> · <date>" and **History** (read-only records and the writing attempts' review pages are not linked; history sheet only). It reads the journey's inactive checklists whose program differs from the active one (H1 answered 2026-12-03: the whole application restarts when the program changes, 09.0 `copyRows`; checklists of the same program are the current application and their records show in the card through `latestRecord`).

**Read (`src/lib/server/application-steps.ts` + test; `GET /api/students/[id]/application`, `requireStaff()`, no-store; query key `studentKeys.application(id)` under `studentKeys.all`).** Active journey → active checklist → `university-application` task: the 11 steps (id, key, status), every `step_records` row of those step keys in the checklists of the same application (09.0 `latestRecord` scope; kind, outcome, details, staff note, recorder name, time, linked files with 5-minute signed view links), the latest attempt of `self-introduction`, `study-plan`, `tuition-receipt` (number, status, sent time; receipt files with signed links), practice bookings of the current application (`purpose = 'interview_practice'`, 09.0 rule), the plan school and program from the checklist's `plan_snapshot`, the `visa-application` started flag (for the certificate guard), and Earlier applications. No task → `{ task: null }`.

**Actions (`src/lib/server/application-records.ts` + test, exposed in `src/app/(workspace)/students/application-actions.ts`; `requireStaff()` (admin or super_admin); zod schemas in `src/features/students/lib/application-records.ts`, the one rule source for sheets and server).**

Common input: `{ studentId, stepId, requestId, expectedLatestId: uuid | null, staffNote?: string }` plus the sheet fields; dates `YYYY-MM-DD`; `amountMinor` integer. Each action: load and lock the journey from the step (`FOR UPDATE`), check the step belongs to the student's **active** checklist and the task `university-application` (else `STALE`), check `expectedLatestId` equals the latest row id of that kind on the step (else `STALE`), check the guard, write through 09.0's transaction-level `recordStepOutcome` core (which also runs the kind's effect, `settle` and `current_stage`, and re-checks prerequisites including outcomes) (never back, except the Accepted → Not accepted relock, which leaves `current_stage` unchanged), log one line with ids only (`application.record kind=… student=… step=… by=…`). A repeated `requestId` replays the stored row (09.0 rule).

| Action | Kinds written | Extra checks / errors |
|---|---|---|
| `recordApplicationSent` | `application_sent` | step `current` (record) or `completed` (change); `RECORD_LOCKED` |
| `recordSchoolInterview` | `school_interview` | as above |
| `recordApplicationResult` | `application_result` (+ `tuition_invoice` when accepted) | accepted needs amount, currency, pay-by (`INVALID`); change guard `RECORD_LOCKED`; Not accepted → Accepted while a replacement plan is `sent`: `PLAN_PENDING` unless `acknowledgePendingPlan: true` (the sheet shows the warning and **Withdraw new plan**, below) |
| `changeTuitionInvoice` | `tuition_invoice` | `acceptance-tuition` `current`; `RECORD_LOCKED` once completed |
| `recordAdmissionCertificate` | `admission_certificate` | `tuition-receipt` completed (`RECEIPT_MISSING`); file required and a completed staff file of this student's step (`FILE_REQUIRED`, `FILE_INVALID`); change guard `RECORD_LOCKED` |

Errors: `UNAUTHORIZED`, `NOT_FOUND`, `STEP_NOT_OPEN`, `STALE`, `RECORD_LOCKED`, `RECEIPT_MISSING`, `FILE_REQUIRED`, `FILE_INVALID`, `PLAN_PENDING`, `INVALID`. Every success and error invalidates `studentKeys.all` (detail, application, checklist, summary).

**Validation (one source each).** Field rules: `src/features/students/lib/application-records.ts`. `details` shape per kind: 09.0's per-kind schema file (the fields above must match it). Staff file type and size: 09.0 `staff-uploads.ts`. Writing review: `src/features/students/types/review.ts` (07.2). Booking actions: 03.5.

**Language.** Step titles and guidance from the copied step `{ en, mm }`, Myanmar falls back to English. Staff-entered values (application number, staff note) are stored as typed. New admin text English here, Myanmar written at build, in the area file `src/common/i18n/dictionaries/areas/application.{en,my}.json`: keys under `studentWorkspace.application.*`, `consultations.purpose.*` (the review names `studentWorkspace.review.names.*` come with 09.0's registry).

**New copy (English).**

| Where | English |
|---|---|
| Card title | University application |
| Locked line | Opens when Passport, Photo, Legalized papers and TOPIK are approved |
| Writing sub-lines | Self-introduction · {status} v{n} / Study plan · {status} v{n}; statuses To send, Checking, Fix needed, Approved |
| Step 2 | To send · Sent {date} · No. {number} |
| Step 3 | Practice: not booked · Practice booked · {day} · {time} · {mode} · Practice missed {day} · Practice done {date} · {name} · School interview not recorded · Interview {date} |
| Step 4 | Waiting for {school} · Not accepted · decided {date} · Accepted · decided {date} |
| Step 5 | {amount} · pay by {date} · Waiting for the receipt · Receipt sent {date} · Received {date} · Waiting for the tuition receipt |
| Buttons | Open review · View · Record application sent · Record school interview · Record result · Change result · Change invoice · Record certificate · Change certificate · Change · History · View invoice · View receipt · View certificate |
| Badges | Locked · Writing · Checking · To send · Interview · Waiting for result · Not accepted · Tuition · Certificate to record · Done · Interview practice |
| Sheet fields | Sent on · Application number (optional) · Interview date · Result · Accepted · Not accepted · Decided on · Tuition amount · Currency · Pay by · Invoice file (optional) · Received on · Certificate file · Staff note (only staff see this) · Upload a file · Remove · Retry |
| Sheet notes | "An interview practice is still booked on {day}. Mark it on the Consultations page." · "The app shows: Not accepted, your counselor will contact you. Next, send a new plan for the backup school from the Plan page." · "Changing to Not accepted locks tuition again." |
| Toasts | Application sent recorded · School interview recorded · Result recorded · Invoice updated · Certificate recorded · Changes saved · New plan withdrawn |
| Pending plan | "A new plan for another school is waiting for the student. Accepting keeps this school. Withdraw the new plan?" · Withdraw new plan · Save anyway · PLAN_PENDING: "A new plan is waiting. Choose Withdraw new plan or Save anyway." · PRACTICE_NOT_RESCHEDULABLE: "An interview practice can't be moved. The student can cancel it and book again." |
| Errors | STALE: "This step changed. The page has been refreshed." · RECORD_LOCKED: "Can't change this: the next step has already started." · RECEIPT_MISSING: "Waiting for the tuition receipt." · FILE_REQUIRED: "Add the certificate file." · FILE_INVALID / upload failure: "Upload failed. Try again." · STEP_NOT_OPEN: "This step isn't open yet." · INVALID: field messages (`required`, `dateInFuture`, `payByBeforeDecided`, `amountInvalid`, `tooLong`) |
| Consultations | Interview practice · "Mark the interview practice as done? This can't be undone." |
| Earlier applications | Earlier applications · {school} · {program} · {result} · {date} |
| History sheet | History · {kind label} · {name} · {time} · Staff note · File |
| Review page names | Self-introduction · Study plan |

**Status table (staff side; the student side is the [mobile 10.1 table](../../../meetta-v3/docs/features/10-university-application.md#101-application-screens-on-real-data)).**

| State | Staff sees | Staff can do | Worked example (Aye Aye) |
|---|---|---|---|
| Locked | Badge Locked, rows grey, locked line | Nothing | TOPIK still Checking |
| Writing | Badge Writing; sub-lines To send | Nothing (Remind hidden until 19) | Task opened when TOPIK was approved |
| Writing checking | Badge Checking; tile +1; sub-line Checking v1 | Open review → Approve / Request fix | Approves the self-introduction, sends the study plan back |
| To send | Badge To send | Record application sent | Records 10 Jan, HY-2027-118 |
| Interview | Badge Interview; practice line | Record school interview; manage the practice on Consultations | Her 14 Jan practice is Completed → "Practice done 14 Jan · Hsu Wai" |
| Practice missed | "Practice missed 14 Jan" | Wait for her rebooking; Record school interview anyway | She rebooks 16 Jan |
| Waiting for result | Badge Waiting for result | Record result; Change (step 3) | School interview 20 Jan recorded |
| Not accepted | Badge Not accepted (red); "Not accepted · decided 5 Feb" | Change result; send a new plan from the Plan page (05.4) | Hanyang declines; staff send the backup-school plan |
| Tuition | Badge Tuition; invoice line | Change invoice; Change result (no receipt yet); Record certificate disabled | ₩4,500,000, pay by 19 Feb, invoice PDF |
| Receipt sent | Badge Certificate to record; Receipt sent 12 Feb, View receipt | Record certificate; Change invoice | She sent the bank slip |
| Done | Badge Done; Received 26 Feb, View certificate | Change certificate until Visa starts | Visa task opens |

**Stale and simultaneous actions.**

| Action | Case | Result |
|---|---|---|
| Any record | Double click or retry | Same `requestId` → the stored row replayed, success, no second row |
| Any record | Two staff record the same kind at once | Journey lock; the second has an old `expectedLatestId` → `STALE`, sheet stays open with the error, page refetches |
| Any record | Plan replaced (new checklist) after the page loaded | `STALE` (step not on the active checklist); refetch shows the new checklist |
| Change result | Student sent the receipt meanwhile | `RECORD_LOCKED`; refetch |
| Record certificate | Receipt not sent (stale page showed it enabled) | `RECEIPT_MISSING` |
| Change application sent | Practice completed meanwhile | `RECORD_LOCKED` |
| Record school interview | Practice still open | Allowed; the booking stays open; Complete on it later only completes the booking |
| Complete practice | Student cancelled meanwhile | `BOOKING_CLOSED` (03.5), page refetches |
| Complete practice | School interview recorded meanwhile | Booking completes; no `practice_done` (step closed) |
| Complete practice | Booking made before the current application started | Booking completes; no `practice_done` |
| Reschedule practice | Any | `PRACTICE_NOT_RESCHEDULABLE`; the student cancels and books again |
| Change result to Accepted | Replacement plan sent meanwhile | `PLAN_PENDING`; the sheet shows the warning |
| Withdraw new plan | Student confirmed it meanwhile | `STALE_VERSION`; page refetches (the application restarted) |
| Complete practice | Two staff | Journey + booking lock; second returns the completed booking (03.5 idempotent), one `practice_done` |
| Writing decide | As 07.2 (`ALREADY_DECIDED`, `STALE_ATTEMPT`) | As 07.2 |
| Request a new copy (writing) | Application sent already recorded | `RECORD_LOCKED` |
| File upload | Upload succeeded, Save failed or sheet closed | File stays unattached; 09.0 cleanup deletes it after 24 h; a retry with the same file id works |

**Build calls (lead, 2026-12-07).** Staff file limit 25 MB (the 09.0 staff-upload rule). The card sits above `StageTasksCard` (09–11 lead's OK to move the slot). `recordApplicationResult` takes `expectedInvoiceId` (the invoice the sheet prefilled from) so Accepted → Accepted can't undo a newer Change invoice (`STALE`); a replayed result never re-runs the invoice write. On `STALE` the sheet closes with the error and the page refetches (staff reopen it with fresh data). A failed Replace upload keeps the kept file and Save stays disabled until Retry or Remove. While tuition is locked or the latest result isn't Accepted, step 5 shows nothing. Accepted as is: a kept invoice or certificate file from an earlier same-program checklist copy gives `FILE_INVALID` (staff upload it again); the card's open practice is any open practice on the journey (as mobile, so it can be cancelled; Complete on an old-application practice only completes the booking). Also decided in the build: "Visa started" (locks Change certificate) means a visa record in the current run or a visa attempt that wasn't carried over, so a carried-over approved TB attempt (Q20) doesn't lock it; Change invoice refuses a pay-by date before the latest result's decided date (`INVALID`); Earlier applications groups a run of consecutive same-program checklists into one entry; records and attempts of a task copy read from its checklist in a fixed order (active, then the current same-program run, then newest `assigned_at`); the step list follows template order, each parent followed by its children.

**Half-done work.** A sheet closed before Save writes nothing (an uploaded file becomes an orphan, cleaned up). Accepted with a file still uploading: Save disabled until the upload completes or is removed. A failed Save keeps the sheet and its values.

**Undo.** Staff records are append-only (09.0 triggers); a mistake is fixed with Change (new row) under the guards above. No delete. A completed or no-show practice stays as in 03. Test rows can't be removed, so agents test only on the UAT student and name every row in `docs/history.md`.

**Tiles and lists.** Documents to review tile and `/students?review=waiting`: count students with a `submitted` latest attempt on `self-introduction` or `study-plan` (via `reviewStepKeys`); `tuition-receipt` never counts. Consultations page and the My Work consultations tile: include practice bookings with the Interview practice badge. Students list: no new column (lead call).

**Phone width (375 px).** The card is one column; each step's buttons wrap under its lines, full width; detail lines wrap (no sideways scroll); record and history sheets open full screen with the footer actions full width; the review page as 07.2; `BookingCard` badges wrap.

**Dark mode.** Application card (circles, badges, lines), record sheets (segmented control, file rows, notes), history sheet, Earlier applications list, the Interview practice badge on `BookingCard`, the review page names.

**Dev-only previews removed.** None exist. **Mocks deleted.** None remain for this area (see Current state).

**Files (telent-os, only area 10; shared files are 09.0's).**
- backend: `src/lib/server/application-steps.ts` (+ test), `src/app/api/students/[id]/application/route.ts`, `src/lib/server/application-records.ts` (+ test; sheet inputs, guards and calls to the 09.0 core), `src/app/(workspace)/students/application-actions.ts`, `src/features/students/lib/application-records.ts` (+ test).
- ui + ux: `components/detail/ApplicationSteps.tsx` (09.0 seed), `RecordApplicationSheet.tsx`, `ApplicationHistorySheet.tsx`, `StaffFileField.tsx`, `EarlierApplications.tsx`, `src/features/consultations/components/BookingCard.tsx` and `BookingActions.tsx` (badge, practice confirm text), `src/common/i18n/dictionaries/areas/application.{en,my}.json`.

**Acceptance checks.**
- [ ] `node --test`: each action's permission denial (non-staff), wrong student, step on an inactive checklist (`STALE`), `expectedLatestId` mismatch, `RECORD_LOCKED` per guard, `RECEIPT_MISSING`, `FILE_REQUIRED`, replayed `requestId`, Accepted writes result + invoice and opens tuition, Not accepted leaves the step current, Accepted → Not accepted relocks tuition, certificate completes the task and opens Visa, Not accepted → Accepted with a sent replacement plan → `PLAN_PENDING` (rolled-back database test for the transaction).
- [ ] 09.0's tests for `completeBooking` (one `practice_done` only while the step is current and the practice belongs to the application; a consultation booking unchanged; `purpose` in the read) and `withdrawPlanReplacement` pass.
- [ ] UAT (area UAT with 10.1, `UAT_SUPER_ADMIN_*` and the UAT student): Open review on both writing pieces; Request fix and approve; card moves to To send; record each step; mobile shows each after a refetch; Not accepted then Change result → Accepted with an invoice PDF; receipt from the app; Record certificate; Visa opens; Change certificate refused once Visa has a record (or tested in the rolled-back test).
- [ ] Practice: the app's booking shows on Consultations with the badge; Complete → card "Practice done"; it never shows in the Consultation card, Record outcome, plan send or the students list's consultation states.
- [ ] Staff note and recorder names never appear in any Expo response (mobile test in 10.1; `staff-only-intake.test.ts` covers `staff_note`).
- [ ] Documents to review tile counts a waiting writing attempt and not a sent receipt.
- [ ] en and my, light and dark, desktop and 375 px.
- [ ] Test data: every record, attempt and practice booking made in UAT is named in `docs/history.md`; open practice bookings are cancelled before the end.

## User flow

1. Process view (06) and the student page show the Application task once its prerequisites complete; the University application card shows its steps.
2. Self-introduction and study plan attempts appear as Checking in the card and the Documents to review tile; staff review each on the 07.2 page. Both approved → step 2 opens.
3. Staff send the application outside the app, then **Record application sent** (date, optional number).
4. The student books an interview practice in the app; it appears on the Consultations page; staff hold it and mark it **Complete** (practice done). After the school interview staff **Record school interview** with its date.
5. Staff **Record result**: Accepted with the tuition amount, currency, pay-by date and optional invoice file, or Not accepted (then send a new plan for the backup school; restart per H1).
6. The student pays and sends the receipt (no review); staff **View receipt**, then **Record certificate** with its file → the task completes and Visa opens.

## Data

No new table in area 10. Reads `tasks`, `task_steps`, `student_checklists` (`plan_snapshot`, inactive checklists), 07 attempt tables, `booking` (`purpose`); writes `step_records` (+ `staff_note`) and `step_record_files` (09.0), `evidence_files` (staff uploads, 09.0), `submission_reviews` (07.2 page), `booking` (03.5 actions). Kinds, details and outcomes: [mobile Data](../../../meetta-v3/docs/features/10-university-application.md#data). University catalog milestones (17) don't prefill anything (lead call: dates are recorded, not planned).

## API contract

| Server Action / route | Input | Result |
|---|---|---|
| `GET /api/students/[id]/application` | — | the read above |
| `recordApplicationSent` | common + `{ sentOn, applicationNumber? }` | `{ ok: true, recordId }` |
| `recordSchoolInterview` | common + `{ interviewOn }` | `{ ok: true, recordId }` |
| `recordApplicationResult` | common + `{ outcome: 'accepted' \| 'rejected', decidedOn, invoice?: { amountMinor, currency: 'KRW' \| 'USD', payBy, fileId?: uuid }, acknowledgePendingPlan?: boolean }` (invoice required when accepted, absent when rejected) | `{ ok: true, recordId }` |
| `withdrawPlanReplacement` (09.0, `student-plan.ts`) | `{ studentId, expectedPlanVersion }` | `{ ok: true }` or `STALE_VERSION`, `NOT_FOUND` |
| `changeTuitionInvoice` | common + `{ amountMinor, currency, payBy, fileId?: uuid \| null }` | `{ ok: true, recordId }` |
| `recordAdmissionCertificate` | common + `{ receivedOn, fileId }` | `{ ok: true, recordId }` |
| 09.0 staff upload | `{ studentId, stepId, name, mimeType, sizeBytes }` → presigned PUT → complete | `{ fileId }` |
| `getReview` / `decideSubmission` (07.2) | as 07.2 with `self-introduction` / `study-plan` | as 07.2 |
| `completeBooking` (03.5, practice branch in 09.0) | `bookingId` | as 03.5; a practice of the current application writes `practice_done` |

Common input: `{ studentId, stepId, requestId, expectedLatestId, staffNote? }`. Errors: `UNAUTHORIZED`, `NOT_FOUND`, `STEP_NOT_OPEN`, `STALE`, `RECORD_LOCKED`, `RECEIPT_MISSING`, `FILE_REQUIRED`, `FILE_INVALID`, `PLAN_PENDING`, `INVALID`. Student uploads and actions: [mobile 10](../../../meetta-v3/docs/features/10-university-application.md#api-contract).

## Rules and edge cases

- All staff (`admin`, `super_admin`) see and do everything here; the recorder and reviewer come from the session only.
- Record only on the active checklist's steps, in sequence (a locked step → `STEP_NOT_OPEN`); a non-`accepted` result never completes `application-result`.
- The tuition receipt is a submission: staff view it, never approve or send it back (lead call: no flag in area 10).
- The Certificate of Admission needs a sent receipt and a file; it is the admission paper area 11 reuses (`step_record_files` of the latest `admission_certificate` row).
- Staff notes and recorder identities stay in the admin; mobile reads neither.
- Practice bookings never feed `consultation_outcomes`, `student_plans.booking_id` or `student_checklists` (09.0 triggers).

## Mocks to delete

None remain for area 10 (the earlier draft's mocks are already gone).

## Acceptance checks

- [ ] Self-introduction and study plan review works per attempt with history; both approved opens step 2.
- [ ] Staff record application sent, school interview, result (accepted with invoice, and not accepted), certificate; mobile advances after each.
- [ ] Recording on a locked step → `STEP_NOT_OPEN`; a repeat `requestId` → the same row; a change after the next step started → `RECORD_LOCKED`.
- [ ] Certificate recorded unlocks the Visa task on mobile.
- [ ] Every record shows staff name and time in History.
- [ ] Practice bookings show on Consultations and Complete writes practice done.

## Decisions from grilling

Area grill 2026-12-03; the full list (Q8–Q11, Q16, lead calls, the 09.0 security changes and **H1**, answered: whole application restarts on a new program) is in the [mobile doc](../../../meetta-v3/docs/features/10-university-application.md#decisions-from-grilling). **Q20 (user, 2026-12-03)** is built in the same 09.0 `copyRows` change as H1 (new program: no Visa step carries except an approved TB certificate). **Build plan (user, 2026-12-03):** 09.0 owns every shared file (registry, review guards, `consultations.ts`, `consultation-actions.ts`, `consultation-outcome.ts`, `student-plan.ts`, `plan-confirmation.ts`, `step-records.ts`, the card slot and query keys); 10.2 edits only its own files. Lead calls from the edge-case review: practice reschedule refused with a code; `completeBooking` writes `practice_done` only for a practice of the current application; Rejected → Accepted with a pending replacement plan warns and offers to withdraw it; Earlier applications lists other programs only. Admin-side lead calls from drafting: the University application card sits on the student page's Overview under `?stage=application`, above the stage card, with Open review per writing piece; the two writing review documents don't attach to the stage card row (`onTaskRow: false`); record sheets copy the 02.7 Record outcome sheet and History copies View notes; every record sheet has an optional staff note; `expectedLatestId` is the stale guard; Accepted → Not accepted relocks tuition while nothing there has started; Request a new copy on writing is refused once the application is recorded sent; practice bookings count on the Consultations page and tile; `completeBooking` writes `practice_done` only while the interview step is current; catalog milestones prefill nothing.

## Links

- [Mobile 10](../../../meetta-v3/docs/features/10-university-application.md) · [09.0 shared foundation](../../../meetta-v3/docs/features/09-topik-bank-balance.md#090-shared-foundation-areas-0911) · [07 Passport review](07-passport-review.md) · [02 Students (02.7)](02-students.md#027-consultation-outcome-reschedule-and-activity) · [03 Consultations](03-consultation-booking.md) · [05 Plan confirmation](05-plan-confirmation.md) · [11 Visa review](11-visa-review.md)
