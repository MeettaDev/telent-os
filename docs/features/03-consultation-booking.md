# 03 — Consultation booking (admin queue)

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/03-consultation-booking.md)

## Goal
Staff see the consultations students booked in the mobile app and mark a scheduled booking completed. A completed booking unlocks sending a plan (feature 04).

## Current state (from code)
- No consultation pages. The Nov 17 redesign (`d09f3b9 feat: redesign counselor workspace`) removed the consultation routes that `meetta-v3/docs/reference/admin-plan-confirmation-api.md` assumes ("Use the existing consultation pages").
- Leftover traces: `sidebar.consultations`, `today.openQueue`, `today.todayConsultations` keys in `src/common/i18n/dictionaries/en.json` (unused in components); "consultations" count tile (hard-coded `count: 2`) in `src/features/dashboard/mocks/my-work-data.ts` shown by `SummaryMetrics.tsx`.
- Consultation as mock data only:
  - `intake.consultation` (`inquiry | scheduled | completed`) on staff-created students (`AddStudentDialog.tsx`, `lib/student-intake.ts`), shown in `StudentDetailSidebar.tsx` and as a status in `StudentsTable.tsx`.
  - Inbox "call" booking (`InboxCallSheet.tsx`, `mode: online | office`, `host`, slot clash check `isCallSlotTaken` in `lib/student-workflow.ts`) stored as chat messages in the zustand store.
- DB (from `meetta-v3/prisma/consultation/booking.prisma`): `booking` table exists and is empty. Nothing writes it yet.

## Steps

The ordered step list lives in [03-consultation-booking.md](../../../meetta-v3/docs/features/03-consultation-booking.md#steps). This doc details steps 03.4, 03.5.

### 03.4 Consultation queue

_Details at this step's grill._

### 03.5 Mark a booking complete

_Details at this step's grill._

## User flow
1. Student books (or cancels) a consultation in the mobile app (mobile doc).
2. Staff opens the queue and sees upcoming and past bookings: Yangon date/time, mode, meeting link, student, owner, booking status, plan status.
3. Staff filters by status and date range, searches by student name, pages through results.
4. Staff opens the student detail from a row.
5. After the meeting, staff clicks **Mark complete** on a `scheduled` (or `delayed`) booking. The row shows completed by/at.
6. Plan form (feature 04) enables **Send plan** once a completed booking exists.

**Open:** where the queue lives — options: (a) a new `/consultations` workspace route with a sidebar item (dictionary key already exists), (b) a "Consultations" filter/tab on `/students`, (c) the My Work dashboard tile linking to (a) or (b). Completion control sits on student detail either way.

## Data
| Table | Fields |
| --- | --- |
| `booking` | `id` (uuid), `journey_id`, `mode`, `meeting_link`, `starts_at` (timestamptz), `timezone` (default `Asia/Yangon`), `status` (`scheduled | delayed | completed | cancelled | no_show`), `completed_at`, `completed_by` → `users.id` |
| `student_journeys` | `student_id`, `owner_id`, `revision` (lock target) |
| `student_plans` | `status`, `version` for the queue's plan column |

- Partial unique indexes (per `meetta-v3/docs/history.md`, 2026-11-27): one open booking per journey, one open booking per shared consultation time.

## API contract
Booking create/cancel endpoints are mobile: see [mobile doc](../../../meetta-v3/docs/features/03-consultation-booking.md).

Staff server functions (all call `requireStaff()`):

| Function | Kind | Input | Behavior / output |
| --- | --- | --- | --- |
| `listConsultations` | Server read | `from?`, `to?`, `status?`, `query?`, `cursor?` | Rows ordered by `starts_at, id`; selects only queue fields; `nextCursor`. |
| `completeBooking` | Server Action | `journeyId`, `bookingId` | Lock journey row; booking must belong to journey; `scheduled`/`delayed` → `completed` with session staff ID and `now()`. |

Errors returned as `{ code }`: `NOT_FOUND` (booking not in journey), `BOOKING_CLOSED` (`cancelled`/`no_show`), `FORBIDDEN`.

## Rules and edge cases
- Retry of `completeBooking` on an already completed booking returns the existing record (idempotent), not an error.
- Cancelled and no-show bookings cannot be completed.
- Times display in `Asia/Yangon`; store UTC.
- Completing a booking creates no plan, checklist, or tasks.
- Queue states: loading, empty, retry on error. Server pagination.
- **Open:** do staff also set `no_show` / `delayed`, or reschedule, in this feature?
- **Open:** who is the consultation host/owner — `student_journeys.owner_id`, or a field on `booking`?
- Scope: all staff see every booking (decided in 01); assignment and the "Mine" filter come in [15](15-staff-management.md).

## Mocks to delete
- "consultations" metric in `src/features/dashboard/mocks/my-work-data.ts` (replace with a real count or remove)
- `intake.consultation` handling once feature 02 decides intake (`AddStudentDialog.tsx`, `StudentDetailSidebar.tsx`, `StudentsTable.tsx`)
- Inbox call booking (`InboxCallSheet.tsx`, `isCallSlotTaken`) if it duplicates real booking — **Open:** keep for chat (feature 13) or remove

## Acceptance checks
- [ ] `listConsultations` and `completeBooking` tested first: permission denial, wrong journey, cancelled booking, idempotent retry.
- [ ] A booking made in the mobile app appears in the queue with Yangon time.
- [ ] Mark complete persists `completed_by` = signed-in staff and survives reload.
- [ ] Mobile cancellation shows as cancelled; complete is disabled.
- [ ] No checklist rows created (`student_checklists` count unchanged).
- [ ] en and my; lint, typecheck, build pass.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile booking/cancel + endpoints](../../../meetta-v3/docs/features/03-consultation-booking.md)
- [02 Students](02-students.md) · [04 Send plan](04-send-plan.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Admin screens and forms", "Staff reads and actions")
