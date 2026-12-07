# 12 — Arrival card

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/12-arrival-study-career.md)

## Goal

Staff see a student's Arrival progress, open the files the student sent (flight ticket, dorm contract, ARC card), and add or correct the optional flight details the student sees in the app. No review: arrival files complete on send (user, 2026-12-07); a wrong file is fixed through chat.

## Current state (from code, 2026-12-07)

- Student page: `StudentDetailView.tsx` with `StageTasksCard.tsx` and the Visa card (`src/features/students/components/detail/VisaCard.tsx`, area 11). No arrival UI.
- Read-only attempt pages already exist for `completion: submission` steps: registry `src/features/students/review-documents.ts` entry `embassy-receipt` (`decide: false`).
- Staff records: 09.0 `recordStepOutcome` Server Action writes `step_records` with the kind rules from `meetta-v3/shared/steps/record-kinds.ts`.

## Steps

The ordered step list lives in [12-arrival-study-career.md](../../../meetta-v3/docs/features/12-arrival-study-career.md#steps). This doc details the admin part of step 12.1. Step 12.2 has no admin work.

### 12.1 Arrival card

**Grilled 2026-12-07; docs approved by the user the same day.** Base commits (building 2026-12-07): meetta-v3 `bccc378`, telent-os `ab8e943`. Design: lead decides (user, 2026-12-07); the card copies the Visa card's layout, rows and dialog style.

**Scope.** All staff (`admin`, `super_admin`), on a student whose `arrival` task is unlocked (visa Issued):

1. See the five arrival steps with status and date (completed date; for I arrived the date and time, Korea).
2. View the ticket, contract and ARC on a read-only attempt page (registry entries `arrival-ticket` on `book-flight`, `arrival-contract` on `school-check-in`, `arrival-arc` on `alien-registration`, all `scope: attempt`, `decide: false`).
3. Add or change the flight details (`arrival_itinerary` via `recordStepOutcome`) at any time while the task is unlocked; all fields optional; latest row wins. The dialog prefills the latest details (a note-only edit never clears them); the note shown is the latest staff-written row's note. Staff can also add a staff note (staff only, never on mobile).
4. See the ARC due date (arrival + 90 days, computed): `src/shared/arrival/dates.ts`, byte-identical to meetta-v3 `shared/arrival/dates.ts`, with a parity test (like `record-kinds.ts`).
5. Dates: "Sent/Done {{date}}" in Korea time after I arrived, Yangon before; stored flight dates and times show as stored.

**Card rows.**

| Row | Shows | Action |
|---|---|---|
| Flight | ticket "Sent {{date}}" or "Not sent yet"; leave and land date/time, or "Not added yet" | **View ticket**, **Add flight details** / **Change** |
| Before you fly | Done {{date}} / Waiting | — |
| Arrived | {{date}} · {{time}} (Korea) / Waiting | — |
| Dorm + school | contract Sent {{date}} / Not sent yet; orientation day | **View** |
| ARC | Sent {{date}} / "Due {{date}}" / Waiting | **View** |

**Files (telent-os; lead assigns editors at build).**

- backend: `src/lib/server/arrival-case.ts` (+ test; `getArrivalCase(studentId)` for the card), `src/app/api/students/[id]/arrival/route.ts` (guarded read, query key `studentKeys.arrival`), `src/lib/server/step-records.ts`: add `arrival_itinerary` to `actionKinds` and exempt only it from the shared-kind gate (a separate `GENERIC_SHARED = ['arrival_itinerary']`; the TOPIK shared kinds stay refused there), an explicit `effectOf` case returning null (a staff save never completes `book-flight`), refuse when the arrival task is locked (`STEP_NOT_OPEN`); the dialog sends `studentId` and `expectedLatestId` so a staff save never silently overwrites a newer student save (`STALE`). Registry entries in `review-documents.ts`. Tests (security, grill): `recordStepOutcome` with `topik_score` → `INVALID`, with `arrival_itinerary` on `book-flight` → ok, no staff session → `UNAUTHORIZED`, stale `expectedLatestId` → `STALE`.
- ui + ux: `src/features/students/components/detail/ArrivalCard.tsx`, `FlightDetailsDialog.tsx` (reuses the Visa `EmbassyDetailsDialog` field components), `src/common/i18n/dictionaries/areas/arrival.{en,my}.json` (keys `studentWorkspace.arrival.*`).

**Copy (English; Myanmar optional with English fallback).** Card "Arrival"; rows "Flight", "Before you fly", "Arrived", "Dorm + school", "ARC"; buttons "View ticket", "View", "Add flight details", "Change"; dialog "Flight details"; labels "Leaves Yangon (date)", "Time (Yangon)", "Lands in Korea (date)", "Time (Korea)", "Orientation day", "Staff note (staff only)"; "Not added yet", "Not sent yet", "Waiting", "Sent {{date}}", "Due {{date}}"; toast "Saved. The student sees it in the app."; errors `INVALID` "Landing can't be before leaving.", `STEP_NOT_OPEN` "Arrival isn't open. We loaded the latest.", `STALE` "Someone changed this. We loaded the latest.".

**Stale and simultaneous.** Staff and student save at once: each side sends the latest id it showed; a save from an older view is refused `STALE` (both apps) and reloads with the newer details; otherwise latest wins; the save invalidates `studentKeys.arrival`. A dialog open while the visa result is changed away from Issued: save refused `STEP_NOT_OPEN`, card reloads. An itinerary row counts as Arrival activity, so 11.2 then refuses Change result (`LOCKED_AFTER_ARRIVAL`, unchanged).

**Acceptance checks.**

- [ ] Card hidden until visa Issued; shows each step's real status.
- [ ] View opens each arrival file read-only (no Approve / Fix).
- [ ] Staff add details → mobile shows them; student edit → card shows it; blanks show "Not added yet".
- [ ] ARC due date matches mobile.
- [ ] en and my, light and dark, desktop and 375 px.
- [ ] Test data on the UAT student only; rows listed in `docs/history.md`; corrected by new rows.

## Links

- Mobile: [12](../../../meetta-v3/docs/features/12-arrival-study-career.md) · Visa card: [11](11-visa-review.md) · Records: 09.0 in [09 mobile doc](../../../meetta-v3/docs/features/09-topik-bank-balance.md)
