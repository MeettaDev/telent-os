# 11 — Visa review

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/11-visa.md)

## Goal
Staff enter the student's embassy details, review the TB certificate and the visa papers (per paper; papers already approved earlier show as reused; the bank certificate gets an issue date), see the embassy receipt, and record the visa result so the student moves to Arrival, gets a More documents request, or is told their counselor will call. Built on the 09.0 foundation (`recordStepOutcome`, `step_records`, outcome-aware unlocks) and the 07/08 review page.

## Current state (from code, 2026-12-03)
- No visa screen in the admin. Fixtures only: student `now` key `tb` in `src/features/students/mocks/students-data.ts` / `en.json`; Inbox fixture `inboxWorkspace.incoming.su`; legacy unused keys `visaChecklist`, `visaDocumentSet`, `tbTestAppointment` in `en.json` / `my.json`. (The earlier draft's dashboard "TB result" item and `JourneyProgress.tsx` "Feb 15" are already gone.)
- Review page: `src/app/(workspace)/students/[studentId]/review/[documentId]/page.tsx`; registry `src/features/students/review-documents.ts` (one entry per page: `passport`, `photo-x2`, `application-form` attempt scope; `legalized-papers` paper scope); read and decide in `src/lib/server/evidence-review.ts`, `evidence-review-papers.ts`, `evidence-review-actions.ts`; Legalized UI in `src/features/students/components/legalized/*`.
- Student page: `StudentDetailView.tsx` → `StageTasksCard.tsx` (one row per task, one action pill: Open review / View / Remind placeholder; `reviewDocumentOfTask` maps a task to one page). `src/features/students/lib/stage-tasks.ts` groups a task as **Long-term** when any step is `external_milestone`, so `visa-application` (step `visa-result`) would show under Long-term today (conflict, fixed in 09.0: Long-term is only TOPIK, bank and `goal_check_in`).
- `src/lib/server/checklist-status.ts`: prerequisites by key only today; 09.0 adds outcomes.
- Template (live revision 6; same as revision 1 for this task) and live data: [mobile doc, Current state](../../../meetta-v3/docs/features/11-visa.md#current-state-from-code-2026-12-03). Both live checklists: visa steps `locked`, no attempts.

## Steps

The ordered step list lives in [11-visa.md](../../../meetta-v3/docs/features/11-visa.md#steps). This doc details step 11.2.

### 11.2 Visa review and result

Base commits: meetta-v3 `a9ec810`, telent-os `50376c2` (recorded 2026-12-07; refreshed when 11.2 starts building).

**Builds after 11.1**; tested end to end after 09.3 and 10.2 land (bank papers approved with an issue date, Certificate of Admission recorded). **09.0 builds for this step (spec here):** the registry entries `tb-test`, `visa-papers`, `embassy-receipt` (`decide: false`) and `NOT_REVIEWABLE`; the review page changes (reused rail rows from `shared/visa/reuse.ts`, the close rule with reuse, one `IssueDateDialog` with the freshness check `EVIDENCE_TOO_OLD`, the "Chosen hospital" line, the TB new-copy guard `LATER_STEP_STARTED`); the `recordStepOutcome` Server Action with the `visa_appointment` and `visa_result` effects and guards (`LOCKED_AFTER_HAND_IN`, `LOCKED_AFTER_ARRIVAL`); stage-tasks grouping and the step-based pill; the card slot and the query key `studentKeys.visa`; the `tb` fixture removal. 11.2 edits only the files in its Files list.

**Scope.** All staff (`admin`, `super_admin`) can, on a student with an open Visa task:
1. Add and change the embassy details (`visa_appointment` via `recordStepOutcome`): visa application number, embassy date and time, location.
2. Review the TB certificate on the 07 attempt page (2 checks from the copied guidance).
3. Review the visa papers on the 08 paper page: reused papers listed as "Approved · from <source>" with no decision; uploaded papers Approve / Fix; Approve on the `bank` paper needs its issue date, inside 30 days before the embassy date.
4. View the embassy receipt (read-only attempt page).
5. Record and change the visa result: Issued (issue date), More documents (papers + message), Refused.

**Repos.** `telent-os` only. Rules shared with mobile (reuse, freshness, record schemas) are 09.0's byte-identical modules in `src/shared/`.

**Where it lives (lead call).** A **Visa card** (`VisaCard.tsx`, mounted by 09.0's slot with `{ studentId, stage }`) on the student page Overview, under `StageTasksCard`, shown when the selected stage is Visa and the Visa task is not `locked`. One row per step (title, app status badge, one line of detail, one action). The Visa task row in `StageTasksCard` keeps one pill (09.0's step-based pill) pointing at the first visa step waiting on staff (Open review on a TB or papers attempt `submitted`; else none). Dialogs open from the card.

| Row | Detail line | Action (when) |
| --- | --- | --- |
| Visa notice + Embassy date | "No. {{number}} · {{date}} {{time}} · {{location}}", or "Not added yet" | **Add embassy details** (no record) / **Change** (record exists, `embassy-submit` has no attempt) |
| TB test | Hospital name (from the student) · attempt N | **Open review** (attempt `submitted` or `changes_requested`) / **View** (completed) |
| Visa papers | "{{approved}} of {{total}} approved · {{reused}} reused" | **Open review** (open or flagged) / **View** |
| Hand in at the Embassy | "Handed in {{date}}" | **View receipt** (completed) |
| Visa result | Latest outcome and date, or "Waiting for the Embassy" | **Record result** (step current, no record) / **Change result** (record exists, Arrival has no activity) |

**Review registry (`review-documents.ts`, built in 09.0).** Three new entries on task `visa-application`: `tb-test` (attempt scope, steps `[tb-test]`, name "TB certificate"), `visa-papers` (paper scope, steps `[visa-papers]`, name "Visa papers"), `embassy-receipt` (attempt scope, steps `[embassy-submit]`, `decide: false`). `reviewDocumentOfTask` becomes "by step key" (`reviewDocumentOfStep`); `reviewStepKeys` (the Documents to review tile and `/students?review=waiting`) leaves out `decide: false` entries, so a receipt is never counted as waiting. The decide action refuses a `decide: false` step (`NOT_REVIEWABLE`).

**Embassy details dialog (copies `RescheduleDialog` / `StudentActionDialog` look).** Fields: Visa application no. (required, 1–40, trimmed); Embassy date (date picker, not before today in Asia/Yangon) and Time (required); Location (English) required 1–120; Location (Myanmar) optional. Saves through 09.0's `recordStepOutcome` Server Action `({ stepId, kind: 'visa_appointment', details, requestId, expectedLatestId })`; field rules in `src/features/students/lib/visa-records.ts` (dialog) match 09.0's `details` schema. The first save completes `visa-number` and opens `tb-test`; later saves only add a row. Refused when `embassy-submit` has an attempt (`LOCKED_AFTER_HAND_IN`).

**TB review (07.2 page; built in 09.0).** Header "TB certificate", the student's hospital ("Chosen hospital: Nine Star Polyclinic"), files, the 2 guidance checks OK/Fix, Approve (all OK) / Request fix / Request a new copy (07 rules; a new copy is allowed only while `visa-papers` has no attempt, else `LATER_STEP_STARTED`, lead call — after that the TB paper inside visa papers is the one to send back). Approve completes `tb-test` and opens `visa-papers`.

**Visa papers review (08.3 page, paper mode, one step so no stage switcher; built in 09.0).** Rail: every paper of the step in `order` with its derived status from `src/shared/visa/reuse.ts` (byte copy of mobile): Approved · from <source> (no buttons; link "Open <source> review" to that page when it has one), To do (stale bank shows "Issued {{date}} · too old for {{embassyDate}}"), Checking, Fix needed, Approved. Approve / Fix per paper as 08.3 (no check lines: Fix reasons are Other + message). **Bank paper:** Approve opens 09.0's `IssueDateDialog` (required, not in the future, not more than a year back); the decide writes `evidence_files.issued_on` on every file of that paper in the attempt, in the same transaction; refused with `EVIDENCE_TOO_OLD` when the date is outside the freshness window (30 days before the embassy date; after a More documents record, 30 days before that record's date) (staff use Fix instead). Close rule (08.3 rule 2) reads derived statuses incl. reuse: every required paper Approved → step `completed`, `embassy-submit` opens; any required Fix needed → `changes_requested`; all decided approved but a required paper To do (reuse lost meanwhile) → `current` (lead call). Reopen of an approved paper: 08 rule (only while the step is not `completed`; reused papers can't be reopened here — staff reopen the source).

**Result dialog (copies the consultation outcome sheet `RecordOutcomeSheet` look).** Choice: Issued / More documents / Refused.
- Issued: Issue date (required, not in the future, not before the embassy date) → `visa_result` `issued` `{ issuedOn }`; `visa-result` `completed`, task `completed`, Arrival unlocks (outcome prerequisite).
- More documents: checklist of the 11 visa papers (at least one) and "Message to the student" (required, 1–2000, shown as written) → `visa_result` `more_documents` `{ paperCodes, message }`; in the same transaction `visa-papers` → `changes_requested` (`completed_at` cleared), task `current`; the ticked papers derive Fix needed (mobile rule 2), even reused ones. `embassy-submit` stays completed; `visa-result` stays `current`.
- Refused: no fields; helper "The student sees: Your counselor will contact you." → `visa_result` `refused` `{}`; nothing else changes.
- Staff note (optional, staff only) on every result → `step_records.staff_note`.

The result effects (reopen `visa-papers`, re-lock Arrival on a correction, the guards) are built in 09.0's `step-records.ts` from this spec; the dialog only collects the fields and calls the 09.0 Server Action.

**Corrections (undo for staff records).** Always a new row; the dialog opens prefilled with the latest values and sends `expectedLatestId` (`STALE` if another row landed).

| Record | Allowed until | Effect of a correction |
| --- | --- | --- |
| `visa_appointment` | `embassy-submit` has an attempt (lead call; the general rule would freeze it once the student picks a hospital) | New values shown; bank freshness re-derived while `visa-papers` is open; if `visa-papers` is completed and its bank certificate is now outside the window the dialog warns "The approved bank certificate is older than 30 days before the new date." (no automatic reopen) |
| `visa_result` | Arrival has no step record, no attempt and no completed step | Recompute: Issued → complete as above; away from Issued → `visa-result` `current`, Arrival task and steps back to `locked`, `current_stage` recomputed (may move back once, lead call); to More documents → reopen as above; away from More documents → flags drop, `visa-papers` status recomputed (completed if every required paper derives Approved), but a visa-papers attempt that is `submitted` stays `submitted` and is decided as usual |

**Copy (English; Myanmar optional with English fallback; card and dialog keys in `src/common/i18n/dictionaries/areas/visa.{en,my}.json`, review-page keys added by 09.0).** Card "Visa"; rows as above; buttons "Add embassy details", "Change", "Open review", "View", "View receipt", "Record result", "Change result"; dialog titles "Embassy details", "Visa result", "Issue date"; labels "Visa application no.", "Embassy date", "Time", "Location (English)", "Location (Myanmar, optional)", "Issued", "More documents", "Refused", "Papers the Embassy needs", "Message to the student", "Staff note (staff only)"; "Approved · from {{source}}", "Open {{source}} review", "Chosen hospital: {{name}}", "Waiting for the Embassy", "Not added yet"; toasts "Saved. The student sees it in the app."; errors: `STALE` "Someone changed this. We loaded the latest.", `LOCKED_AFTER_HAND_IN` "Can't change after the student hands in at the Embassy.", `EVIDENCE_TOO_OLD` "Issued more than 30 days before the Embassy date ({{date}}). Ask for a new one." (after More documents: "Issued more than 30 days before the Embassy's request ({{date}}). Ask for a new one."), `STEP_NOT_OPEN` "This step isn't open. We loaded the latest.", `LATER_STEP_STARTED` "The student already sent visa papers. Send the TB paper back there.", past date "The date can't be in the past.", "Pick at least one paper."

**Badges per state (staff).** Row badges use the `StageTasksCard` variants: Locked (secondary), To do (warning), Checking (secondary/tint), Fix needed (destructive), Done (success); result badge Issued (success), More documents (warning), Refused (destructive), Waiting (secondary). Reused papers: success badge with "from <source>". What the student sees for each: [mobile status table](../../../meetta-v3/docs/features/11-visa.md#111-visa-stage-on-real-data-mobile).

**Stale and simultaneous actions.**

| Action | Case | Result |
| --- | --- | --- |
| Embassy details / result | Two staff save at once | Journey lock; the second gets `STALE`, dialog reloads the latest |
| Any record | Same `requestId` retried | Replays the stored row (09.0) |
| Record result | `embassy-submit` not completed (stale page) | `STEP_NOT_OPEN` |
| Change embassy details | Student handed in meanwhile | `LOCKED_AFTER_HAND_IN` |
| Change result | Arrival got activity meanwhile | `LOCKED_AFTER_ARRIVAL` "Arrival has started; the result can't change." |
| Decide a visa paper | Student's source reopened since the page loaded | Close rule reads derived statuses under the lock; page refetches |
| Approve bank | Embassy date changed meanwhile | Window checked under the lock (`EVIDENCE_TOO_OLD`) |
| Decide | Plan replaced | `STALE_ATTEMPT` (07.2) |

**Half-done work.** Dialogs save in one transaction or not at all; a closed dialog keeps nothing. A visa papers attempt is decided paper by paper; nothing reaches the student until it closes (08).

**Phone width (375 px).** Visa card rows stack (title + badge, detail, full-width action); dialogs full screen; the papers review is one column (paper select, files, actions, history) as 08.3; the issue date dialog full screen.

**Dark mode.** Visa card and badges, both dialogs (incl. paper checklist and warnings), reused rail rows and source link, issue date dialog, `EVIDENCE_TOO_OLD` error.

**Mocks deleted.** None in 11.2's files: the `tb` `now` fixture and its keys and the unused `visaChecklist`, `visaDocumentSet`, `tbTestAppointment` keys are shared files, removed in 09.0. The Inbox `su` fixture goes with 13. No dev-only admin code exists for visa.

**Files (telent-os, only area 11; shared files are 09.0's).**
- backend: `src/lib/server/visa-case.ts` (+ test; `getVisaCase(studentId)` for the card), `src/app/api/students/[id]/visa/route.ts`, `src/features/students/lib/visa-records.ts` (+ test; dialog field rules).
- ui + ux: `src/features/students/components/detail/VisaCard.tsx` (09.0 seed), `EmbassyDetailsDialog.tsx`, `VisaResultDialog.tsx`, `src/common/i18n/dictionaries/areas/visa.{en,my}.json` (keys under `studentWorkspace.visa.*`).

**Acceptance checks.**
- [ ] 09.0's `node --test` cases for this spec pass (close rule with reused papers; `EVIDENCE_TOO_OLD` at the 30-day boundary and after More documents; `issued_on` on all files of the bank paper; `NOT_REVIEWABLE`; `STALE`, `LOCKED_AFTER_HAND_IN`, `LOCKED_AFTER_ARRIVAL`; Issued unlocks Arrival; away from Issued re-locks Arrival; More documents reopens visa papers and flags only ticked papers; away from More documents keeps a submitted attempt; student session refused). 11.2 adds `node --test` for `getVisaCase` (staff only, this student only) and the dialog field rules.
- [ ] UAT student: add embassy details → app shows them, TB opens; TB Request fix → resend attempt 2, attempt 1 kept; visa papers with reused rows; bank approve needs a date; all approved → Hand in opens; receipt visible; Record More documents → app shows flagged papers; resend and approve; record Issued → Arrival unlocks after refresh; change result back works while Arrival is untouched.
- [ ] Tile and `/students?review=waiting` count TB and visa papers waiting, never the receipt.
- [ ] en and my, light and dark, desktop and 375 px.
- [ ] Test data: records and decisions are append-only; only on the UAT student; listed in `docs/history.md`; end state put back by correcting rows where allowed.

## User flow
1. Visa card appears when the Certificate of Admission is recorded (10.2). Staff add the embassy details; the student's TB step opens.
2. TB attempt arrives (row and tile show it); staff review like Passport.
3. Visa papers attempt arrives; staff decide each uploaded paper; reused papers need nothing; the bank certificate gets its issue date.
4. All required papers approved → the student hands in and the receipt appears on the card.
5. Staff check the portal and record Issued, More documents, or Refused; they can correct it while Arrival is untouched.

## Data
- Writes: `step_records` (`visa_appointment`, `visa_result`, with `staff_note`), `submission_reviews` (07/08), `evidence_files.issued_on` (bank paper at approval), `task_steps` / `tasks` status via `checklist-status.ts`.
- Reads: the mobile-owned evidence tables, `task_papers`, `step_records` / `step_record_files` (TB hospital, Certificate of Admission), source steps for reuse.
- No new table. Needs the `evidence_files_fixed` trigger change and template revision 7, both in 09.0; see [mobile 11.1](../../../meetta-v3/docs/features/11-visa.md#111-visa-stage-on-real-data-mobile).

## API contract
- `recordStepOutcome` (09.0, Server Action in `src/app/(workspace)/students/step-record-actions.ts`, `admin`/`super_admin`): `{ stepId, kind: 'visa_appointment' | 'visa_result', outcome?, details, staffNote?, requestId, expectedLatestId }` → `{ ok: true, record }` or `{ ok: false, code: 'STEP_NOT_OPEN' | 'STALE' | 'INVALID' | 'LOCKED_AFTER_HAND_IN' | 'LOCKED_AFTER_ARRIVAL' }`.
- `getReview` / `decideSubmission` (07/08) on `tb-test`, `visa-papers`, `embassy-receipt`; the bank paper's approve adds `issuedOn` (date); extra codes `EVIDENCE_TOO_OLD`, `NOT_REVIEWABLE`, `LATER_STEP_STARTED` (TB new copy after visa papers started).
- `GET /api/students/[id]/visa` → `getVisaCase(studentId)` (staff session, no-store; query key `studentKeys.visa(id)`): steps with status, latest records via `latestRecord` (staff fields included), attempt summaries, paper counts.
- Student side: [mobile 11](../../../meetta-v3/docs/features/11-visa.md#api-contract).

## Rules and edge cases
- Every action checks the staff session (`admin`/`super_admin`) on the server and locks the journey; UI state grants nothing.
- Reused papers are never decided in the visa set; their approval lives on the source.
- Bank certificate counts only with an issue date within 30 days before the embassy date (Asia/Yangon).
- Only the latest `visa_result` row counts; Refused and More documents don't complete the step.
- Staff notes and staff names never reach the app.

## Mocks to delete
See 11.2 "Mocks deleted".

## Acceptance checks
See 11.2.

## Decisions from grilling
Area grill 2026-12-03: Q12–Q16 and lead calls are in the [mobile doc](../../../meetta-v3/docs/features/11-visa.md#decisions-from-grilling). Admin-specific: Q12 staff enter embassy details; Q14 staff set the bank issue date on approval; Q15 Issued / More documents (staff tick papers + message) / Refused; Q16 new dialogs copy their siblings (`RescheduleDialog`, `RecordOutcomeSheet`, `ReviewFixDialog`). Lead calls: Visa card on the student page; three registry entries with a read-only receipt; TB new copy only before visa papers start; close rule `current` when reuse is lost; corrections table above; Long-term grouping limited to TOPIK, bank and `goal_check_in`.

**Q20 (user, 2026-12-03):** on a plan change to a new program, no Visa step carries except an approved TB certificate; on a same-program replacement records are read across that program's checklists, so the card keeps the embassy details and result. Built in 09.0 `copyRows` and `latestRecord`.

**Build plan (user, 2026-12-03):** 09.0 owns every shared file, including the registry, review page changes, the reuse module, the issue date dialog, `step-records.ts` with the `visa_result` effects (no `visa-result-effects.ts`), stage-tasks and the card slot; 11.2 edits only its card, dialogs, read and dictionary area file.

**Lead calls (edge-case review, 2026-12-03):** after More documents the bank freshness window anchors to that record's date; `EVIDENCE_TOO_OLD` copy names that date; changing a result away from More documents keeps a submitted visa-papers attempt submitted.

**Lead calls (11.2 build, 2026-12-07):** the Visa card passes the case to the dialogs; the embassy dialog shows the bank warning only when visa papers are completed and the new date leaves the approved certificate (`visaPapers.bankIssuedOn`) outside the window; a past embassy date may be saved unchanged (typo fixes); the Issued date may not be before the earlier of the embassy date and the hand-in date; no Change on a locked step; after `STALE` the dialog reopens only if the action is still offered; `STEP_NOT_OPEN` closes the dialog; the Issued row shows the issue date; `my` holds English text until translated. Shared fixes cleared by the 09–11 lead: `recordStepOutcome` refuses More documents codes that aren't the step's papers (`INVALID`); latest More documents row wins (a correction after a resend asks again; the result dialog warns "The student already sent new papers. Saving asks for them again."); `step_records.recorded_at = clock_timestamp()`.

**Lead calls (area UAT, 2026-12-07, cleared by the 09–11 lead):** More documents is refused with `PAPERS_WAITING` ("Review the student's new papers first.") while `visa-papers` is `submitted` (a correction used to reopen the step under an undecided resend and orphan it); the mobile send also refuses a second attempt while one is `submitted` (meetta-v3 `c33ba83`). Paper-scope chat events post only when the decision closes the attempt, one line per paper from its final review; a reopen after the close posts no chat line (accepted). Reused rail rows show no Request a new copy; the read-only embassy receipt reads "Handed in". Student 13's orphaned attempt 3 was closed by a reviewed one-off repair.

## Links
- [Mobile 11](../../../meetta-v3/docs/features/11-visa.md) · [07](07-passport-review.md) · [08](08-photo-legalized-papers-review.md) · [09](09-topik-bank-balance-review.md) · [10](10-university-application-review.md)
