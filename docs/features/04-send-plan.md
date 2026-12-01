# 04 — Send plan

> Grilled 2026-12-02 (area 04). Build from the decisions below.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/04-send-plan.md)

## Goal
Staff build a versioned study plan from the real catalog (route + offering, visa checked), linked to a completed booking, and send it to the student. Staff can also record a consultation that happened outside the app. Change requests, declines and replacements are area 05. Sending never creates tasks.

## Current state (from code)
- Route `src/app/(workspace)/students/[studentId]/plan/page.tsx` → `StudentPlanView.tsx` (439 lines). Editor on the left, phone-style "student preview" on the right.
- Data: `plans[studentId]` in `students-store.ts`, seeded by `createPlan()` in `mocks/students-data.ts`. `savePlan(id, plan, status, reason)` moves status and writes mock history.
- Mock plan (`planSchema` in `types/student.ts`): free-text `university`, `program`, `schedule`, `topik`, `why`, `backup`, `switchIf`, `note`; `version`; `status` (`draft | sent | confirmed | changeRequested`); `changeReason`.
- University input is a `<datalist>` over 4 hard-coded `universities` strings in `students-data.ts`; a "verified" badge shows when the text matches. No route, offering, visa, or booking.
- `planIsReady` (`lib/student-workflow.ts`) requires university, program, schedule, topik, why.
- Fields are locked while `sent`/`confirmed`. **Edit** on a confirmed plan starts a new draft at `version + 1`.
- The preview has working **Confirm** and **Request a change** buttons, so staff can simulate the student's answer. Real confirmation is student-only (feature 05).
- Defaults for `why`/`switchIf`/`note` come from dictionary text (`t.plan.defaultWhy` etc.).
- DB: `student_plans` (one row per journey, PK `journey_id`) already has the mock string fields plus `route_id`, `visa_id`, `university_program_id`, `booking_id`, `sent_at`, `sent_by`, `plan_details` (Json), confirmation fields.

## Steps

Build one step at a time, back to back; one UAT after 04.3.

| Step | Platform | Scope |
|---|---|---|
| 04.1 | Admin | Onboarding and Consultation status on the Students list and detail; **Record consultation** for walk-ins |
| 04.2 | Admin | Plan form on real data: prefill from the student's saved university, route → program → visa pickers, send v1, v2… until the student confirms |
| 04.3 | Mobile | Student sees the sent plan (plan screen, Journey, My, Tasks) |

### 04.1 Statuses and Record consultation

**Scope.** Two statuses, computed from existing data (no new columns): **Onboarding** done when the student has an `onboarding_submissions` row; **Consultation** done when the student's active journey has a `booking` with `status = 'completed'`. Both show as small badges on the Students list rows and the student detail header (02 design). On the detail, **Record consultation** (all staff) opens a small dialog — date and hour (Yangon, not in the future), mode (`office` or `online`) — and creates one `booking` row on the student's active journey: `status = 'completed'`, `starts_at` = the chosen time, `completed_at = now()`, `completed_by` = session staff. It shows on the Consultations page like any completed booking (03.4).

**Rules.** Disabled with a hint when consultation is already done (a completed consultation is final, as in 03; `ALREADY_DONE`), when the student has no active journey ("hasn't finished onboarding"; staff-created students have one from 02.2) or already has an open booking ("complete it on the Consultations page" — 03.5). Staff check first; one insert; codes `INVALID | NO_JOURNEY | OPEN_BOOKING | ALREADY_DONE | FORBIDDEN`; the hour is on the 09:00–20:00 grid so it shows on the Consultations page. A recorded consultation can't be edited or deleted (like Complete). There is no note: nothing stores journey history yet, and writing it into the next action would overwrite it; staff use Set next action for follow-ups. A repeat for the same student, date and hour returns ok without a second row.

**Files.** `src/lib/server/students.ts` / `student-detail.ts` (status fields in list rows and detail), `src/lib/server/consultation-record.ts` (+ test), the action in `src/app/(workspace)/students/actions.ts`, `StudentsTable.tsx`, `StudentDetailHeader.tsx`, a `RecordConsultationDialog.tsx`, dictionaries.

**Acceptance.**
- [ ] The list and detail show Onboarding and Consultation status matching the database.
- [ ] Staff record a consultation for a staff-added student; Consultation becomes done; it appears on the Consultations page on its day as Completed by that staff member.
- [ ] Recording is refused with an open booking or no journey; a future date is refused.

### 04.2 Plan form

**Scope.** `/students/<id>/plan` (all staff; the 02.3 404 is lifted) with the existing editor + phone-preview design on real data. Opening it reads `GET /api/students/[id]/plan`: the student, the current plan row (if any), the latest completed booking, the student's saved universities, and catalog options. A new plan is **prefilled** from the student's first saved university (its route and that university's matching program); the visa is prefilled from the program's `visa_id` when set. Staff pick **route → program** (non-retired offerings of that route) **→ visa** (`visas`), and fill **start** (`schedule`), **TOPIK target** (`topik`), **why** (one reason per line), up to **2 backup programs**, **switch if**, **note** — fields start empty with hints. Unsent input is kept in the browser per student (not in the database); the student never sees it. The phone preview renders the exact student plan from the form; its Confirm / Request buttons stay visible but inactive ("the student's buttons").

**Send** (`sendPlan`) needs a completed consultation (app booking or 04.1 record), route, program (active route, not retired, on that route), visa, start, TOPIK target, why. One statement inserts the row (`version = 1`) or, while the current plan is `sent`, updates it with `version + 1` guarded by `expectedPlanVersion` (`STALE_PLAN` otherwise). It stores label snapshots (`university`, `program`, `backup`) and ids (`route_id`, `university_program_id`, `visa_id`, `booking_id` = latest completed booking), `status = 'sent'`, `sent_at`, `sent_by` = session staff, `plan_details = { backups: [{ optionKey: university_program_id, label }] }`; empty optional text stored as `''` (columns are NOT NULL). Once the student confirms (`confirmed`, area 05), Send is disabled until 05 adds replacements.

**Codes.** `INVALID`, `NO_CONSULTATION`, `PROGRAM_UNAVAILABLE` (retired, inactive route, or off-route), `STALE_PLAN`, `PLAN_CONFIRMED`, `FORBIDDEN`. Writes never create checklists or tasks.

**Files.** `src/lib/server/student-plan.ts` (+ test), `src/app/api/students/[id]/plan/route.ts`, `sendPlan` in actions, `src/features/students/types/plan.ts`, `queries.ts`, `StudentPlanView.tsx` (split under 250 lines), the plan page, the detail's plan link, dictionaries; delete the `plans` slice, `savePlan`, `createPlan`, the hard-coded `universities` list, `planIsReady` and their tests.

**Acceptance.**
- [ ] A student with a saved Hanyang/D-2 choice opens prefilled with that route and program; staff pick a visa and send → v1 saved with `sent_by` and the completed booking.
- [ ] Send is refused with no completed consultation, a retired program, or a missing visa; two tabs → the second send gets `STALE_PLAN` and keeps the form.
- [ ] A corrected send before the student confirms saves v2.
- [ ] `student_checklists` and `tasks` counts unchanged.

## User flow
1. Staff open a student: Onboarding and Consultation status show. A walk-in had their consultation in the office → **Record consultation**.
2. Staff open **Plan**: route, program and visa prefilled from the student's app choice when there is one; staff complete the form; the preview shows the student's exact plan.
3. **Send plan** → v1. Before the student confirms, staff can send a corrected v2.
4. The student opens the app (after sign-up and onboarding) and sees the plan (mobile doc). Confirming and requesting changes are area 05.

## Data
| Shown / saved | Source |
| --- | --- |
| Onboarding status | an `onboarding_submissions` row for the student |
| Consultation status | a `booking` with `status = 'completed'` on the active journey (app or 04.1) |
| Plan prefill | latest submission's first `university_submissions` row (`university_id`, `route_id`) → that university's non-retired `university_programs` row on the route |
| Plan | `student_plans` (one row per journey): `university`, `program`, `schedule`, `topik`, `why`, `backup`, `switch_if`, `note`, `route_id`, `university_program_id`, `visa_id`, `booking_id`, `version`, `status`, `sent_at`, `sent_by`, `plan_details` |
| Catalog | `routes` (active), `university_programs` (non-retired, `route_id`, `visa_id`), `universities`, `visas` (active) |

## API contract
Staff only (`requireStaff()`-equivalent first; reads are guarded route handlers with `no-store`; writes are Server Actions; codes only).

| Function | Kind | Input | Output |
| --- | --- | --- | --- |
| list rows / detail | Read (02) | — | + `onboardingDone`, `consultationDone` |
| `recordConsultation` | Action | `studentId`, `date`, `hour` (Yangon), `mode` | `{ ok: true }` or `{ code }` |
| `GET /api/students/[id]/plan` | Read | `id` | `{ student, plan, latestCompletedBooking, prefill, options: { routes, programs, visas } }` |
| `sendPlan` | Action | `studentId`, `journeyId`, `expectedPlanVersion` (`null` first), form values | `{ ok: true, version }` or `{ code }` |

## Rules and edge cases
- All staff see and do everything (01).
- A plan needs a completed consultation, route, program and visa; the visa comes from staff (or the program once the catalog has one).
- Unsent plans never reach the database or the student.
- A sent plan and a recorded consultation are permanent; corrections are new versions (plan) or an explanation in the next action (consultation).
- Staff free text stored as typed; labels for route/program/visa come from the catalog.
- Writes never insert tasks or checklists.

## Mocks to delete
- Preview **Confirm** / **Request a change** actions and the change-reason dialog in `StudentPlanView.tsx` (the buttons stay as inactive preview).
- `plans` slice, `savePlan`, `createPlan`, the `universities` list (`students-store.ts`, `students-data.ts`), `planIsReady`, and related tests.

## Acceptance checks
- [ ] Server reads and actions tested first (`node --test`): permission denial, bad ids, no consultation, retired program, missing visa, stale version, confirmed plan.
- [ ] Each step's checks above; en and my; light and dark; phone width; lint, typecheck, test, build.

## Decisions from grilling
Area grill 2026-12-02 (user's answers; the rest decided by the lead and listed for veto).

1. **Q1 Visa.** Onboarding has no visa. The plan form prefills route and program from the student's first saved university and the visa from that program when the catalog has one (none today); staff pick or change all three; sending needs all three. Worked example: Aye Aye saved Hanyang on the D-2 route → her plan opens with Hanyang's D-2 program; no catalog visa, so staff pick D-2-2 and send; a student who saved nothing gets an empty form.
2. **Q1b Consultation and onboarding status.** Shown as statuses computed from the real data (no new columns, no SQL). Walk-ins get **Record consultation**, which creates a completed office/online booking. Plans still need a completed consultation. Worked example: Ko Aung walks in; staff add him (02.2), record today's consultation, and send his plan; when he signs in with his Gmail and finishes onboarding he sees it; his row then shows both done.
3. **Q2 Design.** The existing plan page (editor + phone preview) and mobile plan screen are the design, on real data; the preview keeps the student's Confirm / Request buttons as inactive display.
4. **Scope.** Three steps (04.1 statuses + record, 04.2 plan form, 04.3 mobile). Change requests, declines and replacing a confirmed plan move to 05.
5. **Lead decisions.** No database drafts (unsent input stays in the browser); required fields route, program, visa, start, TOPIK target, why; up to 2 backup programs; fields start empty with hints; the counselor shown to the student is the journey owner, else who sent; a recorded consultation needs an active journey and no open booking, and can't be edited; a staff-added student still completes onboarding before seeing the plan.
6. **Build notes (04.2).** `why` is normalised on save (leading bullets stripped, lines trimmed, blank lines dropped, stored one reason per line) by one shared `whyLines()`, so the preview, the stored text and the app match. Prefill takes the route alone when the saved university has no live program, or several, on that route. Unsent input is stored with the plan version it started from; if another staff member sends a newer version, the page opens on the newer plan and offers the unsent changes explicitly. The plan page returns the counselor name (journey owner, else the sender).

## Links
- UAT checklist: [docs/uat/04-send-plan.md](../uat/04-send-plan.md)
- [Mobile plan screen + change-request endpoint](../../../meetta-v3/docs/features/04-send-plan.md)
- [03 Consultation booking](03-consultation-booking.md) · [05 Plan confirmation](05-plan-confirmation.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Plan form", `sendPlan`, `declineChangeRequest`)
- Code: [StudentPlanView.tsx](../../src/features/students/components/StudentPlanView.tsx)
