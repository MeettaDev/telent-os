# 36 Staff act for the student (admin)

## Goal

Staff do in the admin what the student does in the app, for that student (user's ask 2026-12-16: "admin can handle all based on what the user can do in the mobile app"). Mobile side: [meetta-v3 36](../../../meetta-v3/docs/features/36-staff-act-for-student.md).

## Current state (2026-12-16)

Staff already act for the student on: consultation booking (`bookCallForStudent`), plan confirm (`confirmForStudent`), every TOPIK and Bank balance step (area 28: entries, reports, uploads of `topik:upload` / `bank-balance:upload`), flight details (`arrival_itinerary`) and account delete. Every other student write has no staff version (gap map 2026-12-16 in the area 36 grill).

## Steps

| Step | Repos | What |
|---|---|---|
| 36.1 | telent-os (docs in both) | Staff upload on review steps with one file set per send (attempt scope): Passport, Photo, Application form, Self-introduction, Study plan, TB certificate, TOPIK certificate (review page too), staff-added upload steps |
| 36.2 | both, SQL | "Send for student" on steps that complete on send: Tuition receipt, Embassy receipt, Ticket, Dorm contract, ARC, TOPIK registration slip (own grill) |
| 36.3 | both | Staff upload on per-paper steps: the 4 Legalized stages, Visa papers (sides, one paper per send, stage rules, reuse and freshness; own grill) |
| 36.4 | both, SQL | Staff confirms and choices: Visa papers finish, Before flight, Confirm arrival, Mark done on staff-added confirmation steps, TB hospital (record kinds SQL) |
| 36.5 | both | Bookings and plan: cancel a booking, book or move interview practice, log a plan change request |
| 36.6 | both | Profile and onboarding: a signed-up student's name and city, onboarding answers, saved universities |

For 36.2 (area 35 committed 35.5 and its review fixes 2026-12-16, telent-os `8f7dae7`, meetta-v3 `e2fc6ff`): a stage write sets `current_stage` and `current_stage_key` together; the stage to write comes from `step-records.ts` `nextStage(journey, after, order, checklistId, floor?)` (shared `nextStoredStage`); tasks sort with `byStageOrder(order)`; `recordInTx` takes `today`.

Carried to 36.3 from the 36.1 code review (edge-cases N-c, pre-existing since 28.3): `evidence-review-tx.ts` `paperReviews` does not filter `REPLACEMENT_REVIEW`, so a paper Request fix on a send a staff upload replaced can replay as ok; 36.3 filters it and adds a rolled-back DB test that returns `STALE_ATTEMPT` with no write.

Left out (user's call 2026-12-16): deleting a student's chat message, "TOPIK study started".

Reserved test student: UAT Student 2 (1286, Documents stage on 2026-12-16); staff uploads are approved at once and permanent, so its UAT moves it forward for good (user's call).

### 36.1 Staff upload on review steps

Base commits: telent-os `aecef09`, meetta-v3 `d6ede6e` (2026-12-16). Docs approved by the user 2026-12-16 (with Q7 A).

**Decisions (grill 2026-12-16):**

- Q1: a staff upload is approved at once with no review checks (same as 28.3). The student sees "Approved · uploaded by Meetta"; a waiting student send becomes "Replaced by Meetta's upload" (28.4 `replaced_by_submission_id`).
- Q2: the button is in the header of the student's review page (`/students/[id]/review/[documentId]`), reached from the checklist row's Open review link. No upload button on checklist rows. Q7 (user, 2026-12-16, after edge-cases B1: Open review showed only when an attempt exists): the row of an in-scope step that is current or changes_requested shows Open review even with no attempt (`stage-tasks.ts` `actionsFor`, `application-rows.ts` `writingButton`, the visa card TB row, `ItemRowActions.tsx`).
- Q3: lead designs it: an outline pill "Upload for student" at the right of the review page header, as on the 28 detail pages (`pillActionClass`); the dialog is the 28.3 `UploadDialog`.
- Q4: staff follow the student's send rules. TB certificate needs a TB hospital chosen first (`HOSPITAL_REQUIRED`; the dialog says "Choose the TB hospital first" and Upload stays off). No SQL in 36.1.
- Q5: reserved test student UAT Student 2 (1286).
- Q6: the user split staff uploads into 36.1 (this), 36.2 (complete-on-send steps) and 36.3 (per-paper steps).
- Lead (from 28.3): open states current, changes_requested, submitted (a waiting send asks "Upload anyway" inside the dialog, then replaces it); stale or simultaneous writes → STALE ("Someone already did this", refetch, close); replay by `requestId`; one transaction under the journey lock; the student gets the `review_approved` notification and push as for a staff approval; the step's own file rules (`formats`, `maxFileBytes`, capped at 25 MB).

**Steps in scope** (all `completion: review`, `reviewScope: attempt`, decidable review pages):

| Step key | Review `documentId` | Extra rule |
|---|---|---|
| `passport-copy:upload` | `passport` | – |
| `photo-x2:upload` | `photo-x2` | – |
| `application-form:upload` | `application-form` | – |
| `self-introduction` | `self-introduction` | – |
| `study-plan` | `study-plan` | – |
| `tb-test` | `tb-test` | a `tb_hospital` record exists (`HOSPITAL_REQUIRED`) |
| `topik:upload` | `topik` | already on the TOPIK detail page (28.3); the review page gets the same button |
| staff-added upload steps | `item-<stepKey>` | read by key (35.4) |

Out of scope here: `bank-balance:upload` (paper scope; stays on the Bank detail page, 36.3 checks the review page), Legalized and Visa papers (36.3), steps that complete on send (36.2).

**Server (backend, telent-os):**

- `src/lib/server/long-term-uploads.ts`: `uploadForStudent` input is a strict union: the 28.3 `{ taskKey: "topik" | "bank-balance" }` (detail pages, unchanged) xor `{ documentId: string ≤ 110 }`; both or neither → `INVALID`. Registry ids come from an explicit allowlist of the seven ids in the table above and match on the registry `taskKey` (`t.task_key`); `item-` ids go through `staffItemStepKey` and are read by key. Exactly one step must match on the active checklist, else `NOT_FOUND`; then `staffUploadStep` (below) must accept it. The client never sends a stepId to this action (security B2). Attempt-scope upload: no papers, no issue date. `tb-test`: refuse `HOSPITAL_REQUIRED` without a `tb_hospital` record. Everything else (lock, replay, open states, waiting send, replace, approve through `tx.write` + `settleStep`, `review_approved`, push after commit) is the 28.3 path.
- `src/lib/server/staff-uploads.ts`: one server predicate `staffUploadStep(step)` shared by `createStaffUpload` and `uploadForStudent`: the 28.3 keys, or kind upload + completion review + attempt scope (`reviewScope` absent or `attempt`) + (a 36.1 registry step or a staff-added key, not `isProtectedKey`). Every accepted step uses the step's own `formats` / `maxFileBytes` (capped at 25 MB) and the open-status gate; the 25 MB any-type branch stays only for `acceptance-tuition`, which keeps its record path by key. Kind-upload steps outside the predicate (complete-on-send, paper scope) stay `NOT_FOUND` until 36.2 / 36.3. `StaffStep` and `store.step()` also return `kind` and `completion` (security B1).
- File count: 1 to 5 files and at least the step's `minimumFiles` (meetta-v3 `stepRules`), `INVALID` otherwise; the dialog's file field takes up to 5 files; `item-` dialogs show the step's paper list read-only (security N2, edge-cases N1).
- The input also carries the read's `upload.stepId` as `expectedStepId`; a different resolved step (plan re-confirmed while the dialog was open) → `STALE` (edge-cases N2).
- One shared resolver feeds the review read's `upload` block and the write, so the pill never shows on a page the server refuses; for `item-` steps "attempt scope" means not paper scope (as the app's `isPaperScope`) (edge-cases N6).
- `evidence-review-tx.ts` `reviewAt` returns the replacement flag and `decide` treats a replacement review as `STALE_ATTEMPT`, never a replay (a staff Request fix on a send its own upload replaced; pre-existing since 28.3, edge-cases N4).
- `HOSPITAL_REQUIRED` is decided under the journey lock with the mobile send's rule (`latestRecord(…, 'tb-test', 'tb_hospital') !== null`, meetta-v3 `send-hooks.ts`); the review response's `refusal` is only a hint (security N1).
- Audit log line adds `doc=<documentId|taskKey> step=<stepId>` (ids only, security N3).
- `src/lib/server/evidence-review.ts`: the review response gets `upload: { stepId, formats, maxBytes, waitingAttemptId, canUpload, refusal } | null` (null on pages outside the table and on `decide: false` pages); `refusal` is `HOSPITAL_REQUIRED` or null. Null for a deactivated student, for steps `staffUploadStep` refuses and for `decide: false` pages; `canUpload` is display-only (the action re-derives everything under the lock); staff route only, never in a meetta-v3 response (security N4).
- Server Action: the existing `uploadForStudent` action in `src/app/(workspace)/students/long-term-actions.ts` takes the new input.
- Tests: unit (each document id; `NOT_FOUND` for `bank-balance`, `embassy-receipt`, `legalized-papers`, `item-passport-copy:upload`, `toString`, a 500-char id, a duplicate staff-added key on two tasks; `INVALID` for both fields; `createStaffUpload` `NOT_FOUND` on `embassy-submit`, `visa-papers`, `legalized-papers:stage-notary`, a staff-added step with completion not review or paper scope; 6 files and fewer than `minimumFiles` → `INVALID`; `HOSPITAL_REQUIRED`; stale; replay) and a rolled-back DB test on a passport upload over a waiting send (`REVIEW_DB_TEST=1`).

**Screens (ux, ui review):**

- Rows (Q7): `src/features/students/lib/stage-tasks.ts` `actionsFor`, `components/detail/application-rows.ts` `writingButton`, the visa card TB row (`components/detail/visa-card-rows.ts` or its card), `components/checklist/ItemRowActions.tsx`: an in-scope step that is current or changes_requested shows Open review even with no attempt (backend adds the step status to the checklist read if a row lacks it).

- `src/features/students/components/DocumentReviewView.tsx`: "Upload for student" pill at the right of the header when `upload.canUpload` or `upload.refusal`, hidden on a read-only (deactivated) page; opens the dialog.
- `useLongTermWrite.ts` `describe`: `HOSPITAL_REQUIRED` shows the TB refusal text (edge-cases N3).
- `src/features/students/components/long-term/UploadDialog.tsx`: an `attempt` kind next to `topik` / `bank` (title from the document's label, one file field from `StaffFileField` with the step's formats and size, the waiting-send step, the refusal text); after a write it invalidates `studentKeys.all` (the review query sits under it).
- Dictionaries `en.json` / `my.json`: `reviewUpload.*` (button, title, hospital-first text); reuse the 28.3 upload copy.

**Copy:** button "Upload for student"; dialog title "Upload {document} for {student}"; TB refusal "Choose the TB hospital first. The student picks it in the app." (Myanmar optional, English fallback.)

**App (meetta-v3):** no code. Every 36.1 step's screen already shows "Approved · uploaded by Meetta" / "Replaced by Meetta's upload" (`StaffAttemptNotes`: `SingleDocumentStepScreen`, `ItemUploadScreen`).

**Status table (staff side):**

| Step status | Button | On Upload |
|---|---|---|
| locked | hidden | – |
| current | shown | approved at once; the step completes and the next unlocks |
| changes_requested | shown | approved at once |
| submitted (student send waiting) | shown | "Upload anyway" step, then her send is marked replaced and the upload approved |
| completed | hidden | – |
| `tb-test` without a hospital (open step only; locked or completed TB stays hidden) | shown, off, with the refusal text | refused `HOSPITAL_REQUIRED` |
| current at open, the student sends before Upload | shown | `STUDENT_SEND_WAITING`; the dialog moves to the Upload anyway step |
| Upload anyway while another staff decides her send or she sends again | shown | `STALE` toast |
| the student sends after the staff upload | – | the app gets `STEP_NOT_OPEN`, refetches and shows "Approved · uploaded by Meetta" |
| submitted with no waiting attempt | hidden (`canUpload` false) | – |
| task not on the checklist, deactivated student | hidden (`upload` null / read-only page) | `READ_ONLY` toast |
| lock timeout | – | `STALE` toast (28.3) |

To replace an approved copy, staff Request a new copy first, then upload; that reopen is refused `RECORD_LOCKED` (writing pieces after the application is sent) and `LATER_STEP_STARTED` (TB once Visa papers has an attempt), so 36.1 needs no guard of its own. Plan carry: a staff upload carries as completed with `submitted_by` copied (the note shows on the new plan); a carried waiting send is replaced on its copy (edge-cases N5, N7). TOPIK from both pages: the second write gets `STEP_NOT_OPEN` and the conflict toast (N9).

Worked example: UAT Student 2's Passport is current; staff open Open review → Upload for student, pick a PDF, Upload; the Passport step completes, the app shows "Approved · uploaded by Meetta", and the student gets the approval notification.

**Acceptance** (edge-cases B2: on 2026-12-16 UAT Student 2 has only Passport, Photo and Application form open, all with no attempt):

- Live on UAT Student 2 (1286, permanent), run in the area 36 UAT (lead, 2026-12-16: an upload approves the step for good and 1286 stays untouched until its area UAT, so the build's live loop is the rolled-back DB tests): Passport current with no attempt → Open review on the row → Upload for student → approved; Photo over a waiting student send (sent with `UAT_STUDENT_2_SESSION`) → Upload anyway → her send replaced; Application form after a staff Request fix → changes_requested → upload approved; then a student send on Passport is refused and the app shows "Approved · uploaded by Meetta".
- Rolled-back DB tests (`REVIEW_DB_TEST=1`, no lasting rows): self-introduction, study-plan, TB with and without a hospital, TOPIK from the review page, one `item-` upload step, a stale dialog across a plan re-confirm, a Request fix on a replaced send (`STALE_ATTEMPT`).
- Everywhere: out-of-scope documents show no pill; stale page → "Someone already did this"; replay writes nothing twice; the app shows the notes in English and Myanmar, light and dark (Expo web and iOS simulator); admin page at 1280 and 375, both themes.

### 36.2 Send for student on complete-on-send steps

Base commits: telent-os `8f7dae7`, meetta-v3 `e2fc6ff` (2026-12-16). Docs, SQL (applied 2026-12-16) and the template revision 9 draft approved by the user 2026-12-16.

**Steps** (the six protected upload steps with `completion: submission`; staff-added uploads are always review):

| Step key | Where staff send | Student send's effects (kept) |
|---|---|---|
| `topik:register` | TOPIK page, Register / Change session dialog: optional "Registration slip" file (Q2) | `topik_registration {sessionId, submissionId}`; Test opens on the session date |
| `tuition-receipt` | Application card, tuition row | step completed; unblocks Record certificate (`RECEIPT_MISSING`); the visa `tuition` paper reuses it |
| `embassy-submit` | Visa card, hand-in row | step completed; Visa result opens; any attempt locks the embassy appointment (`LOCKED_AFTER_HAND_IN`); the app's "Handed in" date is the send time |
| `book-flight` | Arrival card, ticket row | step completed; Before the flight opens; visa result changes locked (`LOCKED_AFTER_ARRIVAL`); flight details stay the separate 12.1 dialog |
| `school-check-in` (dorm contract) | Arrival card, dorm row | step completed; ARC opens |
| `alien-registration` (ARC) | Arrival card, ARC row | step completed; the arrival task completes; the stage moves to Study (`nextStage`, both stage columns) |

**Decisions:**

- Q1 (user): a staff send notifies the student: one notification row and a push, "Meetta sent your {document}"; the app shows "Sent by Meetta" on the step.
- Q2 (user): the TOPIK slip is an optional file in the existing Register / Change session dialog; the 09.4 rules stay (any session, Study marked done); with a slip, a staff attempt is written and the record carries its `submissionId`.
- Q3 (user): the other five get a "Send for student" outline pill on their row while the step is `current`; it opens the 36.1 upload dialog (one modal, frozen ids, one requestId); no review page.
- Q4 (user): live checks run in the area 36 UAT: staff move UAT Student 2 (1286) forward with the area's own tools until these steps open, then send each; it ends at Study (permanent test data).
- Lead (36.1 Q4 "same rule"): a staff send has the student send's effects and file rules (step formats, size, 1–5 files and `minimumFiles`); the attempt stays `submitted` with `submitted_by` = staff and no review (a student send has none); no undo (the student has none); no new fields; the dialog shows the step's guidance lines read-only and stores acknowledgments `[]`; the ARC dialog says the student moves to Study; no `paper_received` chat line (staff did it).

**Data fix first (edge-cases B2, a live bug for students too):** the three arrival upload steps (`book-flight`, `school-check-in`, `alien-registration`) have no `formats` on the master (published revision 8, 2026-12-16) and on 8 of 10 checklist copies (UAT Student 2's included), so `stepRules` allows no file type and every send is refused, the student's too. The 36.2 SQL also gives those copies the 12.1b config (`formats` image+pdf, `maxFileBytes` 10 MB, `minimumFiles` 1, `reviewScope` attempt), guarded like 12.1b; the master gets the same config through a template draft the user publishes in Task templates as revision 9: the template editor has no step-config edit, so (user's choice A, 2026-12-16) `meetta-v3/docs/sql/36.2b-template-arrival-formats-draft.sql` writes the draft (revision 8's tree plus those three configs, nothing else; guarded on an empty or unedited draft), after area 35's UAT. A send step whose rules allow no type hides the pill (test).

**Server (telent-os, backend):**

- `staff-upload-steps.ts`: `staffSendStep(step)`: one of the six (taskKey, stepKey) pairs (`topik`/`topik:register`, `university-application`/`tuition-receipt`, `visa-application`/`embassy-submit`, `arrival`/`book-flight`, `school-check-in`, `alien-registration`), kind upload, completion submission; exactly one row on the active checklist, else `NOT_FOUND` (security N1). `createStaffUpload` accepts `staffUploadStep || staffSendStep`, and stages on a send step only while it is `current` (plus the TOPIK fix path below), else `STEP_NOT_OPEN`; `resolveUploadStep` / `uploadForStudent` keep `staffUploadStep` only, so a send step is never "approved at once" (N2).
- A new Server Action `sendForStudent({ studentId, stepKey: one of the five, expectedStepId, files 1..5, requestId })` (TOPIK goes through Q2): `getStaff` first, journey lock, active student, step `current` else `STEP_NOT_OPEN`, `expectedStepId` mismatch → `STALE`, request replay before the gates ((step, requestId) → same staff and same file set, else `REQUEST_REUSED`, as 36.1 `attemptByRequest`; N3), files owned by this staff member on this step (`lockFiles`), the step's rules; writes the attempt (`submitted`, staff), completes the step, settle + unlock + stage through the shared settle path (`nextStage`, both stage columns), the student notification + push after commit; audit log `send_for_student actor= student= journey= step= attempt=` (ids only). Staff send only on `current` (the student's rule also allows `changes_requested`, which submission steps never reach; N6).
- `topik-sessions.ts` `recordTopikStudent` (security B2): optional `files` (1..5 distinct uuids, strict zod). The slip is allowed when `topik:register` is `current`, or in the fix path (Register completed, Test not completed), re-checked under the lock; `createStaffUpload` on `topik:register` accepts exactly those two states. Order under the journey lock: the 09.4 checks first (`CERTIFICATE_HELD`, `ALREADY_REGISTERED`, `STALE` on `expectedLatestId`, `NOT_YET_OPEN`), then `lockFiles({ journeyId, stepId: register, staffId })` returns every id (else `FILE_NOT_OWNED`), the `topik:register` rules (`uploadFileRules`, `minimumFiles`, else `INVALID`), `insertAttempt` (staff, `submitted`), then the `topik_registration` record with `submissionId` = only that attempt's id (never input). Replay compares the records and, with files, the attempt's file set and `submitted_by` (else `REQUEST_REUSED`). Log adds `attempt=` when a slip is written (N5).
- The rows' reads (`application-steps.ts`, `visa-case.ts`, `arrival-case.ts`) give each of the five its `stepId` and status for the pill.
- Notification (security B1): new student event code `staff_sent`; SQL `meetta-v3/docs/sql/36.2-staff-sent-notification.sql` widens `notifications_event_code` (guarded on the live 27.2 definition), applied by hand with the user's approval before the build. Row: audience student, actor = the staff id (active staff, active student: `notifications_actor`, writer trigger), payload `{ taskId, stepId, submissionId, title }` only (ids and title, no staff name or note), target `{ kind: 'task', id: taskId, stageKey, stepKey }`, `dedupe_key = 'staff-sent-' || submissionId`; push text in telent-os `student-push-text.ts` ("Meetta sent your {title}") and meetta-v3 `notification-text.ts`. A replay re-pushes only the stored row (`storedForPush`), never a second insert. A TOPIK register sends `staff_sent` only with a slip (no slip: nothing, as 09.4).

- Not reused from 36.1 (edge-cases N5): `tx.write` (it always inserts a review) and `readUploadTarget().waiting` / the `uploadForStudent` gates (attempts on these steps stay `submitted`, so they would read as a waiting send). 36.2 writes the attempt, the step status, settle and stage without a review.
- TOPIK (edge-cases B3): `recordTopikStudent` also takes `expectedStepId` (the Register step id; mismatch → `STALE`); a call without files never replays one with files. The slip window for Change session is Register completed, Test not completed, no certificate held (the 28.2 fix window). Lead (code review N3, 2026-12-16): the first Register also takes a slip when Register is locked only because Study is not done (`topik:study` current), since the staff Register marks Study done in the same write; `registerSlip` and the `createStaffUpload` gate follow the same rule. Write order: the attempt first (no settle), then the record through `recordInTx` with `submissionId` (the record completes Register). The TOPIK calendar's Record student dialog stays without a slip. Change session without a slip over her slip shows the app's "added by Meetta" card; her slip stays in the admin history (intended).

**Screens (telent-os, ux + ui):** the five row pills (the tuition pill sits in the tuition row's buttons whenever `tuition-receipt` is current, also before an invoice exists; edge-cases N8), (`application-rows.ts`, `visa-card-rows.ts`, `arrival-card-rows.ts` and their cards), `UploadDialog` kind `send` (title "Send {document} for {student}", guidance lines read-only, ARC line), the TOPIK Register / Change session dialog's optional slip field. Dictionary keys under `sendForStudent.*`.

**App (meetta-v3, backend + ux):** see the mobile doc 36.2.

**Status table:**

| State | Row pill | Write |
|---|---|---|
| step `current` | shown | sent, step completed |
| locked, completed | hidden | `STEP_NOT_OPEN` |
| the student sent first while the dialog was open | – | `STEP_NOT_OPEN`, "Someone already did this" + refetch |
| plan re-confirmed while open | – | `STALE` |
| replay (same requestId) | – | the first result, nothing written twice |
| deactivated student | hidden | `READ_ONLY` |
| another staff member sent first | – | `STEP_NOT_OPEN`, conflict toast |
| a file not this staff member's upload on this step | – | `FILE_NOT_OWNED` |
| wrong type, count or size | – | `INVALID` |
| same requestId, other files | – | `REQUEST_REUSED` |
| lock timeout | – | `STALE` |
| TOPIK: Register current, with or without a slip | Register | registered; with a slip also the staff attempt + `staff_sent` |
| TOPIK: Change session with a slip (fix window) | Change session | session replaced, slip attempt written |
| TOPIK: Change session after the test is done / certificate held | – | `ALREADY_REGISTERED` / `CERTIFICATE_HELD` |
| TOPIK: the student registered while the dialog was open | – | `STALE` (`expectedLatestId`) |
| TOPIK: a retake reopened Register | Register | the old cycle's attempts are ignored |
| TOPIK: a past session with a level and a slip | Register | Register, Test and Score written |

**Acceptance:** rolled-back DB tests (`REVIEW_DB_TEST=1`) for each of the five sends (effects, notification row read back through meetta-v3 `listSql` for that student only, unlock, ARC stage move with both columns, a staff hand-in then `visa_appointment` refused `LOCKED_AFTER_HAND_IN`), `uploadForStudent` `NOT_FOUND` for `item-tuition-receipt` / `item-embassy-submit`, `createStaffUpload` `STEP_NOT_OPEN` on a submitted send step, the TOPIK register with and without a slip (another staff member's file, a student draft or a file on another step → `FILE_NOT_OWNED`, no rows; a slip in the fix path; a replay with a different file set → `REQUEST_REUSED`; `details.submissionId` is a staff attempt on the same `topik:register`), every status-table row; in the area UAT on UAT Student 2 (edge-cases B4: reachable only after 36.3 and 36.4, which give staff the Legalized and Visa papers uploads, the TB hospital and the step confirms; fallback if they slip: the student does those steps with `UAT_STUDENT_2_SESSION`). Before the ARC send every earlier required task must be done or skipped, or the stage stays put (the shared `currentStageOf` rule; edge-cases code review): on 1286 that adds Application form, Passport copy and Photo ×2 (36.1 uploads) and Bank balance (28 staff entries, or Skip for now). Route: application records (sent, interview, Accepted, invoice) → tuition receipt (36.2) → certificate; visa number and appointment → TB → Visa papers → embassy receipt (36.2) → visa Issued → ticket, dorm contract, ARC (36.2) → Study. TOPIK: Register on a past session with no slip, then Change session to the other past session with a slip, then Enter result at or above target, then the certificate through 36.1. Each step sent by staff, the app shows "Sent by Meetta" and the push arrives, English and Myanmar, light and dark, Expo web and the iOS simulator; admin rows at 1280 and 375, both themes.

### 36.3 Staff upload on per-paper steps

Base commits: telent-os `112b5b4`, meetta-v3 `a8aa724` (2026-12-16); the build was finished 2026-12-17 on telent-os `9b3d0d4`, meetta-v3 `6e99f10`. No SQL (security: the existing constraints cover it). Docs review 2026-12-16: security 2 blocking + 6, edge-cases 5 blocking + 6, all folded in below. Docs approved by the user 2026-12-16.

**Steps:** the four Legalized stages (`legalized-papers:stage-originals`, `stage-notary`, `stage-mofa`, `stage-embassy`; 10 papers each, `employment-letter` optional; the three NRC papers have `slots: [front, back]` on all four stages) and `visa-papers` (11 papers, no slots; reuse and the bank freshness rule). Also the Bank balance review page (36.1 deferred it here): its header gets the existing 28.3 upload (same dialog and server path as the Bank detail page).

**Decisions:**

- Q1 (user, 2026-12-16, "A, no upload"): staff upload one paper at a time, approved at once (36.1 Q1). A paper that is Checking gets no upload: staff decide the student's send first and may upload once it needs a fix. 36.3 never replaces a student send.
- Lead (36.1 Q4 "same rule"), each paper as the student sees it:
  - **Legalized:** the stage is `current`, `submitted` or `changes_requested` (previous stage completed); the paper's status is the shared `paperStatus` (`shared/evidence/stage-status.ts`; Checking while any submitted attempt holds it, also after a Fix was decided on a still-open send: security N2, edge-cases B3), not the staff `paperStatusOf`; upload on To do or Fix needed.
  - **Visa:** the student's rule (security B2, edge-cases B1): the step is `current` or `changes_requested` with no `submitted` attempt, else `STEP_NOT_OPEN` (a waiting student batch blocks staff uploads on every Visa paper). The paper's status is the derived one (`deriveVisa` with step completion, More documents, freshness and reuse; security N1, edge-cases B3): upload on To do or Fix needed, so a paper flagged by More documents (reused or approved before) and a stale approved or reused bank paper (renewal) both get it; `PAPER_REUSED` only when the derived paper has `reusedFrom`.
  - Files: a slot paper takes exactly two files, one `front` and one `back`; other papers 1–3 files with `side: null` (a side on a non-slot paper → `INVALID`); the step's `formats` / `maxFileBytes` (cap 25 MB). Optional papers can be uploaded like required ones.
  - **Visa bank issue date** (security B1, edge-cases B2): the same checks, in the same order and codes, as staff Approve today, through one shared helper (e.g. `visaBankIssueDate(today, anchor, issuedOn)`) used by Approve and the upload: missing → `ISSUE_DATE_REQUIRED`; outside `issueDateWindow` (future, or more than a year back) → `ISSUE_DATE_INVALID`; not `bankFresh` against the anchor (embassy date or More documents request) → `EVIDENCE_TOO_OLD`. With no anchor yet the bank paper can't be uploaded (as with Approve): the `upload` block says why. The date is written to `evidence_files.issued_on` on that paper's staff files after `insertAttempt` (the derivation reads it there; the `evidence_files_fixed` trigger allows it only on a sent file). `issuedOn` on any other paper → `INVALID`.
- Lead: the upload sits on the paper's decision panel on the review page (outline pill "Upload for student", as the 36.1 header pill); the dialog is the 36.1 `UploadDialog` (kind `paper`): the paper name, a Front and a Back field for a slot paper, else `FileSlots` 1–3, and the issue date field (with its window) for the Visa bank paper. One modal, ids frozen at open, one requestId per open.
- Lead: the student gets what 36.1 sends for a staff upload (`review_approved` notification, `paper_approved` chat line), no `paper_received` line; the app shows "Approved · uploaded by Meetta" (mobile doc 36.3).

**Server (telent-os, backend):**

- `uploadPaperForStudent({ studentId, documentId: 'legalized-papers' | 'visa-papers', stepKey, paperId, expectedStepId, files: [{ id, side: 'front' | 'back' | null }] 1..3, issuedOn?, requestId })`, strict zod: `getStaff` first. Server-side step resolution (security N5): `stepKey` in `reviewDocuments[documentId].stepKeys`, the row has that task key, kind upload, paper scope, exactly one row on the active checklist, else `NOT_FOUND`. Under the journey lock: active student (`READ_ONLY`); `expectedStepId` mismatch → `STALE`; replay by (step, requestId) before the gates, identity = staff + paper + files with sides (`fileId:paperId:side`, security N4) else `REQUEST_REUSED`; the open rule above (`STEP_NOT_OPEN`); the paper on the step (`NOT_FOUND`); the paper status (`PAPER_CHECKING`, `PAPER_ALREADY_APPROVED`, `PAPER_REUSED`); `lockFiles` (`FILE_NOT_OWNED`); sides and counts (`INVALID`); the Visa bank date.
- Writes: one attempt (`submitted_by` staff, acknowledgments `[]`), `submission_papers` / `submission_file_paper` with `side`, the issue date on the files (Visa bank), one approved review for that paper; then the step status from the shared rules: Legalized `legalizedStage` (completes only when every required paper is Approved and no paper, optional ones included, is Checking; then the next stage unlocks), Visa through `deriveVisa` with this attempt's issue date patched in (as `visaClose`), completing only when every required paper derives Approved, reused included; settle, unlock and stage through the shared path (`nextStage`, both columns). Audit log ids only.
- Reuse from 28.3 / 36.1: the transaction shell, `lockFiles`, `insertAttempt` (gains `side`), the replay check (gains `side`), `approvedLines`. Not reused: `uploadPapers` / `PAPER_MISSING`, always completing the step, "newest waiting send", `replace()`.
- Staging (security N3; 36.3 review: staging on Visa deliberately does not read a waiting student send, since `uploadPaperForStudent` refuses it with `STEP_NOT_OPEN` under the lock and the 24 h cleanup removes an unattached file): a separate predicate `staffPaperUploadStep` lets `createStaffUpload` stage files on the five steps under the same open rule; `staffUploadStep`, `UPLOAD_DOCUMENTS` and the 36.1 `uploadForStudent` path stay unchanged, so `resolveUploadStep` returns null and `uploadForStudent({documentId})` `NOT_FOUND` for `legalized-papers`, `visa-papers` and `item-legalized-papers:stage-*`.
- Read: each paper on the review read gets `upload: { stepId, paperId, slots, minFiles, maxFiles, formats, maxFileBytes, issueDate: { min, max, anchor } | null } | null` (null when the paper or step isn't open by the rules above, the student is read-only, or the bank paper has no anchor yet; edge-cases N3).
- Carried N-c (36.1 code review): `evidence-review-tx.ts` `paperReviews` adds `AND NOT ${REPLACEMENT_REVIEW}` (as `reviewAt`); `reviewCount` and the sequence count stay full (unique `(submission_id, sequence)`); `closeLines` is unaffected. Rolled-back DB test on `bank-balance:upload` (the only paper step with replacement reviews): the staff member who uploaded sends Request fix on the replaced send with `expectedPaperCount: 0` → `STALE_ATTEMPT`, no write.

**Screens (telent-os, ux + ui):** the pill on `PaperDecisionPanel` (Legalized and Visa) when `upload` is set; `UploadDialog` kind `paper` (Front/Back, issue date with its window); conflicts (`PAPER_CHECKING`, `PAPER_ALREADY_APPROVED`, `STALE`, `STEP_NOT_OPEN`, `NOT_FOUND`) toast "Someone already did this" + refetch + close; the Bank balance review page header pill opening the 28.3 bank upload. Dictionary keys under `paperUpload.*`.

**App (meetta-v3, ux):** see the mobile doc 36.3.

**Status table:**

| State | Pill | Write |
|---|---|---|
| Legalized paper To do or Fix needed, stage open | shown | approved at once |
| Visa paper To do or Fix needed, step `current` / `changes_requested`, no waiting send | shown | approved at once |
| paper Checking (in a submitted student send, also one already decided Fix while the send is open) | hidden | `PAPER_CHECKING` |
| paper Approved | hidden | `PAPER_ALREADY_APPROVED` |
| Visa paper reused (derived `reusedFrom`) | hidden | `PAPER_REUSED` |
| Visa paper flagged by More documents (also reused or approved before) | shown | approved |
| Visa bank approved or reused but stale | shown | approved with a fresh date |
| Visa step `submitted` (student batch waiting) | hidden on every paper | `STEP_NOT_OPEN` |
| Legalized stage locked / Visa step locked or completed | hidden | `STEP_NOT_OPEN` |
| Visa bank: no anchor yet | hidden (reason shown) | `EVIDENCE_TOO_OLD` |
| Visa bank: no date / future or over a year / older than the freshness rule | – | `ISSUE_DATE_REQUIRED` / `ISSUE_DATE_INVALID` / `EVIDENCE_TOO_OLD` |
| `issuedOn` on another paper | – | `INVALID` |
| the student sent this paper while the dialog was open | – | Legalized `PAPER_CHECKING`; Visa `STEP_NOT_OPEN` (the open rule runs first); same conflict toast + refetch |
| another staff member uploaded it first | – | `PAPER_ALREADY_APPROVED`, conflict toast + refetch |
| the student sends a paper staff approved first | – | the student gets `PAPER_ALREADY_APPROVED`; the app refetches and drops it from the send |
| plan re-confirmed while open | – | `STALE` (step kept) or `NOT_FOUND` (step gone): conflict toast + refetch |
| replay (same requestId) | – | the first result, nothing written twice (a replay after a plan re-confirm answers `STALE`) |
| same requestId, other files, sides or paper | – | `REQUEST_REUSED` |
| slot paper missing a side, two on one side, side on a non-slot paper, more than 3 files | – | `INVALID` |
| last To do required paper of a Legalized stage, nothing Checking | – | stage completed, next stage unlocks |
| last To do required paper, another paper Checking | – | stage `submitted`, no unlock; completes when that paper is decided |
| last Visa paper (reused ones derive Approved) | – | step completed |
| after staff uploads, the student's next Visa send | – | every required paper still To do or Fix needed, without the staff-approved ones |
| deactivated student | hidden | `READ_ONLY` |
| lock timeout | – | `STALE` |

**Acceptance:** rolled-back DB tests (`REVIEW_DB_TEST=1`): a slot paper with front and back on a Legalized stage (sides stored, review approved, stage stays current with other papers To do); the last required paper completes the stage and unlocks the next; the last To do paper with another Checking leaves the stage `submitted`; a Checking paper, also one decided Fix on an open send → `PAPER_CHECKING`, no rows; Visa: a waiting student send → `STEP_NOT_OPEN`, no rows; a reused paper → `PAPER_REUSED`; a More documents paper uploadable; a stale bank renewal; the bank date cases (future → `ISSUE_DATE_INVALID`, no anchor and stale → `EVIDENCE_TOO_OLD`, fresh → approved with `issued_on` on the files, derived Approved), `issuedOn` on another paper → `INVALID`; the last Visa paper completes the step; replay, front/back swapped → `REQUEST_REUSED`; `FILE_NOT_OWNED`; the N-c test. Unit tests: zod (4 files → `INVALID`), step resolution (a `stepKey` from the other document → `NOT_FOUND`), the `upload` block, `resolveUploadStep` null and `uploadForStudent` `NOT_FOUND` for the paper documents.

Live (area UAT on UAT Student 2, edge-cases N6): Legalized is reachable now (Originals completed, Notary current with `birth-certificate` Checking from the student's send: decide it, or check the "another paper Checking" row live; MOFA and Embassy follow). Visa papers open after Documents, Application, `visa-number` and `tb-test` (36.1/36.2 tools, area 28, staff records, the TB hospital via 36.4); there all 9 reusable papers derive reused, so the uploadable ones are `form` and `bank-statement` (plus `bank` if stale). For the bank freshness check record the `visa_appointment` before any `embassy-submit`, with an embassy date within 30 days of the UAT day. The app shows "Approved · uploaded by Meetta" per staff paper.

### 36.4 Staff confirms and choices

Base commits: telent-os `a1c2a09`, meetta-v3 `8bbef80` (2026-12-17, after 36.3). Docs approved by the user 2026-12-17; SQL approved and applied 2026-12-17 (live dry run 15/15 rolled back; it starts from the live trigger, which had the topik branch the 35.4 file lacks). Grill 2026-12-17 (4 questions). SQL `meetta-v3/docs/sql/36.4-staff-confirms-choices.sql` (draft; the user approves the final text).

**Steps** (staff do what the student does on the same step, with the student's rules):

| Step key | Staff action | Student action it mirrors (`meetta-v3/server/steps/actions.ts`) | Record written |
|---|---|---|---|
| `visa-papers` | Finish papers for student | `finish-papers`: step `current`/`changes_requested`, no waiting send, every required paper derives Approved (reuse included) else `REQUIRED_PAPERS_MISSING` | `step_confirmed`, step completed |
| `before-flight` | Confirm for student | `confirm`: step `current` | `step_confirmed`, step completed |
| `confirm-arrival` | Confirm for student | `confirm`: step `current` | `step_confirmed`, step completed |
| `tb-test` | Choose hospital for student | `choose-hospital`: step `current`/`changes_requested`, no waiting send, `hospitalId` in the step config's `acceptedHospitals` else `INVALID` | `tb_hospital {hospitalId}`; no status change |
| staff-added `confirmation` step (actor student, manual completion) | Mark done for student | `confirm` (35.4 findRow) | `item_done` outcome `done`; step completed |

**Decisions (user, grill 2026-12-17):**

- Q1: same rules as the student, no override. Visa papers finishes only when every required paper is Approved.
- Q2: lead decides the screens: an outline pill on the checklist row opening a small confirm dialog; the hospital action is a picker dialog listing the step's accepted hospitals.
- Q3: the student is notified: one notification row and a push per staff confirm or choice (new student event code `staff_confirmed`).
- Q4: the student can change a hospital Meetta chose until the certificate is sent (the student's own rule; staff and student act the same).
- Lead: no undo for the four built-in steps (the student has none; a staff-added step keeps 35.4 Undo done). A staff confirm is permanent test data on UAT Student 2 (1286), as in 36.1.
- Lead: correction of the grill note "staff-added Mark done is already built": 35.4 gave staff Mark done on appointment and milestone steps only; on a confirmation step staff had Undo done only. 36.4 adds Mark done on a staff-added confirmation step (SQL point 1c, `itemRecordAllowed`).

**Server (telent-os, backend):**

- `shared/steps/record-kinds.ts` (mirrored with meetta-v3): new `STAFF_STEP_CONFIRM` list `['visa-papers', 'before-flight', 'confirm-arrival']`; `STAFF_CONFIRM_STEPS` (the Bank list, used by the `confirmBankStep` zod enum) stays exactly as is; `tb_hospital` is allowed for staff on `tb-test`; `itemRecordAllowed` allows `done` on a `confirmation` step. Both mirrored copies and their tests change together.
- Dedicated Server Actions (security B3), not `recordStepOutcome` / `recordInTx` generic kinds: `confirmForStudent({ studentId, stepId, requestId, expectedLatestId })` for `visa-papers`, `before-flight`, `confirm-arrival` (the kind and step key are fixed on the server: the step's key decides, the client sends no kind) and `chooseHospitalForStudent({ studentId, stepId, hospitalId, requestId, expectedLatestId })`. Strict zod input, `studentId` required, `staffNote` hard-coded null and `fileIds` empty (a `staffNote` in the input is `INVALID`). `getStaff` first, journey lock, active student (`STUDENT_DEACTIVATED`), `tb_hospital` joins `SHARED_KINDS` through its own flag, never `GENERIC_SHARED`; `STAFF_CONFIRM_STEPS` stays Bank-only for `confirmBankStep`, and `recordStepOutcome` keeps refusing `step_confirmed` and `tb_hospital` (tests).
- Pattern: the 28.2 `confirmBankStep` path in `long-term-entries.ts` (`act` → `stepsOf` → `replay` → status gate → `write`), with its own error mapping (a deactivated student is `STUDENT_DEACTIVATED`). Exact shared changes (mirrored in both repos, tests with them): `tb_hospital` joins `SHARED_KINDS` (own flag, not `GENERIC_SHARED`); `recordInTx` line 370 accepts `STAFF_CONFIRM_STEPS ∪ STAFF_STEP_CONFIRM` only for these actions; `StepRecordTx` gains an open-attempt read (a `submitted` attempt) and `tx.step()` returns `actor` and `completion`.
- Explicit gates under the lock (the generic "open" check only means "not locked", so a completed step must be refused here, edge-cases B2): `before-flight` and `confirm-arrival` need status `current`; `visa-papers` and `tb-test` need `current` or `changes_requested` and no open attempt (else `STEP_NOT_OPEN`); `expectedLatestId` stale check, checked first, so every "someone did it first" case is `STALE` (the page reads `latestRecordId` per kind: `step_confirmed` for the three confirms, `tb_hospital` for TB, newest record of any kind for the staff-added step; no earlier record → `null`); replay by `requestId` (same writer, kind, outcome, details; else `REQUEST_REUSED`); `visa-papers`: every required paper derives Approved from the same `visa-papers.ts` rules as the Visa card (else `REQUIRED_PAPERS_MISSING`); `tb-test`: `hospitalId` in `acceptedHospitals` (else `INVALID`).
- Staff Mark done on a staff-added confirmation step: `markItemDone` takes `doneOn`; the confirm dialog has no date, so the server writes Yangon today (the student's own Mark done has no date either). Scope is student-actor, manual-completion steps, as the student's rule; a staff-added confirmation step with actor `staff` gets no new action here (open question to the user, default: out of scope). **As built:** the generic `markItemDone` keeps refusing done on a confirmation step, so telent-os `step-records-items.db.test.ts:113` and `topik-sessions.test.ts:609` are unchanged; the staff write is the dedicated `markItemDoneForStudent` (audit name `mark_done_for_student`), and the open-attempt read sits in `ConfirmTx`, not `StepRecordTx`. Changed tests: both `record-kinds.test.ts` and meetta-v3 `server/steps/items.db.test.ts`. The staff Mark done on a staff-added confirmation step goes through `markItemDoneForStudent` with a new check: step kind `confirmation`, actor `student`, completion `manual` (the student's own `findRow` rule); the trigger enforces the same actor and completion test, and `itemRecordAllowed` and `StepOnJourney` (which selects `actor` and `completion`) match it.
- One `staff_confirmed` notification row per write, inserted inside the transaction (`ON CONFLICT DO NOTHING`, as 36.2), the push after the commit; a replay re-pushes the stored row and never inserts a second one; a step with no title skips the notification and logs the ids (the 36.2 rule). Row: (audience student, actor = staff id, payload `{ taskId, stepId, title }` (the `notifications_payload_keys` CHECK has no `recordId`; the hospital variant reads `target.stepKey = 'tb-test'`), target `{ kind: 'task', id: taskId, stageKey, stepKey }`, `dedupe_key = 'staff-confirmed-' || recordId`) and a push; text in `student-push-text.ts` ("Meetta confirmed your {title}", hospital variant "Meetta chose your hospital for {title}"). The unique `notifications_dedupe` constraint is the backstop.
- Audit log entries `confirm_for_student` / `choose_hospital_for_student` with ids only (as 36.2).
- The reads (`visa-case.ts`, `arrival-case.ts`, `student-checklist.ts`) give each row its `stepId`, status, `latestRecordId` (for `expectedLatestId`), and for `tb-test` the accepted hospitals and the chosen one; `visa-papers` gives whether every required paper is Approved (the pill is disabled with the reason otherwise).

**Screens (telent-os, ux + ui):** pill "Confirm for student" on Before flight and Confirm arrival rows (arrival card), "Finish papers for student" on the Visa papers row (visa card), "Choose hospital for student" on the TB row (visa card; reuses the app-side wording of the student's picker), "Mark done for student" next to Undo done on a staff-added confirmation step. One `requestId` per dialog open (replay is per step). The Confirm arrival dialog warns that the confirm date sets the student's ARC deadline and blocks their flight-details edits; after any arrival confirm a visa result change is refused `LOCKED_AFTER_ARRIVAL`. Each opens `ConfirmForStudentDialog` (title "{action} for {student}", one line saying what the student's app will show, Cancel / Confirm) or the hospital dialog (radio list of accepted hospitals, the current choice preselected). Dictionary keys under `confirmForStudent.*` (en, my). 1280 and 375 px, both themes.

**Status table (the row pill, per step status):**

| State | Pill | Write |
|---|---|---|
| step `current` (confirms) | shown | confirmed, step completed |
| `visa-papers` / `tb-test` `changes_requested`, no waiting send | shown | as the student |
| `visa-papers` with a required paper not Approved | shown disabled, "Papers still to approve" | `REQUIRED_PAPERS_MISSING` |
| `visa-papers` / `tb-test` with a waiting send | hidden | `STEP_NOT_OPEN` |
| step locked or completed | hidden (Undo done only on staff-added steps) | `STEP_NOT_OPEN` |
| the student or another staff member confirmed first while the dialog was open | – | `STALE` (checked before the status), "Someone already did this" + refetch |
| `visa-papers` went back to More documents and recomputed `completed` with no record | hidden | `STEP_NOT_OPEN` (explicit status gate) |
| `tb-test` hospital not in `acceptedHospitals` | – | `INVALID`; a plan re-confirm that changes the list gives `STALE` first; a current hospital no longer in the list is not preselected |
| `tb-test` same hospital as the latest record | – | no write and no notification, the existing record returned |
| `tb-test` the student chose in the meantime (`expectedLatestId` differs) | – | `STALE` |
| replay (same requestId) | – | the first result, one notification |
| same requestId, other details | – | `REQUEST_REUSED` |
| plan re-confirmed while open | – | `STALE` |
| deactivated student | hidden | `STUDENT_DEACTIVATED` |
| a later visa result change locks the arrival confirms | hidden | `STEP_NOT_OPEN` |

**Acceptance:** rolled-back DB tests (`REVIEW_DB_TEST=1`): each of the five writes (record, status, unlock of the next step, notification row read back through meetta-v3 `listSql` for that student only), the trigger refuses staff `step_confirmed` on any other step and `tb_hospital` off `tb-test`, a student still cannot write `item_done`, replay and `REQUEST_REUSED`, the papers rule with one paper short, a hospital outside the list, a concurrent student write under the journey lock (held transaction) returns `STALE` with no second row, and a completed step returns `STEP_NOT_OPEN` with no second row and no notification; both stage columns asserted after `confirm-arrival` (as 36.2); `recordStepOutcome` still refuses `step_confirmed` and `tb_hospital`. Live loop in the area UAT on UAT Student 2: TB hospital chosen by staff then changed by the student before the certificate; Visa papers finished by staff once the papers are Approved; Before flight and Confirm arrival confirmed by staff; the app shows "by Meetta" notes and the pushes open the steps, English and Myanmar, light and dark, Expo web and the iOS simulator; admin rows at 1280 and 375, both themes.

## Links

- 28.3 staff uploads: [28](28-long-term-tasks.md); 35.4 staff-added steps: [35](35-template-stages.md).

### 36.5 Bookings and plan

Base commits: telent-os `2ea280b`, meetta-v3 `c9c0710` (2026-12-17, after 36.4). Grill 2026-12-17 (5 questions). SQL `meetta-v3/docs/sql/36.5-staff-bookings-and-plan.sql` (draft; the user approves the final text).

**Decisions (grill 2026-12-17):**

- Q1: staff cancel any open booking (`scheduled` or `delayed`) of any purpose at any time, also inside the student's 2-hour cutoff. A started booking is still open until staff Complete or No-show it; a `completed`, `cancelled` or `no_show` booking is `NOT_CANCELLABLE`.
- Q2: staff book interview practice under the student's slot rules (the same checks as `practiceBookQuery`: hourly grid 09:00–20:00 Yangon, today to today + 4, 2 hours ahead, no active block, the one-open-booking indexes) and under the student's step rule (`school-interview` current, no `practice_done` record → else `PRACTICE_DONE`). Move practice is one action in one transaction: cancel the open practice, insert the new one; if the new slot is refused nothing changes. A consultation moves through the existing Reschedule (consultation only), never through this action.
- Q3: the student is told about all three. New student event codes `booking_staff_cancelled` (any cancel by staff) and `booking_staff_practice` (practice booked or moved; a move writes this one row for the new booking, none for the old). Payload `{bookingId, startsAt, mode}` (plus `fromStartsAt` on a move): the existing allowed keys, `notified` always true. Target (edge-cases B1: any `booking` target opens the consultation-call page, which reads consultations only): a consultation cancel targets `{kind:'booking', id}`; a practice cancel, book or move targets the step `{kind:'task', id: the school-interview task id, stageKey:'application', stepKey:'school-interview'}` read from the journey's active checklist (no such step: `{kind:'plan', id: journeyId}`, because the `notifications_target` CHECK refuses a `student` target on a student row; the app opens the plan page for it; as built the stage key is the task's own stage, `COALESCE(stage_key, stage)`). Dedupe keys: `booking-<id lowercased>-staff_cancelled`, `booking-<new booking id lowercased>-staff_practice`. A cancelled consultation also posts the existing `consultation_cancelled` chat event with the staff `actorId` (`chat-events.ts:40` waited for this); practice posts no chat event (as for the student).
- Q4: staff log a plan change request for the student: `route_change_requests.logged_by` (new nullable column, SQL). `requested_by` stays the student; the request is otherwise the student's (same one-pending index, same decline and send-plan flow, `change_requested` staff notification is NOT written because staff made it). No notification to the student. The pending-request panel shows "Logged by Meetta". Lead's calls (security N3, edge-cases): the student's app shows the pending request as hers (no new field reaches the app) and it blocks her own request and the plan Confirm (`CHANGE_PENDING`) like any pending one; when staff decline a request with `logged_by` set, no `change_request_declined` row, push or chat card is written for the student (she never made it); Send plan still marks it approved.
- Q5: the lead designs the screens (outline pills and the shared dialogs, as 36.1–36.4).

**Server actions** (strict zod, `getStaff` first, `src/app/(workspace)/students/booking-actions.ts`, logic in `src/lib/server/staff-bookings.ts`; ids are uuids; every statement joins `users u ON u.id = j.student_id AND u.role = 'student' AND u."deactivatedAt" IS NULL` and follows the 16.1 lock order, journeys then users `FOR SHARE`; a lock timeout (55P03) returns `BUSY`, shown as a conflict toast; each logs ids only: `cancel_booking_for_student`, `book_practice_for_student`, `move_practice_for_student`, `log_plan_change_for_student`):

- `cancelBookingForStudent({ studentId, bookingId, expectedStartsAt })` → `{ok:true, booking} | {ok:false, code}`. One guarded UPDATE (`id = bookingId`, the booking's journey is one of that student's, `status IN ('scheduled','delayed')`, `starts_at = expectedStartsAt`); the `booking_staff_cancelled` row is a CTE branch fed from the UPDATE's RETURNING (a refused or lost race writes none). Chat event `consultation_cancelled` for a consultation after commit; push after commit. Codes: UNAUTHORIZED, INVALID, NOT_FOUND (no such booking for that student, never revealing another student's), NOT_CANCELLABLE (already cancelled, completed or no-show), BOOKING_CHANGED (rescheduled or delayed since the page loaded: edge-cases B3, as Record and Reschedule), STUDENT_DEACTIVATED (a deactivated student's started bookings stay for Complete or No-show), BUSY.
- `bookPracticeForStudent({ studentId, mode, date, time })`: journey lock; `school-interview` current else `STEP_NOT_OPEN`; `practice_done` exists → `PRACTICE_DONE`; the practice insert and `openBookingsQuery` mirrored from meetta-v3 `practice.ts`. Replay (edge-cases B2, no request column): the journey's open practice has this mode and start AND this staff member's `booking_staff_practice` row exists for it → ok, `replayed: true`, that row is pushed again; the same open practice without that row (the student's own) or any other open booking → `BOOKING_EXISTS` with `openBooking {id, startsAt, mode, status, purpose}` of the student's own row only (the dialog offers Move for a practice, Reschedule for a consultation). Codes add NOT_FOUND (no active checklist or step), SLOT_TAKEN, SLOT_UNAVAILABLE.
- `movePracticeForStudent({ studentId, bookingId, expectedStartsAt, mode, date, time })`: journey lock; the same step rule as Book (a move inserts a practice); replay first: the old booking is cancelled, the open practice is the new slot and mode, and this staff member's `booking_staff_practice` row with `fromStartsAt` = `expectedStartsAt` exists → ok replayed. Otherwise the booking must be the student's `interview_practice`, `scheduled` or `delayed` (a consultation → `NOT_PRACTICE`; changed start → BOOKING_CHANGED); the new slot equal to the old one (same mode) is `INVALID`, a different mode at the same start is allowed; cancel then insert in one transaction, and when the insert returns nothing (`ON CONFLICT DO NOTHING`) the action throws so the cancel rolls back (a started but still open practice may be moved). One `booking_staff_practice` row for the new booking with `fromStartsAt`.
- `logPlanChangeForStudent({ studentId, category, message, backupOptionKey?, expectedPlanVersion })` → `{ok:true, requestId, replayed} | {ok:false, code}`: `changeRequestQuery` mirrored with `requested_by = studentId`, `logged_by = staff`, the student-role and deactivated joins, no staff notification and no chat event. Replay: a pending row with `logged_by` = this staff, the same version, category, message and backup → ok replayed. Codes: UNAUTHORIZED, INVALID, NOT_FOUND (no active journey), PLAN_NOT_SENT, STALE_PLAN, UNKNOWN_BACKUP, CHANGE_PENDING, STUDENT_DEACTIVATED, BUSY.

"Already changed" codes the UI maps to one toast (refetch, close): NOT_CANCELLABLE, BOOKING_CHANGED, NOT_FOUND (Cancel and Move), BOOKING_EXISTS and SLOT_TAKEN stay inline in the dialog.

**Status table:**

| State | Cancel | Book practice | Move practice | Log change request |
|---|---|---|---|---|
| booking `scheduled`/`delayed` (any time) | cancelled; student told | `BOOKING_EXISTS` if one is open | practice: moved; consultation: `NOT_PRACTICE` | – |
| booking `completed`/`no_show`/`cancelled` | `NOT_CANCELLABLE` | allowed (no open booking) unless `PRACTICE_DONE` | `NOT_FOUND` | – |
| student cancels at the same moment | one UPDATE wins; the loser gets `NOT_CANCELLABLE` | the loser sees `BOOKING_EXISTS`/`SLOT_TAKEN` | `NOT_FOUND` or slot refused | – |
| `school-interview` not current | – | `STEP_NOT_OPEN` | `STEP_NOT_OPEN` | – |
| `practice_done` exists | – | `PRACTICE_DONE` | `PRACTICE_DONE` | – |
| plan not sent or confirmed | – | – | – | `PLAN_NOT_SENT` |
| plan version moved on | – | – | – | `STALE_PLAN` |
| a request is pending | – | – | – | `CHANGE_PENDING` |
| the booking was rescheduled or delayed since the page loaded | `BOOKING_CHANGED` | – | `BOOKING_CHANGED` | – |
| two staff at once | one wins, the other `NOT_CANCELLABLE` | one wins, the other `BOOKING_EXISTS` | one wins, the other `BOOKING_CHANGED` or `NOT_FOUND` | one wins, the other `CHANGE_PENDING` |
| staff Complete or No-show first | `NOT_CANCELLABLE` | – | `NOT_FOUND` | – |
| a retry after success | `NOT_CANCELLABLE` | replay (staff's own row) | replay (staff's own row) | replay |
| the student booked that practice herself | – | `BOOKING_EXISTS` (no replay) | – | – |
| student deactivated | `STUDENT_DEACTIVATED` | same | same | same |

**Files:** telent-os (backend): `src/lib/server/staff-bookings.ts` (+ tests, rolled-back DB test), `booking-actions.ts`, `notifications.ts` (`bookingNotification` and `storedBookingNotification` drop the `purpose = 'consultation'` filter for the two new events only; the existing four keep it), `chat-events.ts`, the plan change panel read (`student-plan.ts`: `loggedBy`; the decline writes no student row for a `logged_by` request). telent-os (ux/ui): the student page booking card (Cancel pill, Book practice and Move dialogs), `PlanChangeRequest.tsx` (Log change request dialog, "Logged by Meetta"), dictionaries `bookingForStudent.*`. meetta-v3 (backend): notification text and routing for the two codes (en/mm/ko, push fixture mirrored), Prisma `RouteChangeRequest.loggedBy`, no new student rule.

**Acceptance:** rolled-back DB tests for every status row (cancel of each purpose and status, inside 2 hours, a student cancel racing a staff cancel in a held transaction, the notification row for that student only, the move rolling back whole when the new slot is taken, `PRACTICE_DONE`, `BOOKING_EXISTS`, change request refusals and the `logged_by` row with no staff notification); the live loop on UAT Student 2 in the area UAT; the student sees the three pushes in English and Myanmar, and tapping each opens the right screen (practice → the Interview step, consultation cancel → the call page); a held-transaction test with a reschedule committing before the cancel (`BOOKING_CHANGED`); the replay cases (the student's own practice is never replayed by staff; a retried move); a lost race writes no notification row; a practice cancel writes exactly one.

**As built (lead):** Cancel and Move detect a change by `starts_at` only (the Record and Reschedule rule), so a booking that was only delayed still cancels. After staff decline a request they logged, the student's plan read still shows it as declined with the note (nothing is pushed); accepted for now, to see in the area UAT. The held-transaction tests prove the journey lock (BUSY); the student-cancel-first and reschedule-first races are tested one after the other in one transaction, not across two committed connections (no committed fixture rows on the live DB). The Move dialog cannot pick the same start in the other mode, because the slots read marks the student's own open practice slot as taken (the server rule allows it); accepted, staff cancel and book instead. Related docs updated 2026-12-17: meetta-v3 03, 05, 10, 19, 27 and `database.md`.

### 36.6 Profile and onboarding

Base commits: telent-os `8e93aca`, meetta-v3 `704b166` (2026-12-17, after 36.5). Grill 2026-12-17 (4 questions). SQL `meetta-v3/docs/sql/36.6-staff-onboarding.sql` (draft; the user approves the final text).

**Decisions (grill 2026-12-17):**

- Q1: staff write the student's onboarding answers and saved universities as one new snapshot (`saveOnboardingForStudent`): all answers, contact and up to 3 saved universities under the student's own validation (a telent-os copy of meetta-v3 `src/features/onboarding/types/submission.ts`, with the code lists of `index.ts` and the grade bands of `grades.ts` it imports; one sync test covers all three files, and the action applies `.strict()` on top so the copy stays verbatim). The history stays append-only. The dialog prefills only from her latest snapshot (`onboarding.latest`: answers, field ids, saved universities with route ids, phone, `contactBy`, passport) and never from staff-only intake data (`student_journeys` phone, `contact_person`, channel, owner, `student_contacts`; security B2), drops saved rows with no route and flags dead pairs, and the picker offers only pairs `checkSavedUniversities` accepts, one route per university (edge-cases N4); legacy `countryCode` null and legacy grades are handled in the form. The snapshot becomes her "latest" (the newest by `created_at, id`; the staff insert uses `clock_timestamp()`, edge-cases N2), changes the plan prefill of a plan not yet sent (a plan draft saved in the browser's localStorage still overrides the prefill; a sent plan is unaffected; the dialog says so) and the staff panel and the app's phone. An empty phone does not clear hers: the server carries forward the latest non-empty phone when the staff input is empty (edge-cases N1: the staff reads and the duplicate check use the latest snapshot's phone). The consent timestamps stay NULL (consent is taken at sign-up, not in onboarding; a staff snapshot never records it). Like the student's save it creates the journey when she has none and never reopens a closed one. What she loses when a staff snapshot is her first: she skips the questionnaire, so she never sees her route results (14.x) or the onboarding consultation entry (edge-cases N3); if she is mid-onboarding on her phone and saves afterwards, hers is the newer row and wins, and the "Filled in by Meetta" label goes away.
- Q2: staff edit a signed-up student's name (1–255, trimmed) and city (1–120, trimmed) under the student's own limits (`updateStudentProfile`); last write wins, as for the student. Her Stream chat name is refreshed through the same upsert the app uses (`chat.ts`). Email, photo and phone stay read-only. Unclaimed students keep `updateUnclaimedStudent` (name and email).
- Q3: no notification for either action (the student sees the change the next time her app loads the profile: the profile query is cached 5 minutes). No notification SQL.
- Q4: `onboarding_submissions.written_by` (new nullable column, SQL) records the staff author; the staff panel shows "Filled in by Meetta" on the latest answers when it is set; no student read selects it.
- Lead calls: both actions apply to signed-up students only (`createdById IS NULL OR claimedAt IS NOT NULL`, the opposite of `updateUnclaimedStudent`'s guard) and not to deactivated ones; an unclaimed student gets `NOT_SIGNED_UP` (filling her onboarding would mark her done before she claims the account). Screens: the lead designs them (outline pills and the shared dialogs, as 36.1–36.5).

**Server actions** (strict zod with no `writtenBy` key: `written_by` always comes from `getStaff().userId`; `getStaff` first; `src/app/(workspace)/students/profile-actions.ts`, logic in `src/lib/server/student-profile.ts`; the journey and users lock order of 36.5 with a 5 s lock timeout → `BUSY`; logs are ids only: `update_profile_for_student student= by=` and `save_onboarding_for_student student= by= submission=|replayed=`, never a name, city, phone or requestId):

- `updateStudentProfile({ studentId, name, city })` → `{ok:true, name, city} | {ok:false, code}`: one UPDATE like the student's (`users.name`, `users.profile = (CASE WHEN jsonb_typeof(profile) = 'object' THEN profile ELSE '{}' END) || {city}`, `updatedAt`), with the whole guard in its WHERE clause (role student, `createdById IS NULL OR claimedAt IS NOT NULL`, `deactivatedAt IS NULL`; `usersLock: "update"`). After commit, `ensureStudentChannel(studentId)` re-reads the name from the database for that student (the student's own save does not refresh Stream; her name otherwise reaches it when her chat opens); a failure is logged by code and never fails the save; past chat messages show the new name, sent pushes keep the old one. Codes: UNAUTHORIZED, INVALID, NOT_FOUND, NOT_SIGNED_UP, STUDENT_DEACTIVATED, BUSY.
- `saveOnboardingForStudent({ studentId, requestId, baseSubmissionId, countryCode, highSchoolGraduationYear, answers, contact, savedUniversities })` → `{ok:true, submissionId, replayed} | {ok:false, code}`: one statement mirroring `createSubmissionQuery`, whose insert selects from `users WHERE id = studentId AND role = 'student' AND ("createdById" IS NULL OR "claimedAt" IS NOT NULL) AND "deactivatedAt" IS NULL` (security B1: the student's statement has no target check of its own), with `written_by = staff`. `baseSubmissionId` is the id of her latest snapshot when the dialog opened (null when she had none): the insert runs only while that is still her latest by `created_at DESC, id DESC`, else `ANSWERS_CHANGED` and nothing is written (edge-cases B1: a save built on an old dialog must not hide answers she finished meanwhile; the dialog reloads and says so). The id is derived from `studentId:requestId` exactly as the student's (`submission-id.ts`); a retry whose existing row has the same content and `written_by` returns ok with `replayed: true` (a fresh-vs-replayed flag comes from the insert's own `RETURNING`, and the concurrent `ON CONFLICT` re-read is mirrored), a retry with different content or another author is `REQUEST_REUSED` (edge-cases B2, as 36.2–36.5). The saved-university check mirrors `checkSavedUniversities` and the field-catalog count check (a missing catalog row maps to a generic failure, never a crash). Codes: UNAUTHORIZED, INVALID (only the field paths and codes, never values or raw zod text), NOT_FOUND, NOT_SIGNED_UP, STUDENT_DEACTIVATED, SAVED_LIMIT, SAVED_DUPLICATE, SAVED_INVALID, ANSWERS_CHANGED, REQUEST_REUSED, BUSY.
- Reads for the dialog and panels (staff-only): `StudentDetail.profile {name, city}`, `signedUp`, `onboarding.latest` (above, with `writtenByStaff: boolean`, never the staff id or name), the picker's valid university/route pairs.

**Status table:**

| State | Update profile | Save onboarding |
|---|---|---|
| signed up, active | ok (last write wins against the student's own edit) | ok (the newer row wins by `created_at, id`) |
| unclaimed (staff-created) | `NOT_SIGNED_UP` | `NOT_SIGNED_UP` |
| deactivated | `STUDENT_DEACTIVATED` | `STUDENT_DEACTIVATED` |
| not a student / other id | `NOT_FOUND` | `NOT_FOUND` |
| no journey yet | n/a | ok; the journey is created |
| closed journey | n/a | ok; never reopened |
| same requestId again, same content | n/a | ok, `replayed: true`, one row |
| same requestId, different content or another author | n/a | `REQUEST_REUSED` |
| she finished onboarding after the dialog opened | n/a | `ANSWERS_CHANGED`, nothing written; the dialog reloads |
| staff snapshot is her first | n/a | she skips the questionnaire (no route results, no onboarding consultation entry) |
| she is mid-onboarding on her phone | n/a | her later save is a second row and wins; the label goes away |
| a staff user's id | `NOT_FOUND` | `NOT_FOUND` |
| a saved pair retired meanwhile | n/a | `SAVED_INVALID` before the write; a pair retired inside the window is dropped silently as for the student |
| the student saves at the same moment | her write may land first or last (profile: last write wins; her open form can overwrite a staff edit) | two rows; the newer by `clock_timestamp()` wins; ties fall to the id |

**Files:** telent-os (backend): `student-profile.ts` (+ tests, rolled-back DB test), `profile-actions.ts`, the onboarding validation copy + sync test, `student-detail.ts` and `types/detail.ts` (new reads), the chat-name upsert reuse. telent-os (ux/ui): edit pill and dialog for name and city and the onboarding dialog on the student detail panel (`StudentDetailPanels.tsx`), "Filled in by Meetta" label, dictionaries `profileForStudent.*` (en and my). meetta-v3 (backend): Prisma `OnboardingSubmission.writtenBy` (plain column) and `omit: { writtenBy: true }` on `getLatestSubmission` (it uses `include`, which selects every column), tests that the student's onboarding and profile reads never carry it, and the stale docs: `00-onboarding.md` (saved schools are written; contact is not always empty), `00-profile.md` (phone, staff edit), `14-recommendations.md` (a staff-made first snapshot skips the results), telent-os `02-students.md` (a staff snapshot creates the journey).

**Acceptance:** rolled-back DB tests (`REVIEW_DB_TEST=1`) for each status row: a staff user's id → NOT_FOUND, an unclaimed id → NOT_SIGNED_UP and a deactivated id → STUDENT_DEACTIVATED, each leaving zero rows in `onboarding_submissions`, `field_submissions`, `university_submissions` and `student_journeys`; a snapshot with `written_by`, field rows and up to 3 university rows; replay and `REQUEST_REUSED`; `ANSWERS_CHANGED` (a student row inserted after the base, no staff row); an empty phone carrying forward; the journey created for a student with none and a closed one not reopened; a held lock → `BUSY`; the student's own latest read after a staff snapshot parses with her schema (no 500) and carries no `written_by`; unit tests: a student with an intake phone and no snapshot gets an empty dialog phone, the sync test over the three validation files, `INVALID` carries paths only. In the area UAT on UAT Student 2: edit name and city (the staff header, the app's header and Edit Profile after a refresh, the chat name after her next chat open); fill in onboarding (the staff panel "Filled in by Meetta", the plan page prefill of an unsent plan, the phone on her Edit Profile after a refresh; the app itself never shows her answers or saved schools); English and Myanmar, light and dark.
