# 09 — TOPIK and bank balance review

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/09-topik-bank-balance.md) (owns 09.0: SQL, shared rules, shared files, status tables and the student side)

## Goal
Staff keep the TOPIK test calendar students pick from, see each student's long-term TOPIK and bank progress (registrations, scores, every bank report and its trend) view-only, and review the final evidence: the TOPIK certificate (07 attempt review) and the bank papers (08 per-paper review, with the certificate's issue date). Student ticks, scores and amounts are never staff approvals.

## Current state (from code, 2026-12-03)
- `StudentGoals.tsx` no longer exists (removed in 02.3). On the student page, `src/features/students/components/detail/StageTasksCard.tsx` groups TOPIK and Bank balance as **Long-term** (`src/features/students/lib/stage-tasks.ts`: by task key, and Long-term wins over Checking), draws a step progress bar, and links the whole row to `/students/<id>/checklist?stage=…&task=…` (`StudentChecklistView.tsx`, `checklist/ChecklistTaskList.tsx`: read-only task tree with statuses and paper codes). Long-term rows get no Open review or View pill.
- `src/lib/server/student-checklist.ts` sets each task's `latestAttempt` from the latest attempt on any of its steps (for TOPIK that would be the registration slip once slips exist). Its `fillPlaceholders` fills `{{level}}` with the raw `plan_snapshot.topik` text ("TOPIK Level Level 2" for the live "Level 2" plan).
- Review pages: `src/app/(workspace)/students/[studentId]/review/[documentId]/page.tsx` serves the ids in `src/features/students/review-documents.ts` (passport, photo-x2, application-form: `DocumentReviewView`; legalized-papers: `legalized/LegalizedReviewView` with `StageSwitcher`, `PaperRail`, `PaperDecisionPanel`). Server: `src/lib/server/evidence-review.ts`, `evidence-review-papers.ts`, `evidence-review-tx.ts`, `evidence-review-actions.ts`. Other ids 404 ("until 09–11").
- Documents to review tile and `/students?review=waiting`: `WAITING_REVIEW` in `src/lib/server/students.ts` counts any step in `reviewStepKeys` (the registry) whose latest attempt is `submitted`.
- `src/lib/server/checklist-status.ts` (`settle`) has no outcome prerequisites, `opensAt` gates or `approvalCompletesStep`.
- Catalog editing (area 17) lets every staff member (`admin`, `super_admin`) edit; pages under `(workspace)/routes` and `universities` wrap `StudentWorkspace`; sidebar list in `src/common/components/AppSidebar.tsx`. The program dialog help `bankProofHelp` says "Empty uses the route's regional amount", which Q5 changes (by region). Tables load through a guarded route handler and TanStack Query and show `TableSkeleton` (no route-level `loading.tsx`, `docs/data-fetching.md`).
- `src/shared/matching/` is byte-identical with `meetta-v3/shared/matching/` (the pattern for `src/shared/goals/` and the other 09.0 modules).
- Mock leftovers: `documentIds` `topik`/`bank`, `documentStatusSchema` `longTerm` and `taskKeys` `topik`/`bank` in `src/features/students/types/student.ts`; `now: "topik"|"bank"` fixtures and `initialDocumentStatuses` in `src/features/students/mocks/students-data.ts` (zustand store, used by the sidebar count and store tests). `AppActivityPanel` (dashboard) already shows an empty state.
- `evidence_files.issued_on` exists, but the `evidence_files_fixed` trigger (07.1) refuses any change to it after insert.
- Template: the live revision is 6 (both checklists copy it); 09.0 publishes revision 7.

## Steps

The ordered step list and **09.0 (shared foundation, built first; owns every file more than one area touches)** live in [09-topik-bank-balance.md](../../../meetta-v3/docs/features/09-topik-bank-balance.md#090-shared-foundation-areas-0911). The admin side of 09.0 (registry, review page changes, `issuedOn`, `approvalCompletesStep`, stage-tasks grouping and pill, `{{level}}`, `bankProofHelp`, the student page card slots, the mock fixtures) is specified there. This doc details the admin part of 09.1 and step 09.3. Step 09.4 (staff TOPIK roster and results) and the 09.2 admin MMK-rate warning are specified in the meetta-v3 doc; build notes below.

### 09.1 TOPIK calendar page

Base commits (building started 2026-12-07): meetta-v3 `a9ec810`, telent-os `50376c2`.

Build notes (lead calls, 2026-12-07): "Picked by" counts only a current registration (a retake newer than the journey's latest registration drops it, same current-cycle rule as mobile `GET /api/topik`); "Dates locked" stays "ever chosen". Extra copy: "Pick the score release date." (score release missing), "Check the fields and try again." (`INVALID`).

**Scope.** A page where staff add, edit, retire and restore TOPIK sessions (`topik_sessions`, 09.0). Students pick from it when they register (mobile 09.1).

**Route and place (lead calls).** `/topik-calendar` (`src/app/(workspace)/topik-calendar/page.tsx`, `layout.tsx` wrapping `StudentWorkspace` like `routes/`). Sidebar item `topikCalendar` ("TOPIK calendar", lucide `CalendarRange`) right after Routes. **Access:** every staff member (`admin`, `super_admin`) views and edits, as area 17 catalog pages; the route handler and every Server Action call `requireStaff()`; every write records `created_by`/`updated_by`/`retired_by` from the session.

**Data fetching (`docs/data-fetching.md`).** `GET /api/topik-sessions` (`src/app/api/topik-sessions/route.ts`, `requireStaff()`, `no-store`) with `?retired=1` for the toggle; key factory `src/features/topik-calendar/queries.ts` (`staleTime: Infinity`); `TableSkeleton` while loading; actions invalidate the list key. The list is small (a few sessions a year), so no paging (lead call).

**Page (copies `RoutesView` list + `UniversityDialog` form; lead decides look, user checks at UAT).** Header "TOPIK calendar" with **Add session**. Table, upcoming first then past (test date ascending for upcoming, descending for past): Session (label or "TOPIK"), Register by, Test, Score, Picked by (active journeys whose current registration is this session), Status badge. Row actions: **Edit** (only while no student has ever chosen the session; otherwise the row shows "Dates locked" and Edit is hidden), **Retire** (active rows), **Restore** (retired rows). "Show retired" toggle (off by default). Phone width: rows become stacked cards with the actions in a row menu; dialogs full screen.

**Rules (one source: `src/features/topik-calendar/schema.ts`, zod, used by the dialog and the actions; the SQL CHECKs from 09.0 back it).** Label optional, 1–80 characters after trimming; test date required and not before today (Asia/Yangon) on add and edit (lead call); score release after the test date; registration closes optional, on or before the test date; one active session per test date. Edit needs `expectedVersion`. Retire: allowed any time; students who picked it keep their dates; new picks are refused by mobile. Restore: refused while another active session has the same test date.

**Server.** `src/lib/server/topik-sessions.ts` (+ test): list (with picked-by count and an "ever chosen" flag from `step_records` `topik_registration` `details.sessionId`), create, update, retire, restore, each one statement or one transaction. **Update locks the session row (`FOR UPDATE`), then checks** "ever chosen" (`DATES_LOCKED`) and the version (`STALE_VERSION`), then bumps `version`; the student's registration send holds the same row `FOR SHARE` (09.0), so an edit and a pick never both win. Server Actions in `src/features/topik-calendar/actions.ts`: `{ ok: true }` or `{ ok: false, error: 'INVALID' | 'NOT_FOUND' | 'STALE_VERSION' | 'DUPLICATE_TEST_DATE' | 'DATES_LOCKED' }` (the partial unique index maps to `DUPLICATE_TEST_DATE`).

**English copy** (keys `topikCalendar.*` and `sidebar.topikCalendar` in the area file `src/common/i18n/dictionaries/areas/goals.{en,my}.json`; Myanmar written at build, on the review list):
- Title "TOPIK calendar"; description "Test dates students pick when they register. A session's dates lock once a student picks it."
- Buttons "Add session", "Edit", "Retire", "Restore"; toggle "Show retired".
- Columns "Session", "Register by", "Test", "Score", "Picked by", "Status"; badges "Upcoming", "Past", "Retired", "Dates locked".
- Empty: "No TOPIK sessions yet. Add the next test dates."
- Dialog titles "Add TOPIK session" / "Edit TOPIK session"; fields "Name (optional)" (placeholder "TOPIK 104"), "Registration closes (optional)", "Test date", "Score release"; buttons "Save", "Cancel".
- Errors: "Pick the test date.", "The test date can't be in the past.", "Score release must be after the test date.", "Registration must close on or before the test date.", "Name must be 80 characters or fewer.", "Another session already uses this test date.", "Someone changed this session. Reload and try again.", "A student picked this session, so its dates are locked. Retire it and add a new one."
- Retire confirm (`ConfirmDialog`): "Retire {label}?" / "Students who picked it keep their dates. New students can't pick it." / "Retire". Restore needs no confirm.
- Toasts: "Session added", "Session saved", "Session retired", "Session restored".

**Status table (a session).**

| State | Staff see and can do | Student sees |
| --- | --- | --- |
| Active, upcoming, never chosen | Upcoming; Edit, Retire | In the Register list while registration is open |
| Active, upcoming, chosen | Upcoming, Picked by N, Dates locked; Retire | Listed; her own dates drive her steps |
| Active, past | Past; Retire | Not listed; chosen students keep it |
| Retired | Retired (with Show retired); Restore | Not listed; chosen students keep it |

Worked example: staff add "TOPIK 104", closes Mar 3, test Apr 12, score May 21 → Upcoming. Aye Aye picks it → Picked by 1, Dates locked. Staff learn the score date moved: they retire 104 and add "TOPIK 104 (new date)"; Aye Aye's steps still follow the old session; her counselor tells her to tap "I can't take this test" on the Test step and pick the new session (lead call: a moved date is never pushed to students).

**Stale and simultaneous.** Two staff edit one session → second `STALE_VERSION`, dialog stays open with the message, list refetches. Edit while a student picks it → the row lock serialises them: a pick first → the edit gets `DATES_LOCKED`; an edit first → the pick sees the new dates (or `SESSION_NOT_AVAILABLE` if registration now closed). Two staff add the same test date → second `DUPLICATE_TEST_DATE`. Retire twice → second is a no-op success. Restore over a new active session on that date → `DUPLICATE_TEST_DATE`.

**Undo.** Retire ↔ Restore. Nothing is deleted.

**Files (telent-os, only area 09).**
- backend: `src/lib/server/topik-sessions.ts` + test, `src/app/api/topik-sessions/route.ts`, `src/features/topik-calendar/actions.ts` + test, `schema.ts` + test, `queries.ts`.
- ui + ux: `src/app/(workspace)/topik-calendar/page.tsx`, `layout.tsx`, `src/features/topik-calendar/components/TopikCalendarView.tsx`, `TopikSessionDialog.tsx`, `src/common/components/AppSidebar.tsx` item, `src/common/i18n/dictionaries/areas/goals.{en,my}.json`.

**Acceptance checks.**
- [ ] `node --test`: schema rules (each error above); `DATES_LOCKED` after a `topik_registration` names the session; `STALE_VERSION`; `DUPLICATE_TEST_DATE` on add and on restore; a student session → 401/redirect; both `admin` and `super_admin` can write.
- [ ] Add, edit, retire, restore on desktop and 375 px; en and my; light and dark.
- [ ] A session added here shows in the app's Register list; a retired one doesn't, but a student who picked it keeps her dates.
- [ ] Test data: sessions created in testing are retired at the end and named in `docs/history.md` (no delete exists).

### 09.4 Staff TOPIK roster and results (build notes)

Spec: [meetta-v3 09.4](../../../meetta-v3/docs/features/09-topik-bank-balance.md#094-staff-topik-roster-and-results). Built 2026-12-07 on telent-os `377a83a`.
- Students section under the sessions table on `/topik-calendar`: `StudentsTable`, `RecordStudentDialog`, `EnterResultDialog`, `StudentSearchSelect`, `LevelFields`, `useStudentWrite`; reads `GET /api/topik-sessions/students` and `/students/search` (staff only, no-store). Rows sorted by student name; refetch on window focus.
- Server: `recordTopikStudent`, `recordTopikResult` (`topik-sessions.ts` through `recordInTx` with the `sharedKind` opt-in; journey `FOR UPDATE`, then session `FOR SHARE`); one `currentRegistrations` SQL piece feeds Picked by, the Students table and the search. Log lines `topik_student.record` / `topik_student.result`, ids only.
- Review lead calls: staff may record with no level on any session (finished or retired); the search marks students whose TOPIK steps aren't open (`NOT_OPEN`) and leaves out deactivated accounts; a lock timeout returns `STALE`.

### 09.2 admin: MMK-rate warning

`src/features/students/components/plan/MmkRateWarning.tsx`, mounted at the top of `StudentPlanView.tsx`: shown when the MMK rate is missing, links to `/routes` (where `RatePanel` lives). Keys `studentWorkspace.goals.mmkRateMissing`, `mmkRateLink`.

### 09.3 Long-term goals card

**Builds after 09.1, 09.2 and 09.4** (started 2026-12-07 while the 09.4 admin commit waits for a build slot; base telent-os `32a748d`, meetta-v3 `af2e0b1`, 09.4 files uncommitted in the same tree). **From 09.4:** staff can also record a registration and a score from `/topik-calendar` (Decisions 20), so the card's TOPIK lists show **Entered by** (student / staff name) on registrations and scores, a staff registration has no slip (no "slip vN"/View; "Added by staff"), and every current-cycle read uses the retake rule through `currentRegistrations` / the 09.1 current-cycle rule (not just the latest record). The card links "Record or correct on the TOPIK calendar" to `/topik-calendar`.

**Builds after 09.1 and 09.2.** Rules, status tables and stale cases for the student side: [mobile 09.1](../../../meetta-v3/docs/features/09-topik-bank-balance.md#091-topik-goal-and-evidence) and [09.2](../../../meetta-v3/docs/features/09-topik-bank-balance.md#092-bank-balance-updates).

**Scope.** All staff (admin, super_admin): the **Long-term goals** card on the student page. The TOPIK certificate review (`/students/[studentId]/review/topik`, 07.2 page, attempt scope) and the bank papers review (`/students/[studentId]/review/bank-balance`, 08.3 page, paper scope) with the issue date are built in 09.0 (registry, review page, `issuedOn`, `approvalCompletesStep`); their copy and status rows are below so the area UAT covers them. Staff are view-only for slips and bank reports (Q7); TOPIK registrations and scores staff may record on `/topik-calendar` (09.4).

**Review pages (built in 09.0, spec here).**
- TOPIK certificate (`DocumentReviewView`, attempt mode): as 07.2 (files, history, Approve, Request fix, Request a new copy). No guidance lines, so Approve is enabled at once; Request fix and Request a new copy take the reason Other plus the message. Side box "Student's score": latest `topik_score` (level, total, outcome derived against the target, date), the target with its source ("Level 2 · from the plan"), and "Certificate held" when the student used the Q21 link.
- Bank papers (`LegalizedReviewView`, paper mode, one step: the stage switcher is hidden): header "Bank papers · attempt N"; per paper Approve or Fix (Other + message). Side box "Reported balance": target (KRW, MMK, source, or "No bank target"), latest report (amount, owner, date, "Lower than last report" when flagged) and the parent-support decision ("Needed: latest owner Father at send" / "Not needed"). Approving the **Bank balance certificate** needs **Issue date** (not after today, not more than 1 year back, Asia/Yangon; `ISSUE_DATE_REQUIRED`, `ISSUE_DATE_INVALID`), written once to `evidence_files.issued_on`; the confirm shows the date because it can't change after. All required papers approved → Upload and Certificate completed, task done; no reopen after that (08 Q9).

**Long-term goals card (lead call: new card, sibling look `ContactHistoryCard` / `PlanSummaryCard`).** The 09.0 slot in `StudentDetailView.tsx` mounts `src/features/students/components/detail/LongTermGoalsCard.tsx` (`{ studentId, stage }`); it shows under the stage tasks card when the active checklist has `topik` or `bank-balance`. Data from `GET /api/students/[id]/long-term-goals` → `getLongTermGoals(studentId)` in `src/lib/server/long-term-goals.ts` (staff session, active checklist, records with 09.0 `latestRecord` and the full history across the journey's checklists by step key, signed 5-minute slip links via `r2.ts`), query key `studentKeys.longTermGoals(id)` (09.0 `queries.ts`).
- TOPIK: target ("Level 2 · from the plan" / "from the program" / "from the route" / "No level set"); current step and its status badge ("Opens <date>" for a step gated by `opensAt`); current session ("TOPIK 104 · Test Apr 12 · Score May 21", Retired badge when retired); "Certificate held · Level N" when Register and Test were skipped (Q21); Registrations (newest first: session, sent date, slip vN with View, "Retake" when a retake followed); Scores (level, total, Passed / Below target badge against the current target, date); Certificate status with Open review or View.
- Bank: target ("16,000,000 KRW · about 48,000,000 MMK · from the program", "No savings goal" for `source: none`, "No bank target" when there is no target, "MMK rate not set" next to the KRW amount when the rate is missing); latest report ("48,500,000 MMK · Father · Dec 3", "Below target" badge when under the goal); Reports trend (newest first: date, amount, owner, change from the previous, "Lower than last report" warning badge; first 5, then "Show all"); "Hold confirmed below target" when Hold was confirmed while the latest report at that time was under the goal (later reports don't change it); Papers status with Open review or View.
- Phone width: one column; lists full width.

**English copy (card keys `studentWorkspace.goals.*` in `src/common/i18n/dictionaries/areas/goals.{en,my}.json`; review keys are added by 09.0 to the shared dictionaries).**
- Card "Long-term goals"; sections "TOPIK", "Bank balance"; "Target", "Session", "Registrations", "Scores", "Certificate", "Latest report", "Reports", "Papers"; "Show all", "View slip", "Retake", "Certificate held · Level {level}", "Opens {date}".
- Target sources: "from the plan", "from the program", "from the route", "No level set", "No savings goal", "No bank target", "about {mmk} MMK", "MMK rate not set".
- Badges: "Passed", "Below target", "Retired", "Lower than last report", "Hold confirmed below target", "Not started", "Waiting", "Not sent".
- Empty: "No registration yet.", "No score yet.", "No report yet."
- From 09.4: "Entered by", "By the student", "Added by staff", "Record or correct on the TOPIK calendar".
- Review (09.0): "Student's score", "Certificate held", "Reported balance", "Needed: latest owner {owner} at send", "Not needed"; issue date label "Issue date", help "The date printed on the certificate.", errors "Enter the certificate's issue date.", "The issue date can't be in the future or more than a year ago."; headers "TOPIK certificate", "Bank papers · attempt {n}".

**Status table (staff side; student side in mobile 09.1/09.2).**

| Record | Staff see and can do |
| --- | --- |
| TOPIK steps before Upload | Card view; staff record the session or level on `/topik-calendar` (09.4); gated steps "Opens <date>" |
| Register and Test skipped (Q21) | "Certificate held · Level N"; confirm at certificate review |
| `topik:upload` `submitted` | Documents to review; Approve or Request fix |
| `topik:upload` `changes_requested` | Waiting on student (she may resend or register for the next test, Q22); history |
| `topik:upload` `completed` | Approved; Request a new copy (07.2) |
| Bank reports | Card trend, view-only; lower ones flagged |
| `bank-balance:upload` `submitted` | Documents to review; decide each paper; certificate approve needs the issue date |
| `bank-balance:upload` `changes_requested` | Waiting on student; reopen an approved paper (08 Q9) |
| `bank-balance:upload` `completed` | Approved with issue date; Certificate step and task completed; no reopen |

Worked example: Aye Aye's bank attempt 1 has certificate, statement and father's job letter. May Zin approves the certificate with issue date Dec 2, approves the job letter, flags the statement ("Missing the last page"). Aye Aye sees only the statement Fix needed (after the last decision), resends it; May Zin approves → Upload and Certificate completed; the card shows Approved · issued Dec 2.

**Stale and simultaneous.** As 07.2/08.3 (`ALREADY_DECIDED`, `STALE_ATTEMPT`, `STAGE_COMPLETED`). Approve certificate without a date → `ISSUE_DATE_REQUIRED`, nothing written; two staff approve the certificate with different dates → the journey lock serialises, the second gets `ALREADY_DECIDED` and sees the first date; a student report or retake arriving while staff look → the card shows it after refetch (no push until 19).

**Undo.** Request a new copy (TOPIK, 07.2); reopen an approved bank paper while the step is open (08 Q9). The issue date can't be changed once set (lead call).

**Tile and lists.** Documents to review includes waiting TOPIK certificates and bank paper attempts; slips never (09.0 registry).

**Dark mode and phone checks.** Card (all states), both review pages with their side boxes, the issue-date field, calendar page and dialog; desktop and 375 px.

**Mocks deleted.** None left for 09.3: the `topik`/`bank` fixtures, `longTerm` document status, their store paths and dictionary keys go in 09.0 (shared with area 11's `tb` fixture).

**Files (telent-os, only area 09).**
- backend: `src/lib/server/long-term-goals.ts` + test; `src/app/api/students/[id]/long-term-goals/route.ts`.
- ui + ux: `src/features/students/components/detail/LongTermGoalsCard.tsx` (09.0 seed) and its section components under `detail/long-term/`, `src/common/i18n/dictionaries/areas/goals.{en,my}.json`.

**Acceptance checks.**
- [ ] UAT student: TOPIK certificate Request fix → Fix needed in the app → Send again → Approve → TOPIK task completed in both apps.
- [ ] Bank attempt with owner Father: 3 papers; approve certificate (issue date), approve job letter, Fix statement → app shows only the statement after the last decision; resend → approve → Upload and Certificate completed, task done; `issued_on` set on the certificate files only.
- [ ] Tile and filter count the waiting TOPIK and bank attempts and match; a registration slip never counts.
- [ ] Card shows the real target, session, registrations with slip links, scores with outcomes against the current target, latest report and the trend with a flagged lower report.
- [ ] `node --test`: `getLongTermGoals` for staff only (student → 401), another journey's rows never included, signed links only for this student's slips.
- [ ] en and my, light and dark, desktop and 375 px.
- [ ] Test data: decisions and issue dates are permanent; only on the UAT student, named in `docs/history.md`.

## User flow
1. Staff keep the TOPIK calendar (`/topik-calendar`); students pick a session when registering.
2. Student page "Long-term goals" shows TOPIK target, session, registrations, scores, and bank target vs latest report with the trend, all view-only.
3. When the TOPIK certificate or the bank papers are sent, the student appears in Documents to review; the Long-term row shows Open review.
4. TOPIK: staff compare the certificate with the entered score and approve or request a fix (07.2).
5. Bank: staff decide each paper (08.3), entering the issue date when approving the certificate; all required approved → Upload and Certificate steps complete.

## Data
- Read: `tasks`/`task_steps` (TOPIK and bank keys), `step_records` (TOPIK kinds, `step_confirmed`), `bank_balance_reports`, `topik_sessions`, the active checklist's plan snapshot, program, route, university region and `currency_rates` (targets via `src/shared/goals/targets.ts`, 09.0).
- Write: `topik_sessions` (09.1); `submission_reviews` with `paper_id` for bank papers (08 contract) and null for TOPIK (07); `evidence_files.issued_on` on the bank certificate's files at approval (09.0 review page and trigger).
- Staff write no `step_records` in 09 (Q7; `topik_score` is a student-only kind).

## API contract
- Reuse `getReview` / `decideSubmission` ([07](07-passport-review.md#api-contract), [08](08-photo-legalized-papers-review.md#api-contract)); 09.0 adds `issuedOn` (ISO date) for the bank certificate paper (`ISSUE_DATE_REQUIRED`, `ISSUE_DATE_INVALID`).
- `GET /api/students/[id]/long-term-goals` → `{ topik: { target, step, session, held, registrations[], scores[], certificate }, bank: { target, latest, reports[], holdBelowTarget, papers } }` (staff session; 404 unknown student).
- `GET /api/topik-sessions`; Server Actions `createTopikSession`, `updateTopikSession`, `retireTopikSession`, `restoreTopikSession` (09.1, errors above).
- Student endpoints: [mobile 09](../../../meetta-v3/docs/features/09-topik-bank-balance.md#api-contract).

## Rules and edge cases
- Student-reported amounts, scores and slips are display-only for staff; they never set a review status (Q7).
- Bank amounts appear only on this student's pages (card, review box); never in lists, the inbox or notifications.
- Parent-support is required only when the latest report's owner is father or mother at send (server, 09.0); staff can't change it.
- Approve only the latest attempt; 07/08 stale and idempotency rules.
- TOPIK registration slip: view only, no reject (Q7).
- TOPIK score: student-recorded; staff confirm by approving the certificate (Q2, Q21); no staff override.
- Bank target and reports: no staff edit (Q7); the target follows the plan and catalog (Q5).
- Bank papers per paper (Q6), `reviewScope: paper` from revision 7.
- Freshness: staff enter the certificate issue date at approval; area 11 applies the 30-day rule to it.

## Mocks to delete
None left in 09.1/09.3; see 09.0.

## Acceptance checks
Per step: 09.1 and 09.3 above; 09.0 in the mobile doc.

## Decisions from grilling
Area grill 2026-12-03: see the [mobile doc](../../../meetta-v3/docs/features/09-topik-bank-balance.md#decisions-from-grilling) (Q1–Q7, Q16, Q18–Q19, Q21–Q22, build plan and lead calls). Admin-specific:
1. **Q1:** the TOPIK calendar page is built in 09.1 (09.1 is Both).
2. **Q6:** bank papers reuse the 08 paper review page.
3. **Q7:** staff are view-only for the registration slip, the score and the bank reports.
4. **Q16:** new admin pages and dialogs copy their siblings (lead decides); the user checks at UAT.
5. **Q21 (user, 2026-12-03):** a student who already holds a TOPIK certificate skips Register and Test; staff confirm the level by approving the certificate; the card and the review side box say "Certificate held".
6. **Q22 (user, 2026-12-03):** while the certificate is not sent or is Fix needed, the student may register for the next test; staff see the retake on the card and the old attempt in history.
7. **Build plan (user, 2026-12-03):** the review page changes, registry, stage-tasks grouping, card slot, query keys, fixtures and `bankProofHelp` are 09.0's; area 09 admin edits only the calendar files, the card, its read and its dictionary area file.
8. **Lead calls (docs, 2026-12-03):** calendar at `/topik-calendar`, sidebar after Routes, every staff member edits (area 17 pattern); the list loads through a route handler and TanStack Query with `TableSkeleton` (no route-level `loading.tsx`); test date not in the past; a session can't be edited once a student picked it (retire and add a new one), and the update locks the row before it checks; retire/restore as undo; a Long-term goals card on the student page; no OK/Fix checks for the TOPIK certificate and bank papers (Other + message); issue date required on the certificate approval, within the last year, fixed once set; `approvalCompletesStep` handled in the review close; Long-term rows take Open review/View from the review step; the program help text follows Q5; Hold confirmed below target shows a badge.

## Links
- [Mobile 09](../../../meetta-v3/docs/features/09-topik-bank-balance.md) · [07 Passport review](07-passport-review.md) · [08 review](08-photo-legalized-papers-review.md) · [11 Visa review](11-visa-review.md) · [17 Catalog](17-catalog-management.md)

## Area review follow-ups (2026-12-07, none blocking)

Thermonuclear review over the whole area found no blocking issue. Fixed: the card now refetches every 4 minutes so slip links never expire on screen (`useLongTermGoals`). Deferred:
- One shared TOPIK current-cycle read: the rule "records after the latest `topik_retake`" lives in `topik-current-registrations.ts`, `long-term-goals.ts` (`inCycle`, held), `topik-sessions.ts` (`cycleOf`, search lateral) and meetta-v3 `server/topik/handler-factory.ts`. The Students table Level reads scores after the current registration, the card after the latest retake; they agree only while no score can be written between a retake and the next registration.
- Split `topik-sessions.ts` (734 lines) into sessions, staff writes and students reader; drop the double staleness check in `writer()` with the cycle change.
- `currentRegistrationsFor(journeyId)` for the per-student reads; shared row cells for `TopikCalendarView` / `StudentsTable`.
- Mobile: one `useStepAction` for bank and TOPIK actions, and a cross-area `ownerFetch` helper.
