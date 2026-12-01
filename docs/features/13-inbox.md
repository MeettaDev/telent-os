# 13 — Inbox

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile chat](../../../meetta-v3/docs/features/13-chat.md)

## Goal
A real staff inbox over student chat. Every student has a chat from the moment their account is registered.

## Current state (from code)
**Inbox** — route `src/app/(workspace)/inbox/page.tsx` → `src/features/inbox/components/InboxView.tsx`.
- Threads = fixture `inboxThreads` (`src/features/inbox/mocks/inbox-data.ts`: 5 student IDs, `waiting` flags, fixed times) ∪ students with messages in `students-store.ts`. Incoming student texts are dictionary fixtures (`inboxWorkspace.incoming.*`). Filters `waiting | all | mine` ("mine" = counselor and `owner === "H"`, hardcoded).
- Composer + templates; actions: `InboxFileSheet.tsx` (ask for father's NRC / passport / photo / other named file, due date, message, 10 s undo via `requestInboxFile`), `InboxCallSheet.tsx` (30-min call, `online|office`, host, slot clash check `isCallSlotTaken` in `src/features/students/lib/student-workflow.ts`), `InboxActionDialog.tsx` (share guide `passport|topik|consultation`).
- Messages (`messageSchema`: text, author, optional `file|call|guide` action) live only in localStorage. Students always see sender "Meetta".
- Sidebar inbox badge = `waitingCount()` from the fixture.

**DB** — No message tables exist in Prisma; the dbml plans a `message` table.

## Steps

The ordered step list lives in [13-chat.md](../../../meetta-v3/docs/features/13-chat.md#steps). This doc details steps 13.1, 13.2, 13.3.

### 13.1 Text chat

Decisions: [mobile 13.1](../../../meetta-v3/docs/features/13-chat.md#131-text-chat).

### 13.2 Event lines, file and call actions

_Details at this step's grill._

### 13.3 Guides and templates

_Details at this step's grill._

## User flow
1. Inbox lists real threads per journey, newest first, with "waiting" = last message from the student and unanswered.
2. Staff reply, ask for a file (creates/updates a real task request, 07–11), book a call (03 booking), or share a guide; the student sees "Meetta".
3. The sidebar inbox badge counts waiting threads.

## Data
- Chat runs on Stream Chat (no chat tables in Neon); actions in 13.2 become messages with custom data. Model: [mobile 13.1](../../../meetta-v3/docs/features/13-chat.md#131-text-chat).

## API contract
Server Actions / reads in `telent-os`:

| Action | Input | Result / errors |
|---|---|---|
| `listThreads(filter)` | `waiting \| all \| mine` | threads with last message, waiting flag |
| `sendStaffMessage` | `{ journeyId, body, action?, idempotencyKey }` | `{ messageId }` · `UNAUTHORIZED`, `INVALID_ACTION`, `SLOT_TAKEN` |

Student-side chat endpoints: [mobile 13](../../../meetta-v3/docs/features/13-chat.md).

## Rules and edge cases
- Any staff user can read and reply to any thread; author is the session user; students see "Meetta" or the assigned counselor (see decisions).
- Retried sends with the same idempotency key create one message.
- "Mine" filter: the student's journey owner (`student_journeys.owner_id`) is the session user; empty until assignment.

## Mocks to delete
- `src/features/inbox/mocks/inbox-data.ts`; `inboxWorkspace.incoming`, `initialReply*`, `times` fixture keys; fixture branches (`fixture?.key === "may"`) in `InboxView.tsx` / `InboxFileSheet.tsx`.
- Inbox badge from the fixture in `AppSidebar.tsx`.
- `messages` parts of `students-store.ts`.

## Acceptance checks
- [ ] Inbox shows real threads; a staff reply appears in the mobile chat as "Meetta"; a retried send does not duplicate.
- [ ] File request from the inbox creates the real task request seen on mobile.

## Decisions from grilling
- 2026-12-01 · Chat runs on Stream Chat. Both apps keep their own customized screens (designs: mobile Chat tab and admin Inbox screenshots from the grill) on Stream's plain `stream-chat` client, not Stream's UI kits.
- 2026-12-01 · Every student has a chat with Meetta from the moment their account is registered (replaces the earlier "opens at plan confirmation" call). (User's call.)
- 2026-12-01 · The student sees "Meetta" until their journey has an owner, then the assigned counselor ("Hsu Wai · Meetta") with Online for that counselor (any staff before assignment). Any staff member can reply; staff messages show no sender name to the student. (User's call.)
- 2026-12-01 · Text only for now: no photos or files in chat; the user will revisit this later. Documents go through their task's upload step. (User's call.)
- 2026-12-01 · 13.2: when staff send "Ask for a file", the card in the student's chat opens the exact page where the student fixes or uploads that paper. (User's call.)
- 2026-12-01 · 13.1 adds an unread badge on the mobile Chat tab; push for chat messages comes with area 19. (User's call.)
- 2026-12-01 · A new chat starts with a real welcome message from Meetta, sent by the server, in the student's app language, with wording that fits the student's situation (for example account only vs consultation booked). Each message is sent at most once per student and never again, also when the backfill reruns; a sent flag on the Stream channel guards it. Staff messages never make a thread Waiting. (User's call; exact list of situations: see the next decision.)
- 2026-12-01 · Automatic messages are split by step: the once-only welcome is 13.1; the once-only counselor introduction on the student's first booking ("Hi Nang Mya, I'm Hsu Wai. See you on Wednesday at 09:30…") is 13.2 with the other event lines. The backfill applies the same rules, once each. (User's call.)
- 2026-12-01 · The admin Inbox works on phones in 13.1, and from now on every new or changed admin screen must work at phone width (rule in `telent-os/docs/design-system.md`, checked in every grill and ui review). (User's call.)
- 2026-12-01 · Area 13 split into three areas, all kept last: 13 Chat (this inbox), [19 Notifications](19-notifications.md), and [20 Dashboard metrics](20-dashboard-metrics.md). Catalog editing had already moved to [17](17-catalog-management.md). (User's call.)

## Links
- [Mobile 13](../../../meetta-v3/docs/features/13-chat.md) · [19 Notifications](19-notifications.md) · [20 Dashboard metrics](20-dashboard-metrics.md)
- [03 Consultation booking](03-consultation-booking.md) (call booking) · [07 Passport review](07-passport-review.md) (file requests)
- `meetta-v3/docs/reference/meetta-system-fixes.md` §16 · `meetta-v3/docs/reference/meetta.dbml` (`message`)
