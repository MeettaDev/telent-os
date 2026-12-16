# 36 Staff act for the student (admin)

## Goal

Staff do in the admin what the student does in the app, for that student (user's ask 2026-12-16: "admin can handle all based on what the user can do in the mobile app"). Mobile side: [meetta-v3 36](../../../meetta-v3/docs/features/36-staff-act-for-student.md).

## Current state (2026-12-16)

Staff already act for the student on: consultation booking (`bookCallForStudent`), plan confirm (`confirmForStudent`), every TOPIK and Bank balance step (area 28: entries, reports, uploads of `topik:upload` / `bank-balance:upload`), flight details (`arrival_itinerary`) and account delete. Every other student write has no staff version (gap map 2026-12-16 in the area 36 grill).

## Steps

| Step | Repos | What |
|---|---|---|
| 36.1 | telent-os (docs in both) | Staff upload on review steps with one file set per send (attempt scope): Passport, Photo, Application form, Self-introduction, Study plan, TB certificate, TOPIK certificate (review page too), staff-added upload steps |
| 36.2 | both | "Send for student" on steps that complete on send: Tuition receipt, Embassy receipt, Ticket, Dorm contract, ARC, TOPIK registration slip (own grill) |
| 36.3 | both | Staff upload on per-paper steps: the 4 Legalized stages, Visa papers (sides, one paper per send, stage rules, reuse and freshness; own grill) |
| 36.4 | both, SQL | Staff confirms and choices: Visa papers finish, Before flight, Confirm arrival, Mark done on staff-added confirmation steps, TB hospital (record kinds SQL) |
| 36.5 | both | Bookings and plan: cancel a booking, book or move interview practice, log a plan change request |
| 36.6 | both | Profile and onboarding: a signed-up student's name and city, onboarding answers, saved universities |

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

## Links

- 28.3 staff uploads: [28](28-long-term-tasks.md); 35.4 staff-added steps: [35](35-template-stages.md).
