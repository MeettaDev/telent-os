# 19 — Notifications

Platform: Admin (`telent-os`) · Other side: [mobile notifications](../../../meetta-v3/docs/features/19-notifications.md)

## Goal
A real staff bell, and a confirm modal with **Notify the student** on the staff actions that reach a student. Split out of area 13 on 2026-12-01. Grilled 2026-12-09.

## Current state (from code)
**Notifications** — `src/common/components/AppHeader.tsx` bell button with hardcoded badge `5` (admin) / `3`; no handler, no list.

**DB** — No notification tables. Chat event lines are posted silently by `src/lib/server/chat-events.ts` after each write commits.

## Steps

> **Changed by 27.1 (2026-12-15):** staff-action pushes go through `src/lib/server/student-push.ts` (our Firebase sender) after commit; `postChatEvent` lines are always silent. See [27](27-direct-pushes-remind.md).

The ordered step list, the events table, the push rule, the SQL and the decisions live in [mobile 19](../../../meetta-v3/docs/features/19-notifications.md#steps). This doc details the admin side of step 19.1.

### 19.1 Notifications

**Base commits:** meetta-v3 `6e43db4`, telent-os `14e7c6a` (`dev`, 2026-12-09).

#### Confirm modal with Notify the student

- Shown on: attempt **Approve** and **Fix**, every paper's **Approve** and **Fix**, **Mark completed** and **No-show** (student page outcome and the Consultations page), and **Decline** of a plan change request.
- Where the action already opens a dialog (Fix reasons, Record outcome, Decline), the tickbox goes into that dialog: no second modal. Otherwise a small confirm dialog reusing the existing `AlertDialog` pattern of the 15/21 dialogs.
- Copy: title "Mark as {status}?", body "Are you sure you want to mark this {status}?", tickbox **Notify the student** (unticked by default), helper "Sends a push notification to the student's phone.", buttons **Cancel** and the action's own label (**Approve**, **Ask to fix**, **Mark completed**, **Mark no-show**, **Decline**).
- The action receives `notifyStudent: boolean` (zod). Attempt decisions store it on the notification (`notified`); paper decisions store it on `submission_reviews.notify_student`; the attempt close pushes once if any paper in it was ticked.
- Plan sent, Book a call and Move always push (no tickbox).
- A replayed action writes no row and posts nothing; its tickbox is ignored.

#### Staff bell

- **Placement (user's call, 2026-12-09):** a **Notifications** row in the sidebar directly above Settings, styled like the Settings link, with the nav-count badge (99+, hidden at 0, "–" when it can't load; collapsed sidebar: icon with a dot). It is a link to a full **Notifications page** `/notifications`: no popover (user's call). `AppHeader` (error pages only) shows no bell.
- **Notifications page** (`src/app/(workspace)/notifications/page.tsx`), laid out like the sibling workspace pages:
  - Header "Notifications" with **Mark all as read** (stored rows up to the newest shown; disabled when nothing is unread).
  - Tabs **Unread** / **All** (default All), kept in the URL (`?show=unread`).
  - **Messages** group at the top (unpaged): one row per student with a waiting message you haven't read, "{student} sent a message", opens that Inbox thread; clears when you read the thread or anyone replies (13.6).
  - Stored rows, newest first, 20 per page with **Load more**: text, student name, time ago (Yangon), unread dot. Clicking marks the row read and opens its target.
  - Empty: "No notifications yet" (Unread tab: "You're all caught up"). Error: "Couldn't load notifications." + **Try again**. Loading: the list skeleton of the sibling pages.
- Refresh: on load, on window focus, every 60 s (TanStack Query `refetchInterval`); actions that create or read rows invalidate the key.
- Recipients (one shared SQL fragment for list, count and mark read): staff rows whose student's journey `owner_id` is the signed-in staff member and active, or, when the student has no active owner, every active staff member. Students deactivated now are left out.
- Message rows come from the same Stream waiting data as the Inbox (`threadOf` in `src/lib/server/inbox.ts`), filtered by the same recipients, counting student-authored messages only, cached 30–60 s per server and shared with Inbox and Today. They clear when staff reply or a staff event follows the student's message (Inbox Waiting rule), and, from [13.6](13-inbox.md#136-unread-message-counts) (user, 2026-12-11), for you once you've read the thread (no unread student messages left for you).
- The bell counts only the staff member's own students (or unowned ones), so it can differ from the area 20 tiles and Inbox counts, which count all students.
- Bell count = stored unread + message rows.

Staff row copy (en, my):

| Event | Text | Opens |
|---|---|---|
| `evidence_received` | "{student} sent {title} for review" | that review |
| `change_requested` | "{student} asked to change their plan" | student plan |
| `booking_student_booked` | "{student} booked a call for {startsAt}" | student page |
| `booking_student_cancelled` | "{student} cancelled their call on {startsAt}" | student page |
| message (computed) | "{student} sent a message" | Inbox thread |

A target that no longer exists opens the student's page.

#### Server Actions and reads

All call `getStaff()` first; `user_id` always comes from the session.

| Action / read | Input | Result |
|---|---|---|
| `GET /api/notifications` (guarded route handler for TanStack) | `?before=<id>&show=unread` | `{ unreadCount, messages: [{ studentId, studentName, lastAt }], items: [{ id, eventCode, studentId, studentName, params, target, createdAt, read }] }` |
| `markNotificationsRead` | `{ ids: string[1..100] }` | inserts `notification_reads` only for ids in the recipient set, `ON CONFLICT DO NOTHING` |
| `markAllNotificationsRead` | `{ upToId }` | same, for every visible row with `id <= upToId` |

#### Writers in telent-os (student rows and chat lines)

`student-plan.ts` (send → CTE branch), `evidence-review-actions.ts` (`decide`, `decidePaper`), `declineChangeRequest`, `inbox-book-call.ts`, `consultation-outcome.ts` (record, reschedule), `consultation-actions.ts` (Complete / No-show: CTE branch of the single UPDATE, guarded to active students). Each writes its row inside its own write and passes `push` to `postChatEvent` (`src/lib/server/chat-events.ts`) after commit. Student deactivation (`student-accounts.ts`) removes the student's Stream devices after commit and deletes their `device_tokens` rows. Dedupe keys and push rules: mobile doc, Events.

#### Files (one editor each)

| Files | Editor |
|---|---|
| `src/lib/server/notifications.ts` (new: recipients fragment, list, mark read, tests), `src/app/api/notifications/route.ts`, the writers above, `src/lib/server/chat-events.ts`, `src/features/inbox/lib/chat-events.ts` (+ tests), `stream-gateway.ts` (device removal), `student-accounts.ts`, `inbox.ts` (shared cache), `prisma db pull` | backend (telent-os) |
| `src/features/notifications/` (new: queries, bell panel, rows), `AppSidebar.tsx` (row above Settings, links to the page), `src/app/(workspace)/notifications/page.tsx`, `AppHeader.tsx` (mock bell removed), the confirm dialog and tickbox in the review, outcome, Consultations and Decline dialogs | ux (flows, states) and ui (layout); ux owns hooks and dialogs' behaviour, ui owns components |
| `src/common/i18n/dictionaries/en.json`, `my.json`: `notifications.*`, `confirmNotify.*` | ux |

#### Acceptance checks
- [ ] Bell count matches the unread list; each row opens its item and marks it read; Mark all read leaves a newer row unread.
- [ ] Student 1286-style worked example: owner A gets the upload row, B and C don't; A deactivated → all active staff see it; B claims → only B.
- [ ] Message rows count student-authored messages only and clear on a staff reply; Stream down → "–" and the stored rows still load.
- [ ] Staff B can't create read state on rows outside their recipient set; a student session gets 401 on the route.
- [ ] Every listed action shows the tickbox unticked; ticked/unticked reaches `postChatEvent` as `push`; plan sent, Book, Move push without a tickbox.
- [ ] Dark mode, Myanmar, 1280 px and 375 px.

### 19.3 Push reliability (admin side)

**Base commit:** telent-os `9819a0d` (`dev`, 2026-12-11). Scope, checks and decisions 17–20 in [mobile 19.3](../../../meetta-v3/docs/features/19-notifications.md#193-push-reliability).

- `postChatEvent` (`src/lib/server/chat-events.ts`) does its Neon reads before the 3 s timer; the limit covers Stream only.
- Every replayed action re-posts its chat event with the same id and the push flag the original action stored: `evidence-review-actions.ts` (attempt and paper), `consultation-outcome.ts` (record, reschedule), `consultation-actions.ts` (Complete, No-show), `student-plan.ts` (send, decline). Replaces 19.1's "a replayed action ... posts nothing"; the retry's tickbox is still ignored.
- Editor: backend (telent-os). No screen changes; Notify the student stays unticked.

## Decisions from grilling
See [mobile 19](../../../meetta-v3/docs/features/19-notifications.md#decisions-from-grilling-2026-12-09). Staff get the in-app bell only; staff browser push is area 22.

## Links
- [Mobile 19](../../../meetta-v3/docs/features/19-notifications.md) · [13 Inbox](13-inbox.md) · [20 Dashboard metrics](20-dashboard-metrics.md)
- `meetta-v3/docs/reference/meetta-system-fixes.md` §21
