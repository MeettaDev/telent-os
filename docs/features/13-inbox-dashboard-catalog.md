# 13 — Inbox, dashboard, catalog editing, notifications

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile chat & notifications](../../../meetta-v3/docs/features/13-chat-notifications.md) · [mobile university catalog](../../../meetta-v3/docs/features/00-university-catalog.md)

## Goal
Replace the last admin mocks: a real staff inbox over student chat, a My Work dashboard and sidebar counts derived from real statuses, editable university catalog records in the shared DB, and staff notifications.

## Current state (from code)
**Inbox** — route `src/app/(workspace)/inbox/page.tsx` → `src/features/inbox/components/InboxView.tsx`.
- Threads = fixture `inboxThreads` (`src/features/inbox/mocks/inbox-data.ts`: 5 student IDs, `waiting` flags, fixed times) ∪ students with messages in `students-store.ts`. Incoming student texts are dictionary fixtures (`inboxWorkspace.incoming.*`). Filters `waiting | all | mine` ("mine" = counselor and `owner === "H"`, hardcoded).
- Composer + templates; actions: `InboxFileSheet.tsx` (ask for father's NRC / passport / photo / other named file, due date, message, 10 s undo via `requestInboxFile`), `InboxCallSheet.tsx` (30-min call, `online|office`, host, slot clash check `isCallSlotTaken` in `src/features/students/lib/student-workflow.ts`), `InboxActionDialog.tsx` (share guide `passport|topik|consultation`).
- Messages (`messageSchema`: text, author, optional `file|call|guide` action) live only in localStorage. Students always see sender "Meetta".

**My Work dashboard** — route `src/app/(workspace)/page.tsx` (`/today` redirects) → `MyWorkDashboard.tsx` composing `SummaryMetrics`, `ActionQueue`, `WaitingPanel`, `AppActivityPanel` (`src/features/dashboard/components/`).
- All data from `src/features/dashboard/mocks/my-work-data.ts` (`todayMetrics`, `todayTasks`, `waitingItems`, `appActivities`) plus fixed copy in `en.json` `today.*` (e.g. "Thu, 1 Oct 2026 · 7 things need you"). Not connected to the students store. Test `my-work-data.test.mjs` only checks dictionary keys.
- Sidebar `src/common/components/AppSidebar.tsx`: hardcoded counts `today: 7`, `students: 24`; inbox badge = `waitingCount()` from the fixture. Dictionary `sidebar.assignedStudents` "42 assigned students" is static.

**Universities** — routes `universities/` and `universities/[universityId]` → `UniversitiesView.tsx`, `UniversityDetail.tsx`, `UniversityDialogs.tsx` (create/edit university, add program; no delete).
- Store `src/features/universities/stores/universities-store.ts`, localStorage key `meetta-universities-v1`, seeded from `mocks/university-data.ts` (e.g. `kunjang`). Schema in `university-record.ts`: name, city, summary, intake, application window, TOPIK, bank proof, `checkedOn`/`source`/`guidelineUrl`, milestones, requirements, contacts, programs (track, visa, length, seats, career), student `assignments`, version `history`. Optimistic version check (`stale`) and duplicate-name check. Status `draft | verified | recheck` (6 months after `checkedOn`).

**Notifications** — `src/common/components/AppHeader.tsx` bell button with hardcoded badge `5` (admin) / `3`; no handler, no list.

**DB / mobile** — mobile reads the catalog from `universities` (`catalog_key`, `catalog_details` jsonb) joined to `routes` (`meetta-v3/server/catalog/universities.ts`, `GET /api/universities`). Rows were published from mobile fixtures by `meetta-v3/prisma/university-catalog.ts` (12 listings; repeatable import that removes/retires non-fixture rows). `catalog_details` fields (location, ownership, region, majors, program, tuition, financialProof) differ from the admin record fields. Offerings live in `university_programs`, `departments`, `university_assignments`. No message, notification or device tables exist in Prisma; the dbml plans a `message` table.

## User flow
1. Inbox lists real threads per journey, newest first, with "waiting" = last message from the student and unanswered.
2. Staff reply, ask for a file (creates/updates a real task request, 07–11), book a call (03 booking), or share a guide; the student sees "Meetta".
3. Dashboard shows today's queue derived from real data: reviews waiting (submitted attempts, oldest first, promise date), chat replies waiting, consultations today (03), plans to write (04), journeys with no next action, waiting-on-others with next check dates, and recent student activity (information only).
4. Sidebar and bell counts come from the same queries.
5. Staff edit a university or add a program; the change saves to the shared DB with a new version and author; mobile shows it after refetch.
6. Bell lists staff notifications (new submission, new student message, change request) and links to the item.

## Data
- Chat: **Proposed additive** `messages` table per dbml (`journey_id`, `sender_id`, `body`, `action` jsonb with kind `file|call|guide`, `created_at`, client idempotency key). Owned by [mobile 13](../../../meetta-v3/docs/features/13-chat-notifications.md).
- Dashboard: read-only queries over `submission`, `tasks`/`task_steps`, `student_journeys` (`next_check`, `next_actor`, `owner_id`), bookings, plans, `activity`.
- Catalog: `universities` (+ `catalog_details`), `university_programs`, `programs`, `routes`, `visas`, `departments`. Admin-only fields (milestones, requirements, contacts, `checkedOn`, `source`, `guidelineUrl`) need a home: **Open:** extend `catalog_details` jsonb or a new admin column.
- **Proposed additive:** `universities.version int` and `updated_by`/`updated_at` for optimistic edits; edit history in `activity`.
- Notifications: **Open:** staff notifications as a query over `activity` (no table) vs a `notifications` table with read state.

## API contract
Server Actions / reads in `telent-os`:

| Action | Input | Result / errors |
|---|---|---|
| `listThreads(filter)` | `waiting \| all \| mine` | threads with last message, waiting flag |
| `sendStaffMessage` | `{ journeyId, body, action?, idempotencyKey }` | `{ messageId }` · `UNAUTHORIZED`, `INVALID_ACTION`, `SLOT_TAKEN` |
| `getMyWork()` | — | metrics, queue, waiting, activity, sidebar counts |
| `saveUniversity` | `{ id?, expectedVersion?, fields, note }` | `{ id, version }` · `STALE_VERSION`, `DUPLICATE_NAME`, `INVALID` |
| `addProgram` | `{ universityId, expectedVersion, program, note }` | `{ version }` · `STALE_VERSION`, `DUPLICATE_PROGRAM` |
| `listNotifications()` / `markRead(ids)` | — | depends on the open data choice |

Student-side chat endpoints and push delivery: [mobile 13](../../../meetta-v3/docs/features/13-chat-notifications.md). Public catalog read `GET /api/universities`: [mobile catalog](../../../meetta-v3/docs/features/00-university-catalog.md).

## Rules and edge cases
- Any staff user can read and reply to any thread; author is the session user; students see "Meetta".
- Retried sends with the same idempotency key create one message.
- Dashboard numbers come only from real status timestamps and agreed rules; never import mock totals (`meetta-system-fixes.md` §21).
- Catalog edits use `expectedVersion`; a stale save is rejected, not merged.
- Editing must keep stable `catalog_key`s and must not break plan/assignment references; programs referenced by plans or assignments are retired, not deleted.
- **Open:** which is the source of truth after catalog editing goes live — the fixture import (`meetta-v3/prisma/university-catalog.ts`, which overwrites/retires rows to match fixtures) or admin edits? Rerunning the import must not undo staff edits.
- **Open:** one catalog shape for both apps — map admin fields onto `catalog_details` or change the admin form to the mobile fields?
- **Open:** "Mine" filter — `student_journeys.owner_id = session user`?
- **Open:** dashboard "2-day promise" and review SLA rules.
- **Open:** do staff get email/push, or in-app bell only?

## Mocks to delete
- `src/features/inbox/mocks/inbox-data.ts`; `inboxWorkspace.incoming`, `initialReply*`, `times` fixture keys; fixture branches (`fixture?.key === "may"`) in `InboxView.tsx` / `InboxFileSheet.tsx`.
- `src/features/dashboard/mocks/my-work-data.ts` and its test; static numbers/dates in `today.*` copy.
- Hardcoded `count` values in `AppSidebar.tsx`, `sidebar.assignedStudents`, bell badge in `AppHeader.tsx`.
- `src/features/universities/mocks/university-data.ts` and the localStorage store `universities-store.ts`.
- Remaining `messages`/`history` parts of `students-store.ts` (the store should be empty after this feature).

## Acceptance checks
- [ ] Inbox shows real threads; a staff reply appears in the mobile chat as "Meetta"; a retried send does not duplicate.
- [ ] File request from the inbox creates the real task request seen on mobile.
- [ ] Dashboard and sidebar counts match DB queries for a seeded journey set.
- [ ] Editing a university shows on mobile after refetch; two staff editing the same version → second gets `STALE_VERSION`.
- [ ] Rerunning the catalog import does not erase admin edits (per the decided source of truth).
- [ ] Bell count matches unread notifications.
- [ ] No localStorage stores or mock files remain in `src/features`.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile 13](../../../meetta-v3/docs/features/13-chat-notifications.md) · [Mobile 00 catalog](../../../meetta-v3/docs/features/00-university-catalog.md)
- [03 Consultation booking](03-consultation-booking.md) (call booking) · [07 Passport review](07-passport-review.md) (file requests)
- `meetta-v3/docs/reference/meetta-system-fixes.md` §16, §21 · `meetta-v3/docs/reference/meetta.dbml` (`message`)
