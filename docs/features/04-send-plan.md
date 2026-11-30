# 04 — Send plan

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/04-send-plan.md)

## Goal
Staff build a versioned study plan from the real catalog (route + offering, visa checked), linked to a completed booking, and send it to the student. Staff can also decline a student's change request. Sending never creates tasks.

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

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 04.1 | Admin | Plan form: draft and send (removes the staff-side Confirm and Request buttons from the preview) |
| 04.2 | Mobile | Student sees the sent plan |

### 04.1 Plan form

_Details at this step's grill._

## User flow
1. Staff opens the plan from student detail. Server reads `getPlanWorkspace(journeyId)`: student, bookings, current plan, pending change request, catalog options.
2. Staff picks a route, then an offering filtered by that route; the offering's visa shows read-only. Staff fills schedule/start, TOPIK target, why, optional backup offerings, switch conditions, note.
3. Preview shows the exact student-facing plan body.
4. **Send plan** is enabled only with a completed booking (feature 03) and valid inputs. Server validates and saves `status = sent`.
5. Student confirms or requests a change in mobile (features 04/05 mobile).
6. If a change request is pending, it shows above the form (category, message, source version, requested backup). Staff either **Decline** with a short note, or **Prepare replacement** → form prefilled from the current plan → **Send** (version + 1, request resolved).

## Data
| Mock field | Real `student_plans` column |
| --- | --- |
| `university` | `university` label snapshot + `university_program_id` → `university_programs` |
| `program` | `program` label snapshot (from offering's `programs.name`/track) |
| `backup` | `backup` label snapshot; structured keys in `plan_details` |
| `schedule`, `topik`, `why`, `switchIf`, `note` | same-named text columns (`switch_if`) |
| `version`, `status` | `version`, `status` (`plan_status` enum, same values) |
| `changeReason` | `change_reason`; full request in `route_change_requests` |
| — | `route_id` → `routes`, `visa_id` → `visas`, `booking_id` (same-journey FK), `sent_at`, `sent_by` |

- Catalog: `routes` (`code`, `label_key`, `active`), `university_programs` (`route_id`, `visa_id`, `track`, `length`), `visas`.
- Change requests: `route_change_requests` (`source_plan_version`, `category` `route|school|start|finished|other`, `message`, `backup_option_key`, `requested_option`, `status` `pending|approved|declined|superseded`, `resolved_by/at`, `resolution_note`, `promoted_plan_version`). One pending per journey (partial unique index).

## API contract
Mobile endpoints (read plan, create change request) live in the [mobile doc](../../../meetta-v3/docs/features/04-send-plan.md).

Staff server functions (all `requireStaff()`):

| Function | Kind | Input | Output / errors |
| --- | --- | --- | --- |
| `getPlanWorkspace` | Server read | `journeyId` | booking(s), plan, pending request, catalog options |
| `sendPlan` | Server Action | `journeyId`, `bookingId`, `expectedPlanVersion` (`null` for first), form values, `changeRequestId?` | `{ planVersion }` or `{ code }`: `STALE_PLAN`, `BOOKING_INCOMPLETE`, `OFFERING_UNAVAILABLE`, `VISA_MISMATCH`, `CHANGE_NOT_PENDING`, field errors |
| `declineChangeRequest` | Server Action | `journeyId`, `requestId`, `expectedPlanVersion`, `note` | `{ ok }` or `STALE_PLAN`, `CHANGE_NOT_PENDING` |

## Rules and edge cases
- `sendPlan` locks the journey row, then checks: booking belongs to journey and is `completed`; offering is active, its `route_id` equals the chosen route, and it has a non-null `visa_id` (stored as `visa_id`). Reject otherwise.
- Version: first send saves `version = 1`; later sends require `expectedPlanVersion` = current and save current + 1. Mismatch → `STALE_PLAN`; UI reloads latest state and keeps unsent form input.
- Replacement with `changeRequestId`: request must be `pending` for this journey; set `approved`, `promoted_plan_version`, resolver, in the same transaction.
- Decline leaves plan and active checklist unchanged; the student may still confirm the same sent version.
- A confirmed plan + active checklist stay active while a replacement is `sent` (snapshot lives on the checklist, feature 05).
- Staff free text stored as typed; labels derive from the catalog.
- Writes never insert tasks or checklists.
- **Open:** persist drafts in `student_plans` (`status = draft`) or keep drafts local to the page (old plan said local)? A DB draft would overwrite the sent row since there is one row per journey.
- **Open:** what goes into `plan_details` (backup offering keys, start date, structured TOPIK level).
- **Open:** keep dictionary defaults for why/switchIf/note, or start empty.

## Mocks to delete
- Preview **Confirm** / **Request a change** buttons and the change-reason dialog in `StudentPlanView.tsx`
- `plans` slice, `savePlan`, `createPlan`, and `universities` list (`students-store.ts`, `students-data.ts`) and related tests
- `planIsReady` replaced by the server zod schema

## Acceptance checks
- [ ] `sendPlan` / `declineChangeRequest` tested first: no session, booking incomplete, offering without visa (live Hanyang D-2), route mismatch, stale version, replacement resolves request, decline keeps plan.
- [ ] Sending with the Yonsei D-4 fixture shows on mobile as v1.
- [ ] Two tabs: the second send gets the stale-version reload with input kept.
- [ ] Mobile change request appears; decline and replacement both work end to end.
- [ ] `student_checklists` and `tasks` row counts unchanged after any send.
- [ ] en and my; lint, typecheck, build pass.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile plan screen + change-request endpoint](../../../meetta-v3/docs/features/04-send-plan.md)
- [03 Consultation booking](03-consultation-booking.md) · [05 Plan confirmation](05-plan-confirmation.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Plan form", `sendPlan`, `declineChangeRequest`)
- Code: [StudentPlanView.tsx](../../src/features/students/components/StudentPlanView.tsx)
