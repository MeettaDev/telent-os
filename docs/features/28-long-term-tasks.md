# 28 — Long-term tasks: Skip for now, detail pages, staff entries

Admin side. Shared rules, SQL and the app: [meetta-v3 28](../../../meetta-v3/docs/features/28-long-term-tasks.md) (decisions, status rules, dry-run cases live there).

## Goal

Staff open a TOPIK or Bank balance detail page for a student, see everything about that task, enter the student's data for any step, upload the certificate or bank papers for them (approved at once), and mark the task **Skip for now** so University application opens while the task stays open.

## Current state (from code, 2026-12-15)

- Student page, Overview, Documents stage: `StageTasksCard` lists TOPIK and Bank balance under **Long-term** with a progress bar; the whole row links to `/students/[id]/checklist?stage=documents&task=<id>`.
- `LongTermGoalsCard` (09.3, `GET /api/students/[id]/long-term-goals`): TOPIK and Bank sections, Past exams; view-only.
- Staff TOPIK writes exist (09.4, `src/lib/server/topik-sessions.ts`): `recordTopikStudent` (registration, also marks Study done), `recordTopikResult` (test + score). Staff file upload exists for step records (`staff-uploads.ts`), not for attempts.
- The checklist page shows long-term progress under the status (small fix 2026-12-15).

## Steps

Same split as mobile: 28.1 Skip for now · 28.2 detail pages + staff entries · 28.3 staff uploads · 28.4 database clean-up (replaced-by column, staff record-kind restriction; grill and SQL approval first). Base commits: 28.1 telent-os `f0d1ce7`, meetta-v3 `d992b66`; 28.2 telent-os `b00f403`, meetta-v3 `d8fc182`; 28.3 telent-os `0b36924`, meetta-v3 `39dbac3` (2026-12-15).

### 28.1 Skip for now (admin)

#### Where

- **Documents card rows** (`StageTasksCard`): a Long-term row gets a pill **Skip for now** in the action column (same pill as Open review / Remind); skipped → a "Skipped for now" badge next to the status badge and "by {name} · {date}" in the subtitle, pill **Undo skip**. Completed tasks have no pill. When a certificate or papers send also waits, Open review sits beside the Skip / Undo pill (lead call after edge-cases B1: a skipped task always keeps its Undo). The skip dialog's mutation lives in `SkipLongTermDialog.tsx`, not `queries.ts` (lead call).
- **Detail page header** (28.2; until then only the card): the same button and badge.
- **Activity card**: "Skipped TOPIK for now · {name}" / "Undid skip: TOPIK · {name}" from `task_skip_events`.
- Board, List and Today follow the student's stage as today (a skip that moves the stage moves the student to Application).

#### Confirm dialogs (reuse the `MarkCompletedDialog` pattern: title, one line, Cancel / primary)

- Skip: "Skip TOPIK for now?" · "University application can open without it. {name} can still finish TOPIK, and you can undo this." · **Skip for now**.
- Undo: "Undo skip for TOPIK?" · "Anything already open stays open." · **Undo skip**.
- Bank balance: same with "Bank balance".

#### Server (`src/lib/server/long-term-skip.ts`, Server Actions in `src/app/(workspace)/students/long-term-actions.ts`)

- `skipLongTermTask({ studentId, taskId, expectedEventId, requestId })`, `undoLongTermSkip({ … })` (`expectedEventId`: the newest skip event id the screen showed, or null; a mismatch → `STALE`) → `{ ok: true } | { ok: false, error: "UNAUTHORIZED" | "INVALID" | "NOT_FOUND" | "NOT_LONG_TERM" | "COMPLETED" | "ALREADY_SKIPPED" | "NOT_SKIPPED" | "READ_ONLY" | "STALE" | "REQUEST_REUSED" }`. Undo on a completed task → `COMPLETED`.
- Staff session (any active admin or super_admin); the task belongs to the student's active checklist; deactivated student → `READ_ONLY`. In one transaction under the journey lock (the lock every checklist write takes): read the newest event for (journey, key), insert, then `readChecklist` (now with skipped keys) → `unlockAll` → `applyStatusChange` (stage via `laterStage`). Replay by `requestId` returns ok only when action and actor match, else `REQUEST_REUSED`. No active checklist or plan withdrawn → `NOT_FOUND`.
- Checklist read (`student-checklist.ts`): each task gains `skip: { at: string; byName: string } | null` (staff-side only).

#### Files (one editor each)

- backend: `src/lib/server/long-term-skip.ts` + test, `long-term-actions.ts`, `step-records.ts` (`readChecklist` reads skipped keys; `recordInTx` gates on prerequisites only while the task is locked; `visaResultEffect` stage `laterStage(derived, 'visa')`), `evidence-review-tx.ts` (`checklist()` → `readChecklist`), `plan-confirmation.ts` (`copyRows` counts skipped keys as met; confirm stage via `laterStage`), `student-checklist.ts` + test, `student-detail.ts` (Activity rows) and the Activity entry schema, `src/features/students/types/checklist.ts`, the telent-os copy of `src/shared/checklist/status.ts` (byte-identical, written by the meetta-v3 backend).
- ux: `StageTasksCard.tsx` (pill, badge, subtitle), new `SkipLongTermDialog.tsx`, `src/features/students/lib/stage-tasks.ts`, `ActivityCard.tsx` (two new kinds), dictionary keys `detailLayout.stage.skip.*` and the Activity kinds (en, my).
- ui: look of the pill, badge and dialog against the sibling rows; 1280 and 375; dark.

#### Acceptance checks

- [ ] Skip and Undo on 1868 from the card, both dialogs, en and my, light and dark, 1280 and 375.
- [ ] Two tabs: Skip in one, Skip in the other → "Someone already did this", reload shows skipped. A stale tab's Undo after skip → undo → skip elsewhere → `STALE`.
- [ ] `node --test`: permission (no staff → UNAUTHORIZED), not long-term, completed, twice, replay, deactivated student, unlock and stage after skip.
- [ ] Activity lists both rows.

### 28.2 Detail pages and staff entries

#### Pages

- `/students/[studentId]/long-term/topik` and `/students/[studentId]/long-term/bank-balance` (`src/app/(workspace)/students/[studentId]/long-term/[taskKey]/page.tsx`, `requireStaff`, unknown key → 404). In the workspace shell (Students highlighted). Back link "← {student name}", breadcrumbs Students › {name} › {task title}.
- Reached from: the Documents card Long-term rows (replaces the link to the checklist page) and the Long-term goals card's TOPIK / Bank balance section headers (header becomes a link with a chevron).
- Layout (grill mock, Q12): header (task title, "Documents · Long-term · {done} of {total} done", Skip / Undo + badge), the step progress bar (as on the card), then two columns `lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]` like the student page; one column under `lg`.
  - **TOPIK, left:** Steps card (one row per top-level step: status badge, who and when, the action for the current step), Registrations, Scores (the 09.3 lists, moved into components shared with the card). **Right:** Target, Session, Certificate status (Open review / View), Past exams.
  - **Bank, left:** Steps card, Reports (trend, first 5 then Show all, **Add report**, **Remove** on staff-added rows). **Right:** Target, Latest report, Papers status (Open review / View).
- Data: `useStudentChecklist(id, "active")` (steps, skip) + `useLongTermGoals(id)` (records). No new read endpoint; the long-term goals response gains the fields below. Routes and reads take the exact keys `topik` and `bank-balance` only (the skip trigger too).
- Done-by per step: the record that completed it in the current cycle (Study done through a staff registration → that staff; Save completed by a staff report → that staff; after a retake only current-cycle records).

#### Step actions (button only on the current step; done steps show "Done · {by} · {date}")

| Step | Button | Server |
|---|---|---|
| `topik:study` | Mark study done | new `confirmTopikStudy` (`topik_study` `{ state: "done" }`) |
| `topik:register` | Record registration; when registered and the test not taken: Change session | existing `recordTopikStudent` (session picker as on the TOPIK calendar dialog, level empty); a re-registration before the test replaces the current one instead of `ALREADY_REGISTERED`, session only (a level → `INVALID`) (Q16) |
| `topik:study` (no registration yet) | Already has a certificate | new `recordTopikHeld({ level, totalScore? })` (`topik_certificate_held`, as the student's `already-held`: Study current, no registration; Study, Register, Test done, score recorded; below target → refused `BELOW_TARGET`; a wrong level is fixed with Retake) |
| `topik:test` | Mark test taken | new `confirmTopikTest` (`topik_test`) ; opensAt rule as 09.4 |
| `topik:score` | Record score | existing `recordTopikResult` |
| `topik:test` / `:score` / `:upload` after a below-target score or a fix | Retake | new `retakeTopik` (`topik_retake`, as the student's `retake`: Test, Score, Upload lock again, Register current). Allowed from Test `current`; Score `current` with `below_target`; Upload `current` with no attempt or `changes_requested`. Upload `submitted` / `completed` → `LATER_STEP_STARTED` |
| `topik:upload` | Upload certificate | 28.3 |
| `bank-balance:plan` | Confirm plan | new `confirmBankStep` (`step_confirmed`) |
| `bank-balance:save` | Add report (from Plan done until the task completes, as in the app; shown on the Save row even after Save completes; user's ask 2026-12-16) | new `addBankReport({ studentId, amountMmk, owner, requestId })` (Save rule as mobile `runBankReport`) |
| `bank-balance:hold` | Confirm hold | `confirmBankStep` |
| `bank-balance:certificate` / `:upload` | Upload bank papers | 28.3 |

- `removeBankReport({ studentId, reportId })`: matched `WHERE id = $reportId AND journey_id = <the student's active journey>`; staff-added, not removed, not the journey's last report left, and Hold not yet completed (lead call after security review: a removal can't change Hold or parent support after the fact), else `NOT_REMOVABLE`; a retry of the same staff member's removal → ok, someone else's → `STALE`. Retake from Score needs a below-target score in the current cycle (edge-cases B1). Every dialog freezes the ids it sends when it opens (edge-cases B2). Known limit: "done by" on Save may name the other writer when a transaction waited on the journey lock (edge-cases N4).
- Every write: staff session, active checklist (`NOT_FOUND` without one), deactivated student → `READ_ONLY`, journey lock, expected step status checked (`STALE` when it moved), `requestId` replay matched on the writer too (`reported_by` / `recorded_by` = this staff, as `server/steps/records.ts`), so a replay never returns the student's row. Errors map to "Someone already did this" (STALE, already done) or the 09.4 messages.

#### Response additions (`GET /api/students/[id]/long-term-goals`)

```json
{ "bank": { "reports": [{ "id": "…", "amountMmk": 48500000, "owner": "father", "reportedAt": "…",
  "change": null, "lowerThanLast": false, "enteredBy": { "role": "staff", "name": "May Zin" }, "removable": true }] },
  "topik": { "steps": [{ "key": "topik:study", "status": "completed", "doneAt": "…", "doneBy": { "role": "student", "name": null } }] } }
```

Removed reports are left out everywhere, including `review-side.ts` (review page side box, latest two reports) and `plan-confirmation.ts` (`reportMmk`). `bank.steps` mirrors `topik.steps`. Final (2026-12-15): `topik.currentRegistrationId` and `topik.currentScoreId` added (the expected ids for Change session and Record score); `doneBy` may be null on a completed step with no completing record (carried by plan confirmation); actions return `LongTermEntryResult` (`NOT_YET_OPEN` with `opensOn`); an already-removed report → `STALE`.

#### Files (one editor each)

- backend: `src/lib/server/long-term-entries.ts` + test, `step-records.ts` `effectOf` (retake, already-held, `step_confirmed` effects) + tests, `src/shared/steps/record-kinds.ts` (byte-identical copy, written by the meetta-v3 backend), `long-term-goals.ts` + test, `review-side.ts` and `plan-confirmation.ts` (removed-report filter) + tests, `topik-sessions.ts` (shared helpers only), `long-term-actions.ts`, `src/features/students/types/long-term-goals.ts`.
- ux: the page route, `src/features/students/components/long-term/*` (page view, Steps card, dialogs: Add report, Confirm step), `LongTermGoalsCard.tsx` header links, `StageTasksCard.tsx` row link, dictionary keys `longTermPage.*` (en, my).
- ui: layout and look against the student page; 1280, 375, dark.

#### Acceptance checks

- [ ] Both pages open signed in, in the shell, sidebar highlighted, 375 drawer; reached from the card rows and the goals card.
- [ ] Every step action on 1868 end to end; the app shows "Done by / Added by Meetta".
- [ ] Add and remove a staff report; a student report has no Remove.
- [ ] Stale: two tabs confirm the same step → second gets "Someone already did this".
- [ ] `node --test` for each action: permission, stale, replay (incl. a student row with the same `requestId`), wrong student (a report id of another journey), not open, deactivated student.

### 28.3 Staff uploads

- **Upload certificate** (TOPIK, attempt scope) and **Upload bank papers** (Bank, paper scope: only the papers not yet approved — certificate, statement, parent-support when required by the latest not-removed report's owner; a required parent-support missing → `PAPER_MISSING`; the upload writes `task_papers.requirement` / `requirement_reason` as the mobile send does) on the detail page, in a dialog reusing the staff upload field (`StaffFileField`) and the 07/08 file rules of the step (`formats`, `maxFileBytes`).
- Accepted when `topik:upload` / `bank-balance:upload` is `current` or `changes_requested`, or `submitted` with the confirm; otherwise `STEP_NOT_OPEN` ("Someone already did this"). Input carries `requestId` (replay through `submission.request_id`).
- Bank certificate needs **Issue date** in the same dialog (only when the certificate is among the uploaded papers) (09.3 rule: not after today, ≤ 1 year back, Asia/Yangon; `ISSUE_DATE_REQUIRED`, `ISSUE_DATE_INVALID`).
- Server `uploadForStudent` (`src/lib/server/long-term-uploads.ts`): in one transaction under the journey lock: a new `submission` (`submitted_by` staff, next attempt number), its files and papers, approval review rows (per paper for Bank), `issued_on`, then the same completion as an approval on the review page (`approvalCompletesStep`, settle, stage) and the `review_approved` notification.
- **Files:** each file is an `evidence_files` row on this journey and step, `uploaded_by` = the acting staff, `completed_at` set, not in `submission_file` or `step_record_files`, read `FOR UPDATE` (as mobile `sendFilesSql`); any other id → `FILE_NOT_OWNED` (a staff attempt never carries the student's unsent drafts). Insert order as the live triggers need: submission → `submission_file` (+ `submission_file_paper`, `submission_papers`) → reviews → `issued_on` UPDATE. Deactivated student → `READ_ONLY`. Parent-support uses the latest **not removed** report.
- **Student's send waiting** (Q14): the dialog first shows "{name}'s send is waiting for review. Upload anyway? Their send stays in the history." → **Upload anyway**. The server closes the waiting attempt in the same transaction with review rows `changes_requested` on its still-undecided papers only (attempt scope: one row), feedback "Replaced by Meetta's upload.", `notify_student = false`, `checks = {}`; "replaced" is derived: the replacement review and the staff submission are written in one transaction with `reviewed_at` / `submitted_at` left to their `now()` defaults, and an attempt is replaced when its closing review has `status = 'changes_requested'`, `notify_student = false`, feedback exactly "Replaced by Meetta's upload.", `reviewer_id` = the next attempt's `submitted_by` and `reviewed_at` = that attempt's `submitted_at` (an ordinary Fix with notify unticked followed by a later staff upload is not replaced, paper status unchanged: test), so the review page's strict `checks` schema is untouched. Both apps show it as "Replaced by Meetta's upload"; paper status derivation and the 05 carry (`plan-confirmation-papers.ts`) skip replaced reviews. The replacement writes no chat line and no notification row; its staff `evidence_received` notification stays (the review page shows the attempt as replaced). The staff approval writes the usual `paper_approved` chat line and one `review_approved` notification per attempt, pushed as the review page does. Without the confirm the server returns `STUDENT_SEND_WAITING` with the waiting attempt id; the confirm carries `replaceAttemptId`, and anything else waiting (or nothing) under the lock returns `STALE`.
- Review pages: a staff attempt shows "Uploaded by {name} · approved"; Request a new copy / reopen work as today.
- **Lead calls while building (2026-12-15):** `STUDENT_SEND_WAITING` carries `waitingAttemptId`; GET long-term-goals gains `upload { stepId, status, formats, maxFileBytes, waiting, papers }` and the dialog freezes it at open. `staff-uploads.ts` accepts the two upload steps with the step's own types and size. A sent paper of the step that is no longer to upload → `STALE`; a paper id not on the step → `INVALID`; the dialog treats `PAPER_MISSING` as a conflict. `issuedOn` without the certificate → `INVALID` (the dialog sends null). Deadlock (40P01) → `STALE`. `replaced` follows the carry chain (nearest member with reviews), same rule in both apps; each review carries `replacement`, which ReviewHistory, paper status, the plan carry and the inbox file-request rule skip. One file per paper in the staff dialog (a scan is one PDF).

#### Files

- backend: `long-term-uploads.ts` + test, `long-term-actions.ts`, `evidence-review.ts` and `src/features/students/types/review.ts` (`submittedBy` staff → "Uploaded by {name}", replaced flag), `plan-confirmation-papers.ts` (carry skips replaced reviews), `evidence-review-actions.ts` only if its approval path is reused.
- ux: the two upload dialogs, history labels on the review pages, dictionary keys.

#### Acceptance checks

- [ ] Upload TOPIK certificate on 1868 → TOPIK completed both apps; Documents to review count unchanged.
- [ ] Bank papers with issue date → Upload and Certificate completed; `issued_on` on the certificate file only.
- [ ] Waiting student send → confirm → replaced attempt in both histories, no Fix needed notification.
- [ ] Missing issue date, bad file type, too large → refused, nothing written.
- [ ] A file id that is the student's draft, another step's, or already attached → `FILE_NOT_OWNED`; deactivated student → `READ_ONLY`.

### 28.4 Database clean-up (admin)

Spec and SQL: [meetta-v3 28.4](../../../meetta-v3/docs/features/28-long-term-tasks.md#284-database-clean-up). Admin part: `long-term-uploads.ts` `replace()` sets `submission_reviews.replaced_by_submission_id`; `REPLACEMENT_REVIEW` (`plan-confirmation-papers.ts`) reads the column; `evidence-review.ts` `replaced` / `replacement` from it; tests in `long-term-uploads.db.test.ts`, `evidence-review.test.ts` rewritten on the column; `prisma db pull`. No UI change. Base commit telent-os `191e651`.

## Status table (staff side)

| State | Card row | Detail page | Staff can do |
|---|---|---|---|
| Open, not skipped | Long-term, progress, **Skip for now** | Steps, records, current-step action | Act on the current step, Skip |
| Open, skipped | + "Skipped for now" badge, "by · date", **Undo skip** | Same + badge | Same, Undo |
| Completed | Done group | All steps done, no actions | Request a new copy / reopen (07/08) |
| Student send waiting (upload step) | Checking | Upload shows the waiting send and Open review | Review it; or Upload anyway (confirm) |
| Deactivated student | No pills | Read-only | Nothing |
| Completed, newest skip row `skip`, reopened by Request a new copy | Long-term again, badge, Undo skip | Badge | As open + skipped |
| Open, skipped, stage past Documents | The row sits under the Documents stage tab (select it on the stepper) | Same | Same |
| No active checklist / plan withdrawn | No card | 404 | Nothing (`NOT_FOUND`) |

Stale and simultaneous (lead call, edge-cases reviews): every action checks the state it was shown under the journey lock; a moved state returns `STALE` / `ALREADY_*` → toast "Someone already did this" and the page refetches. A student action and a staff action on the same step: whoever commits first wins, the other gets the 09 error (student) or `STALE` (staff).

## Decisions

See [meetta-v3 28, Decisions from grilling](../../../meetta-v3/docs/features/28-long-term-tasks.md#decisions-from-grilling-2026-12-15).

## Links

- [09 TOPIK and bank balance review](09-topik-bank-balance-review.md), [02 Students](02-students.md), [07](07-passport-review.md) / [08](08-photo-legalized-papers-review.md) review pages.
