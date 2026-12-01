# 05 — Plan confirmation + checklist copy

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/05-plan-confirmation.md)

## Goal
When a student taps **Confirm plan**, the mobile Expo API calls this admin's internal endpoint. One transaction confirms the sent plan version and copies the published master task template into a new student checklist. This doc owns that endpoint and transaction.

## Current state (from code)
- Nothing exists in the admin: no `src/app/api/`, no server code, no DB client (feature 01 adds them).
- Only mock confirmation: the student preview in `StudentPlanView.tsx` calls `savePlan(..., "confirmed")`, which sets the student's school and journey step in the zustand store. No tasks are created.
- DB (from `meetta-v3/prisma`): `student_checklists`, `student_checklist_tasks`, `tasks`, `task_steps`, `task_papers` exist and are empty. `student_journeys` has `active_checklist_id`, `previous_checklist_id`, `revision`. Master revision 1 is published (11 tasks, 46 steps, 51 papers per `meetta-v3/docs/reference/task-mock-alignment-plan.md`).
- Template selection already exists in mobile: `selectTemplates` + `validateMaster` in `meetta-v3/server/task-templates/preview.ts` (applicability matched on `{ routeId, visaId, universityProgramId }`; filtered parent drops descendants). Publisher lock: `pg_advisory_xact_lock(hashtext('meetta-task-template'))` in `meetta-v3/prisma/task-templates/publish-task-templates.ts`.
- Old doc `admin-plan-confirmation-api.md` assumes existing consultation pages; they were removed in the Nov 17 redesign. The endpoint design itself is unaffected.

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 05.1 | Admin | Internal confirm endpoint and checklist copy, with template selection available to the admin |
| 05.2 | Mobile | Confirm plan |
| 05.3 | Mobile | Request a change |
| 05.4 | Admin | Decline a change request or send a replacement (adds a dashboard item) |

### 05.1 Internal confirm endpoint and checklist copy, with template selection available to the admin

_Details at this step's grill._

### 05.4 Decline a change request or send a replacement

_Details at this step's grill._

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

- 2026-12-01 (area 18 grill, user's call): the master task template is copied into a student's tasks at plan confirmation, and only the parts whose applicability matches the confirmed plan (route, visa, university program). The copy runs in the admin backend; the Expo server calls the admin's internal endpoint with the server-only `ADMIN_CONFIRMATION_TOKEN` (known only to the two backends). Kept in area 05 (needs journeys from 03 and plans from 04). The rest of this feature still gets its own grill.

## Links
- [Mobile confirm + change-request endpoints](../../../meetta-v3/docs/features/05-plan-confirmation.md)
- [Mobile master template](../../../meetta-v3/docs/features/00-task-templates.md)
- [04 Send plan](04-send-plan.md) · [06 Process view](06-checklist-process-view.md)
- Source: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Confirmation transaction", "Expo-to-admin authentication", "Internal confirmation wire contract")
