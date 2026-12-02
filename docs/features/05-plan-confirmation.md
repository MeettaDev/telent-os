# 05 — Plan confirmation + checklist copy

> Grilled 2026-12-02 (area 05). Build from the decisions below; no new SQL.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/05-plan-confirmation.md)

## Goal
When a student taps **Confirm plan**, the mobile Expo API calls this admin's internal endpoint. One transaction confirms the sent plan version and copies the published master task template into a new student checklist. This doc owns that endpoint and transaction.

## Current state (from code)
- Nothing exists in the admin: no `src/app/api/`, no server code, no DB client (feature 01 adds them).
- Only mock confirmation: the student preview in `StudentPlanView.tsx` calls `savePlan(..., "confirmed")`, which sets the student's school and journey step in the zustand store. No tasks are created.
- DB (from `meetta-v3/prisma`): `student_checklists`, `student_checklist_tasks`, `tasks`, `task_steps`, `task_papers` exist and are empty. `student_journeys` has `active_checklist_id`, `previous_checklist_id`, `revision`. Master revision 1 is published (11 tasks, 46 steps, 51 papers per `meetta-v3/docs/reference/task-mock-alignment-plan.md`).
- Template selection lives in the admin: `selectForPlan` in `src/features/task-templates/select.ts` (18.4; all parts of a condition match, any condition is enough, a filtered parent drops descendants). Publisher lock: `pg_advisory_xact_lock(hashtext('meetta-task-template'))` in `meetta-v3/prisma/task-templates/publish-task-templates.ts`.
- Old doc `admin-plan-confirmation-api.md` assumes existing consultation pages; they were removed in the Nov 17 redesign. The endpoint design itself is unaffected.

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 05.1 | Admin | Confirm service: internal endpoint for the app, staff Confirm for student, checklist copy |
| 05.2 | Mobile | Confirm plan |
| 05.3 | Mobile | Request a change |
| 05.4 | Admin | Change requests: decline or send a replacement; Change requests tile |

### 05.1 Confirm service, internal endpoint, staff confirmation

**Scope.** One server-only service in the admin (`src/lib/server/plan-confirmation.ts`, + test) that, in one transaction, confirms the journey's sent plan version and copies the published template into a new student checklist. Two callers: the internal endpoint `POST /api/internal/consultation/confirm-plan` (Expo, `Authorization: Bearer ADMIN_CONFIRMATION_TOKEN`, constant-time compare, `{ journeyId, expectedPlanVersion, studentId }`) records `confirmation_method = 'student_acceptance'`, `confirmed_by` = the student; and a staff action **Confirm for student** on the plan page (all staff, a required "Student agreed in person" tick) records `'admin_confirmation'`, `confirmed_by` = the staff member.

**Transaction (all-or-nothing):** lock the journey row (`FOR UPDATE`), check the student; idempotency — an active checklist for `(journey_id, expectedPlanVersion)` returns its ids; require the plan `sent` at that version, a completed booking on the journey, its program not retired, its route matching the plan and active, and the plan's visa active (a program's own `visa_id`, when set, must equal the plan's visa — no catalog program has one yet, so staff's pick from 04 stands), and no pending change request for that version (the plan page's "change pending" uses the same rule); take `pg_advisory_xact_lock(hashtext('meetta-task-template'))` and read the published revision (`task_template_master.revision`, 6 today) and its rows; select with `selectForPlan` (18.4 — route, visa, university, program; a filtered parent drops descendants and papers); insert `student_checklists` (`booking_id`, `plan_version`, route/visa/program ids, `template_revision`, `plan_snapshot` = the plan row, `assigned_by` = confirmer, `assignment_reason` = `plan_confirmed` or `plan_replacement`), `tasks`, `task_steps` (new uuids, `parent_step_id` remapped), `task_papers`, `student_checklist_tasks`; set the plan `confirmed` + `confirmed_at/by/method`; move journey pointers (`previous_checklist_id ← active`, `active ← new`, `revision + 1`) and, since 06.2, `current_stage` (first stage with a required task not completed, else `study`). Initial status (one rule, applied top-down):
- Consultation-stage tasks and all their steps are `completed`.
- Any other task or step is `current` when its parent (task, or parent step) is open and every one of its own prerequisites is met; otherwise `locked`.
- A prerequisite is met when its key is already `completed`, **or when that key was left out of this copy by `selectForPlan`** (it doesn't apply to this plan, so it can't block).
- A parent whose completion is "children" opens on its own prerequisites; its children don't keep it locked (they only decide when it completes, in 06).
- Worked example (revision 6): `university-application` waits on `passport-copy`, `photo-x2`, `legalized-papers` and `topik`, so it starts `locked`; `passport-copy` waits only on `plan-confirmed` (consultation, completed), so it starts `current` with its first steps `current`. If a later revision limits `topik` to some routes and a plan's route matches none of its steps, `topik` isn't copied and `university-application` waits only on the other three.
- Two confirms at once are serialised by the journey row lock (then the plan row lock), with unique `(journey_id, plan_version)` as a backstop; proven with unit tests on a fake store, not with two live Neon transactions.

Staff **Confirm for student** is refused with `CHANGE_PENDING` while a request is open; staff decline it (05.4) or send a replacement first.

**Codes:** `INVALID_REQUEST` 400, `UNAUTHORIZED` 401, `NOT_FOUND` 404, `STALE_PLAN`, `PLAN_NOT_SENT`, `CHANGE_PENDING`, `BOOKING_INCOMPLETE`, `OFFERING_UNAVAILABLE` 409; 5xx retryable. The token is server-only on both sides and never logged.

**Acceptance.**
- [ ] Tested first: happy path, exact retry returns the same ids, two concurrent confirms → one checklist, wrong student 404, bad token 401, stale version, pending change, no completed booking, retired program, forced failure rolls back everything; proven on Neon in rolled-back transactions.
- [ ] Checklist rows match `selectForPlan` for the plan; nested parents remapped; papers present.
- [ ] Staff **Confirm for student** creates the same checklist with `admin_confirmation`.
- [ ] Booking, sending a plan and change requests create zero checklists.

### 05.4 Change requests in the admin; replacement; dashboard tile

**Scope.** On the plan page, a pending change request shows above the form (reason, message, requested backup if any, source version, when). **Decline** with a **Message to student** (required, ≤ 500, staff are told the student will read it) sets it `declined`, `resolved_by/at`, `resolution_note`; the app shows "Your counselor kept your plan:" with that message, and the student may then confirm the same version. Internal notes stay on the student's case notes, never here. **Prepare replacement** unlocks the form on a confirmed plan (a sent plan is editable already); **Send** saves version N+1 (`sent`) and in the same statement marks the pending request `approved`. The plan page shows any pending request on the journey (so staff can always decline it); `changePending` (gates Confirm for student) means a pending request on the current version. There is no `changeRequested` plan status any more. `student_plans` is one row per journey, so sending N+1 over a confirmed plan sets it `sent` at N+1 and clears `confirmed_at/by/method` (N is kept in its checklist's `plan_snapshot`). The journey's active checklist stays active, and the app opens tasks from **an active checklist on the journey**, not from the plan status, so the student keeps working while reviewing N+1 (lead decision at 05.4 build; meetta-v3 exposes `hasChecklist` in `GET /api/consultation`). The old checklist stays active until the student (or staff) confirms N+1, which creates a new checklist (05.1) and keeps the old one read-only as previous. Sending N+1 sets any pending request on the journey to `approved` with `promoted_plan_version` = N+1; approve happens only together with N+1, never alone (lead, 05.3 review). My Work gains a **Change requests** tile (open requests) linking to `/students?changes=1`.

**Acceptance.**
- [ ] A mobile change request appears on the plan page; Decline lets the student confirm the same version; a replacement resolves the request and the student sees N+1.
- [ ] Confirming N+1 makes a new active checklist; the previous one is untouched.
- [ ] The tile count equals the filtered list.

## User flow
1. Student taps **Confirm plan** on version N (mobile).
2. Expo `POST /api/consultation/confirm-plan` verifies the Better Auth session and calls this endpoint with the student ID from that session.
3. Admin runs the confirmation transaction and returns the checklist.
4. Mobile refreshes and opens Documents. On timeout, the student stays on the plan and retries the same version.
5. For a replacement plan (feature 04), the same flow creates a new checklist; the old one becomes previous and read-only.

## Data
| Table | Written |
| --- | --- |
| `student_plans` | `status = confirmed`, `confirmed_by` (student `users.id`), `confirmed_at`, `confirmation_method` |
| `student_checklists` | `journey_id`, `booking_id`, `plan_version`, `route_id`, `visa_id`, `university_program_id`, `template_revision`, `plan_snapshot` (full plan), `assigned_by`, `assignment_reason`; unique `(journey_id, plan_version)` |
| `tasks`, `task_steps`, `task_papers` | Copies of selected template rows with new UUIDs; `task_steps.parent_step_id` remapped to new parent IDs; `status` starts `locked`/`current` per prerequisites |
| `student_checklist_tasks` | Membership `(checklist_id, task_key) → task_id` |
| `student_journeys` | `previous_checklist_id ← active_checklist_id`, `active_checklist_id ← new`, `revision + 1` |

Reads: `task_template_master.revision`, `tasks_template`, `task_steps_template`, `task_papers_template`, `booking`, `university_programs`, `route_change_requests`.

## API contract
`POST /api/internal/consultation/confirm-plan` — `src/app/api/internal/consultation/confirm-plan/route.ts`, Node.js runtime, thin; transaction in a server-only service (e.g. `src/features/consultations/server/confirm-plan.ts` or `src/lib/server/`).

- Auth: `Authorization: Bearer <ADMIN_CONFIRMATION_TOKEN>`, compared in constant time. Token lives only in server env on both deployments (Expo: `ADMIN_API_BASE_URL` + `ADMIN_CONFIRMATION_TOKEN`); never `NEXT_PUBLIC_*`/`EXPO_PUBLIC_*`, never logged. Expo calls a fixed HTTPS origin and rejects redirects. Separate tokens per environment.
- Request: `{ "journeyId": "journey-test-01", "expectedPlanVersion": 1, "studentId": 42 }` (`studentId` comes only from the verified Expo session).
- Response `200` (new assignment and retry, same shape): `{ "checklistId": "<uuid>", "planVersion": 1, "templateRevision": 1 }`

| Status | Body `code` | When |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | Body fails zod |
| 401 | `UNAUTHORIZED` | Missing/wrong token |
| 404 | `NOT_FOUND` | Journey missing or not owned by `studentId` |
| 409 | `STALE_PLAN` | `expectedPlanVersion` ≠ current plan version |
| 409 | `PLAN_NOT_SENT` | Plan not `sent` (and not already confirmed at this version) |
| 409 | `CHANGE_PENDING` | Pending change request for this version |
| 409 | `BOOKING_INCOMPLETE` | Plan's booking not `completed` for this journey |
| 409 | `OFFERING_UNAVAILABLE` | Offering inactive or route/visa mismatch |
| 5xx / timeout | — | Retryable; Expo retries the same version |

Expo maps codes to localized messages (mobile doc).

## Rules and edge cases
Transaction steps (all-or-nothing; commit before responding):
1. Validate input; `SELECT … FOR UPDATE` the journey; check `student_id`.
2. Idempotency: if a checklist for `(journey_id, expectedPlanVersion)` exists and is active, return it. A stale version returns `STALE_PLAN` even when its old checklist exists; an archived checklist is never reactivated.
3. Require sent plan, completed same-journey booking (`student_plans.booking_id`), valid active offering with stored route + visa, no pending change request for that version (a declined request does not block).
4. Take `pg_advisory_xact_lock(hashtext('meetta-task-template'))` (shared with the publisher), read master revision and template rows consistently.
5. Select steps by applicability (parent filtered ⇒ descendants and papers dropped), then papers; validate prerequisites after selection. Mark consultation milestones completed so Documents prerequisites resolve.
6. Insert checklist, tasks, steps (remap parents), papers, memberships; update plan confirmation fields; move journey pointers.
- Concurrency: the journey row lock plus unique `(journey_id, plan_version)` make concurrent confirms return one checklist ID.
- Lost response after commit: the retry hits step 2 and returns the same IDs.
- Replacement: new checklist starts with fresh progress; prior checklist, its tasks, and its `plan_snapshot` stay intact and read-only. Carry-forward of completed work is out of scope.
- Students confirm; staff cannot confirm in this release (a future staff action may reuse the service).
- **Open:** share selection logic with mobile (`selectTemplates`) by copying into admin with the same tests, or extract a shared module? There is no shared package between repos.
- **Open:** exact initial `status` rules for copied tasks/steps (`current` vs `locked`) and value of `assignment_reason` / `confirmation_method`.
- **Open:** the live Hanyang D-2 offering has no visa — fix the catalog row before using it in tests.

## Mocks to delete
- Mock confirm path: `savePlan(..., "confirmed")` handling in `students-store.ts` (school/journeyStep side effects) — removed with the preview buttons in feature 04

## Acceptance checks
- [ ] Service and route written test-first against PostgreSQL: happy path, exact retry, two concurrent confirms → one checklist, simulated lost response, wrong student (404), bad token (401), stale version, pending change, incomplete booking, offering without visa, forced insert failure rolls back everything.
- [ ] Yonsei D-4 fixture: checklist rows match the mobile preview selection; nested parents remapped; repeatable paper rows present.
- [ ] Replacement: new checklist active, previous pointer set, old rows untouched.
- [ ] Booking, sending a plan, and change requests create zero checklists.
- [ ] Token never appears in client bundles or logs (`rg ADMIN_CONFIRMATION_TOKEN .next/static` empty).
- [ ] Mobile end-to-end confirm on a test account; lint, typecheck, build, test pass.

## Decisions from grilling

- 2026-12-01 (area 18 grill, user's call): the published master template is copied into a student's tasks at plan confirmation, only the parts whose applicability matches the confirmed plan; the copy runs in the admin backend, called by the Expo server with the server-only `ADMIN_CONFIRMATION_TOKEN`.
- 2026-12-02 area grill:
  1. **Q1 Staff can confirm.** Besides the student in the app, staff can **Confirm for student** on the plan page for a student who agreed in person (`admin_confirmation`, `confirmed_by` = staff). Worked example: Ko Aung agrees to his plan in the office; staff tick "agreed in person" and confirm; his checklist is created; when he opens the app later the plan shows confirmed.
  2. **Q2 Replacement progress.** A replacement plan's checklist starts fresh; the previous checklist stays intact and read-only. Whether completed work carries over is decided in area 06, when progress exists. Worked example: Aye Aye confirms v1 (Hanyang), later asks to change school; staff send v2 (Busan); she confirms v2 → a new checklist for Busan, v1's kept as history; 06 decides whether her passport upload moves across.
  3. **Q3 Design.** Existing screens: the mobile plan screen gets back Confirm plan and Request a change (the old request form restored, plus an optional backup picker from the plan's backups); the admin plan page gets the change-request box with Decline / Prepare replacement and Confirm for student; My Work gets a Change requests tile.
  4. **Decline note is for the student** (user, 2026-12-02): the field is labelled "Message to student" and shown in the app; nothing staff-only goes in it.
  5. **Lead decisions.** No new SQL; the copy uses the currently published revision and records it; initial statuses as in 05.1 (a prerequisite the plan leaves out counts as met; "children" parents open on their own prerequisites); the app shows "Confirmed by your counselor" for a staff confirmation; "finished" is handled like any change request (closing a journey is later); messages ≤ 2000, one open request per student, students can't withdraw a request; dev `ADMIN_CONFIRMATION_TOKEN` / `ADMIN_API_BASE_URL` generated into both env files (names in `.env.example`); selection shares `selectForPlan` from 18.4 (admin only — the app doesn't preview selection).

## Links
- [Mobile confirm + change-request endpoints](../../../meetta-v3/docs/features/05-plan-confirmation.md)
- [Mobile master template](../../../meetta-v3/docs/features/00-task-templates.md)
- [04 Send plan](04-send-plan.md) · [06 Process view](06-checklist-process-view.md)
- Source: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Confirmation transaction", "Expo-to-admin authentication", "Internal confirmation wire contract")
