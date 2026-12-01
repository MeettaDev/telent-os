# 20 — Dashboard metrics

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: none

## Goal
Replace the last admin mocks: dashboard metrics, waiting items and sidebar counts derived from real statuses. The real dashboard shell arrives in [02](02-students.md), and each step from 03 on adds its own queue items; this area adds metrics, waiting items, and counts. Split out of area 13 on 2026-12-01.

## Current state (from code)
**My Work dashboard** — route `src/app/(workspace)/page.tsx` (`/today` redirects) → `MyWorkDashboard.tsx` composing `SummaryMetrics`, `ActionQueue`, `WaitingPanel`, `AppActivityPanel` (`src/features/dashboard/components/`).
- All data from `src/features/dashboard/mocks/my-work-data.ts` (`todayMetrics`, `todayTasks`, `waitingItems`, `appActivities`) plus fixed copy in `en.json` `today.*` (e.g. "Thu, 1 Oct 2026 · 7 things need you"). Not connected to the students store. Test `my-work-data.test.mjs` only checks dictionary keys.
- Sidebar `src/common/components/AppSidebar.tsx`: hardcoded counts `today: 7`, `students: 24`. Dictionary `sidebar.assignedStudents` "42 assigned students" is static.

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 20.1 | Admin | Dashboard metrics, waiting items, and sidebar counts |

### 20.1 Dashboard metrics, waiting items, and sidebar counts

_Details at this step's grill._

## User flow
1. Dashboard shows today's queue derived from real data: reviews waiting (submitted attempts, oldest first, promise date), chat replies waiting ([13](13-inbox.md)), consultations today (03), plans to write (04), journeys with no next action, waiting-on-others with next check dates, and recent student activity (information only).
2. Sidebar counts come from the same queries.

## Data
- Read-only queries over `submission`, `tasks`/`task_steps`, `student_journeys` (`next_check`, `next_actor`, `owner_id`), bookings, plans, `activity`, and chat messages (13).

## API contract
Server reads in `telent-os`:

| Action | Input | Result / errors |
|---|---|---|
| `getMyWork()` | — | metrics, queue, waiting, activity, sidebar counts |

## Rules and edge cases
- Dashboard numbers come only from real status timestamps and agreed rules; never import mock totals (`meetta-system-fixes.md` §21).
- **Open:** "Mine" filter — `student_journeys.owner_id = session user`? (assignment arrives in [15](15-staff-management.md))
- **Open:** dashboard "2-day promise" and review SLA rules.

## Mocks to delete
- Any dashboard mock left after 02 (`src/features/dashboard/mocks/my-work-data.ts` and its test); static numbers/dates in `today.*` copy.
- Hardcoded `count` values in `AppSidebar.tsx`, `sidebar.assignedStudents`.
- Remaining `history` parts of `students-store.ts` (the store should be empty after this area).

## Acceptance checks
- [ ] Dashboard and sidebar counts match DB queries for a seeded journey set.
- [ ] No localStorage stores or mock files remain in `src/features`.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [02 Students](02-students.md) (dashboard shell) · [13 Inbox](13-inbox.md) · [19 Notifications](19-notifications.md)
- `meetta-v3/docs/reference/meetta-system-fixes.md` §21
