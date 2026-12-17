# 13 — Inbox

Platform: Admin (`telent-os`) · Other side: [mobile chat](../../../meetta-v3/docs/features/13-chat.md)

## Goal
A real staff Inbox over every student's group chat. Every student has a chat from the moment their account exists; any staff member reads and replies, and staff see who wrote each message.

## Current state (from code)
**Inbox** — route `src/app/(workspace)/inbox/page.tsx` → `src/features/inbox/components/InboxView.tsx`.
- Threads = fixture `inboxThreads` (`src/features/inbox/mocks/inbox-data.ts`: 5 student IDs, `waiting` flags, fixed times) ∪ students with messages in `students-store.ts`. Incoming student texts are dictionary fixtures (`inboxWorkspace.incoming.*`). Filters `waiting | all | mine` ("mine" = counselor and `owner === "H"`, hardcoded).
- Composer + templates; actions: `InboxFileSheet.tsx`, `InboxCallSheet.tsx`, `InboxActionDialog.tsx` (designs for 13.3 and 13.4).
- Messages (`messageSchema`) live only in localStorage. Students always see sender "Meetta".

**DB** — No message tables; chat lives on Stream.

## Steps

The ordered step list lives in [13-chat.md](../../../meetta-v3/docs/features/13-chat.md#steps) (13.1 group text chat, 13.2 images and files, 13.3 chat cards, 13.4 Ask for a file and Book a call, 13.5 guides and templates). This doc details the admin side.

### 13.1 Group text chat

Model, grants, welcome, access and message states: [mobile 13.1](../../../meetta-v3/docs/features/13-chat.md#131-group-text-chat). Design: `meetta/chat-admin.png`, first frame.

**Who and where**

- Route `/inbox`, sidebar label "Inbox". Every active staff member (`admin`, `super_admin`) sees every thread and can reply; no student is hidden from any staff member. Students never reach it.
- Staff connect to Stream on every workspace page (one client, loaded once in the workspace shell), so "Online" on mobile means a staff member has the admin open.

**Thread list (left column)**

- Pills: **Waiting N** (the student sent the last message; system and staff messages never count, and a status line a staff member caused after it, such as booked, plan sent or paper approved, answers the student and ends Waiting; so does a staff reaction made after it), **All**, **Mine** (the student's journey owner is the session user, from 15.3; empty until assigned). Waiting is the default.
- Search by student name above the list.
- Row: avatar initial, student name, time of last message (today: time; yesterday: "Yesterday"; older: date), and the last message's first two lines. Waiting rows show the time in the overdue colour, as in the design.
- Sorted by last message, newest first; 30 per page, more on scroll. Students with no message yet appear only in All and in search.
- The list is read on the server through the guarded route `GET /api/inbox/threads?filter=&q=&cursor=` and the `inboxKeys` query hook (repo data-fetching rule; search debounced 1.8 s, filter and search in the URL): Stream server client for channels and last messages, joined with Neon for name, owner, step and university; filtering happens on the server. It refreshes live when a new message arrives on any channel (Stream event → invalidate `inboxKeys`).

**Conversation (middle column)**

- Header: avatar, student name, current step (e.g. "Documents · Legalized papers step 1 · app"), "active now" when the student is online; **Open student** → `/students/<id>`.
- Messages as in the design: student left (grey), staff right. Above or under each staff message: the sender's name and time (e.g. "Hsu Wai · 08:40"); welcome and other system messages show "Meetta". Seen on staff messages once the student read them.
- Hover a message (long-press on a phone): React (same six as mobile), Reply, Copy; Edit on own messages; **Delete on own messages only**, with a confirm ("Delete this message? The student will see 'Message deleted'."). "Edited" and "Message deleted" as on mobile.
- Composer: "Write in English or Burmese...", an emoji button with a small picker, Send; Enter sends, Shift+Enter is a new line; 1000-character limit. Failed send keeps the text with Retry; retry never duplicates.
- Opening a thread marks it read for the session user.
- Hidden in 13.1: Ask for a file, Book a call (13.3); Share a guide, Templates (13.4).

**Side panel (right column)**

- Student name; university and program with intake (e.g. "Kunjang · Advanced Materials · Mar 2027") where a saved university or plan exists; nothing otherwise.
- "NOW · <whose turn>": the student's current next action from the existing next-action read, with **Open review ›** when it is a review (links to the existing review page) and nothing when there is none.

**Phone width**

- The thread list is the first screen; a thread opens the conversation full screen with a back button; the side panel opens as a sheet from an info button in the header; the composer stays above the keyboard.

**Staff membership** (with the 01 and 15 staff actions)

- Add staff (`create-staff.ts`) adds the new person to every student channel after the user row exists; a Stream failure is logged and fixed by rerunning `npm run chat:backfill` in `meetta-v3` (which also re-syncs members), never by failing staff creation.
- Deactivate (`deactivate-staff.ts`) removes the person from every channel; Reactivate adds them back. Deactivate also revokes their Stream tokens (user's call, Q2).
- Add student (`src/lib/server/students.ts`, 02) ensures the student's Stream user and channel.

**Tile and count targets**

- "Waiting N" pill = the rows the Waiting filter shows.
- Sidebar Inbox count: hidden until area 20 (the fixture count is removed).

**Refresh:** everything in the Inbox is live from Stream events; Neon data in the header and side panel (step, owner, next action) is read when the thread opens.

**Dark mode** on every part, matching the existing workspace pages.

**Files (`telent-os`)**

- `src/lib/server/chat.ts`: Stream server client, `ensureStudentChannel`, staff membership add/remove.
- `src/app/api/chat/token/route.ts`: staff token (active staff only, 1 hour).
- `src/features/inbox/`: `queries.ts` (`inboxKeys`), `src/app/api/inbox/threads/route.ts` and its server read; `InboxView.tsx` rewritten into thread list, conversation, side panel and composer components (each file under the repo's size rule); Stream client provider in the workspace shell.
- `create-staff.ts`, `deactivate-staff.ts` (membership), `src/lib/server/students.ts` (ensure channel on Add student).
- Dictionary `inboxWorkspace.*` (en, my).
- Delete: `src/features/inbox/mocks/inbox-data.ts`; `inboxWorkspace.incoming`, `initialReply*`, `times` fixture keys; fixture branches in `InboxView.tsx`; `messages` parts of `students-store.ts`. `InboxFileSheet.tsx`, `InboxCallSheet.tsx` and `InboxActionDialog.tsx` stay unmounted until 13.3 and 13.4 replace them.
- `package.json`: `stream-chat`.

**Acceptance checks**

- [ ] Inbox shows the real threads; Waiting, All, Mine and search return the right students (Mine matches the 15.3 owner).
- [ ] A staff reply appears on mobile as "Meetta" and in the Inbox with the sender's name; a retried send does not duplicate.
- [ ] Two staff signed in at once both see a new student message live and can both reply.
- [ ] Staff can delete only their own messages; edit shows "Edited".
- [ ] The token route refuses signed-out and deactivated staff (`npm test`).
- [ ] Add staff → the new person is in every channel; Deactivate → removed and tokens revoked, an open Inbox stops working.
- [ ] Phone width (375 px) and dark mode for list, conversation and side panel sheet.

### 13.2 Images and files

Decisions, rules and states: [mobile 13.2](../../../meetta-v3/docs/features/13-chat.md#132-images-and-files). Admin parts: attach button and drag and drop, attachment strip with progress and Retry, image grid and full-screen preview with Download, file rows (PDF in a new tab, Office files download), "📷 / 📄" thread previews, staff delete of own attachment messages through a server action that removes the files.

**Phone and tablet (user, 2026-12-03):** staff use the Inbox in a phone or tablet browser as well as on desktop, with touch.
- Layout by width: under 768 px one screen at a time (thread list → conversation with back; side panel as a sheet from the info button); 768–1279 px thread list and conversation side by side, side panel as a sheet; 1280 px and up three columns. Checked at 375, 390, 768, 1024 (both orientations of an iPad) and 1440 px.
- Touch: everything reachable by hover on desktop (React, Reply, Copy, Edit, Delete) opens with a tap or long-press on touch screens; buttons are at least 44 px; nothing depends on drag and drop (Attach opens the device's photo and file picker, including the camera where the browser offers it).
- Composer stays above the on-screen keyboard and inside the safe area; the conversation keeps its scroll position when the keyboard opens.
- Image preview: swipe between images and pinch to zoom; Download saves on desktop and Android, and on iPhone/iPad Safari opens the image so staff can share or save it.
- No sideways scroll at any width; long names and Myanmar text wrap.

### 13.3 Chat cards

Rules, events and ids: [mobile 13.3](../../../meetta-v3/docs/features/13-chat.md#133-chat-cards). Admin parts: event pills in the conversation (with the staff name where a staff action caused them), a read-only booking card with **Open in Consultations**, and `src/lib/server/chat-events.ts` posting events after staff booking actions, plan send and review decisions commit. Cards and events never become the thread preview or make Waiting. Works at 375 px and tablet.

### 13.4 Ask for a file and Book a call

Rules, status table, action card and acceptance checks: [mobile 13.4](../../../meetta-v3/docs/features/13-chat.md#134-ask-for-a-file-and-book-a-call). Design: `meetta/OS _ SCREEN-008…011 … Redesign.png`.

**Badge row** above the composer, as in SCREEN-008: **Ask for a file**, **Book a call** (13.4); **Share a guide**, **Templates ▾** shown as mocks until 13.5 (user's call, 2026-12-07: sample entries from `src/features/inbox/mocks/composer-mocks.ts`, and they can send: Templates puts the sample text into the composer for a normal send; Share a guide posts a plain staff text message ("📘 <title>" plus its summary, no card or link) with a "Sample guides, coming in 13.5" note; nothing new is stored; 13.5 replaces them and deletes the mock file). The active badge shows the selected style while its drawer is open. It wraps or scrolls sideways inside the composer at phone width, with no page scroll.

**Ask for a file drawer** (SCREEN-009; replaces `InboxFileSheet.tsx`)

- FILE: the student's checklist papers in unlocked upload steps, from the existing checklist read (route `GET /api/inbox/students/[id]/requestable-files`). Row: paper title, "<task> · paper N of M" or "Not sent · due <date>", and a status badge (Needs a fix, To send, Checking, Approved). Order: Needs a fix, To send, then the rest in checklist order. Checking and Approved are disabled. The top list shows current-stage papers that are Needs a fix or To send. **Other file…** opens a search (by paper or task name) over every other paper in the student's journey, grouped by stage, with the same badges. Locked ones are disabled with "Opens after <step>". There is no free-typed name.
- CHECKLIST (three fixed ticks), DUE DATE chips, MESSAGE, STUDENT SEES preview (the mobile card), **Cancel** / **Send to <first name>**.
- Send → Server Action `askForFile({ studentId, taskStepId, paperCode, dueDate, message, checks, requestId })` → the card in the thread → toast "Sent to <name> · task due <date> · Undo · 10s" → `undoFileRequest({ requestId })`.
- Admin card (SCREEN-010): "ACTION · ASK FOR A FILE", title, "Due <date> · “<message start>…”", Delivered / Seen <time> from Stream read state, and **Task in Documents › <task> ›** to the student page.

**Book a call drawer** (SCREEN-011; replaces `InboxCallSheet.tsx`)

- HOW (Online · in the app / At the Yangon office), DAY (the 5 slot days), TIME (open slots, with blocks and taken slots removed), STUDENT SEES ("Consultation booked · <day, date> · <time> · <Online|Office> · 45 min"), **Cancel** / **Send booking**.
- Slots come from a mirror of `meetta-v3/shared/consultation/slots.ts` (shared test vectors, like the chat-events mirror) through `GET /api/inbox/students/[id]/booking-slots`. Send → Server Action `bookCallForStudent({ studentId, mode, date, time, requestId })`: inserts the booking under the live partial unique indexes, then the 13.3 `consultation_booked` event with `actorId` (introduction included), and invalidates the Consultations keys.
- A student with an open booking: the drawer shows it with **Open in Consultations** instead of the picker. A student with no journey: the badge is disabled, with the reason on hover or tap.

**Phone width:** both drawers open full screen under 768 px, with Cancel and Send pinned above the keyboard and the safe area. 768 px and up: a right drawer, as in the design. Dark mode on both.

**Delete:** `InboxFileSheet.tsx`, `InboxCallSheet.tsx`, `InboxActionDialog.tsx` and their mock dictionary keys once the new drawers land.

**Files (`telent-os`)**

- `src/lib/server/inbox-file-request.ts` (+test), `inbox-book-call.ts` (+test), `consultation-slots.ts` mirror (+test), `chat-actions.ts` mirror (+test), the two GET routes.
- `src/features/inbox/`: `ComposerActions.tsx`, `AskForFileDrawer.tsx`, `BookCallDrawer.tsx`, `ActionCard.tsx`, `queries.ts` keys, `Composer.tsx` and `ConversationMessage.tsx` hooks; dictionary `inboxWorkspace.action.*` (en, my).

### 13.5 Guides and templates

Rules, schema and mobile side: [mobile 13.5](../../../meetta-v3/docs/features/13-chat.md#135-guides-and-templates). Designs: lead decides (user, 2026-12-07).

**Guides & templates page** (now the Guides and Templates pages in the sidebar; `/settings/guides` redirects there. Settings no longer links to them, 2026-12-17)

- Tabs **Guides** and **Templates**, each a table like Task templates: title or label, last edited (name, date), status (Active / Archived). Active first; Archived filter; search by title. 30 per page.
- **New** and row **Edit** open a dialog: English fields required, Myanmar optional (side by side ≥768 px, stacked on phones). Guide: title (≤120), summary (≤240), body (≤20000, plain text). Template: label (≤80), body (≤1000). Save is refused with "Someone else changed this; reload" on a stale `version`.
- **Archive** / **Restore** on each row (confirm on archive). No delete.
- Any active staff member. Phone width: the table becomes cards, the dialog full screen.

**Inbox**

- **Share a guide** drawer: search active guides, a preview of the card, optional note, **Share**. Server Action `shareGuide({ studentId, guideId, note, requestId })` posts the guide card (HMAC id). Empty state: "No guides yet" with a link to the page.
- **Templates ▾**: the active templates in the staff's admin language (Myanmar falls back to English); picking one inserts its text into the composer. Empty state links to the page.
- Deletes the 13.4 sample mocks (`mocks/composer-mocks.ts`, `MockDrawer.tsx`, `inboxWorkspace.action.mock.*`).

**Files (`telent-os`)**

- `src/lib/server/chat-guides.ts`, `chat-templates.ts` (+tests), routes under `src/app/api/guides` and `src/app/api/reply-templates`, Server Actions, `src/app/(workspace)/settings/guides/page.tsx`, `src/features/chat-content/` (table, dialog, queries), Inbox drawer changes, `chat-actions.ts` mirror (guide branch), dictionaries `chatContent.*` and `inboxWorkspace.action.*`.

### 13.6 Unread message counts

Admin only (`telent-os`); meetta-v3 untouched. Asked by the user 2026-12-11: "if one student send 10 messages, it still mark as one noti … inbox should have based on user's message". Base commit: telent-os `e775ae4`.

**What changes**

- Each thread row shows how many of that student's messages **you** haven't read (per staff member). Example: Aung sends 3, Hsu replies, Aung sends 2. Hsu (who opened the thread) sees 2 on Aung's row; a colleague who never opened it sees 5. Opening the thread clears it for you only.
- The sidebar **Inbox** badge becomes your total of unread student messages across every active student (10 messages from one student = 10). Same badge rules as today: hidden at 0, 99+, nothing when Stream can't load (area 20 rule), a dot when the sidebar is collapsed.
- Notifications (user, 2026-12-11, after the first check): the "{student} sent a message" row (and its part of the Notifications badge) shows only while the thread is Waiting **and** you have unread messages from that student, so reading the thread clears it for you, and any staff reply clears it for everyone, as before. Still one row per student.
- Unchanged: Waiting (rule, filter and the "Waiting N" pill still count students to answer), the Today "Chat replies" tile and its queue rows, the mobile app.

**Rule (one place, `inbox.ts`)**

- Unread for the viewer = messages in the thread's read window (the newest 25, as today) that the student wrote (author id = the student's users.id; staff, `meetta`, events and cards never count), not deleted, created after the viewer's Stream `last_read` on that channel. Never Stream's own `unread_messages` (it skips silent messages and counts colleagues and `meetta`).
- The count covers the window only, with no "+" (user, 2026-12-11: the first check showed "1+" and "3+" on staff who had never opened a long thread). No read state for the viewer: `last_read` counts as the beginning.
- The read state comes with the channel read (`read` in Stream's channel state, every member's `last_read`), so `ChannelThread` gains `reads: Record<userId, ms>`: viewer-independent, still safe in the shared 30 s cache. Checked live 2026-12-11: Stream returns every member's read state only with the member page, so `channelThreads` reads `member_limit: 100` (was 0); a staff member who never opened a channel has `last_read` = their join time. Past 100 members a missing entry counts from the beginning.

**Row look (lead's call, user 2026-12-11)**

- A round primary-colour bubble at the right end of the preview line, under the time, styled like the sidebar nav-count badge: the number, hidden at 0. `aria-label` "Unread messages: {count}" (my to match). The time keeps its overdue colour for Waiting; nothing else on the row changes.

**Refresh**

- Inbox list: live as today. When opening a thread marks it read (`markRead` resolves), the row's count is set to 0 in the page at once (no wait for a refetch), then the staff-guarded Server Action `chatReadChanged()` drops the server's shared 30 s Stream cache, and the dashboard and notifications keys are invalidated, so the sidebar Inbox badge, the Notifications badge and its message row clear within seconds. Repeated reads while a thread is open go through the list's existing debounce.
- A new student message (the events that already refresh the thread list) also refreshes the dashboard and notifications keys, debounced the same way; those read the shared cache and the badges poll every 60 s, so they rise within about 60 s. A read in another tab of the same staff member (Stream `notification.mark_read` / `message.read` by me) refreshes the list too.
- `inboxUnread` is null only when Stream fails; a Neon failure of the chat facts read no longer hides it.

**Response shapes**

- `GET /api/inbox/threads`: each thread adds `unread: number`, e.g. `{ "studentId": 1240, …, "waiting": true, "unread": 3 }`.
- `GET /api/dashboard`: `counts` adds `inboxUnread: number | null` (the session user's total, `null` when Stream fails, like `chatReplies`); the sidebar Inbox badge reads it instead of `chatReplies`.

**Files (`telent-os`) and editors**

| Editor | Files |
|---|---|
| backend | `src/lib/server/chat-model.ts`, `stream-gateway.ts` (+ test), `inbox.ts` (+ `inbox.test.ts`), `dashboard.ts` (+ `dashboard.test.ts`, `dashboard.db.test.ts` one line), `notifications.ts` (+ test), `src/features/inbox/actions.ts` (`chatReadChanged`), `src/features/inbox/types.ts`, `src/features/dashboard/types.ts` |
| ui | `src/features/inbox/components/ThreadRow.tsx`, `ThreadList.tsx`, `src/common/components/AppSidebar.tsx`, dictionary `inboxWorkspace.unread*` (en, my) |
| ux | `src/features/inbox/hooks/useThreadFeed.ts` (after `markRead`), `InboxView.tsx` (pass `unread` to the rows), `src/features/inbox/lib/thread-list-events.ts` (+ test), `src/providers/staff-chat-provider.tsx` (refresh keys); signed-in flow test |

**Acceptance checks**

- [x] Rule tests: student messages after the viewer's `last_read` count; staff, `meetta`, events, cards and deleted messages never count; two viewers with different `last_read` get different counts from one cached read; a Notifications message row needs Waiting and unread > 0 for the viewer.
- [x] Signed in as a test staff member, a test student sends 3 messages: the row shows 3 and the sidebar badge rises by 3 (within about 60 s); opening the thread clears the row at once (no reload) and the sidebar Inbox badge, the Notifications badge and its message row within seconds; a second staff login still sees 3 and its Notifications row.
- [x] Waiting pill and Today tile are unchanged on the same data.
- [x] Desktop, 1280 px and 375 px, en and my, light and dark: the bubble fits under the time without wrapping the row.
- [x] telent-os typecheck, lint, tests and build pass.

**Decisions (user, 2026-12-11):** the count is unread by me (per staff member, not "since the last staff reply"); it shows on rows and the sidebar Inbox badge, while Waiting, the Today tile and Notifications keep counting students; the row look is the lead's call. Later the same day (user, after the first check): drop the "+", fix the row that didn't clear live, and clear Notifications message rows on read. **Lead's calls:** 25-message window, count only; read states come from the channel read, so the shared cache stays viewer-independent; a read drops the shared cache so badges clear at once; new messages may take up to about 60 s to reach the badges; the cache drop is per server process (existing shortcut); no mobile change.

### 13.7 Reaction pill and hover bar (user, 2026-12-15)

Mobile side: [mobile 13.7](../../../meetta-v3/docs/features/13-chat.md#137-reaction-pill-and-tablet-width).

- **Reaction pill:** a message's reactions show as one pill (the emoji in the fixed order, then the total when it is above 1) tucked over the bubble's bottom edge on the side facing the middle of the chat (student bubbles: right; staff bubbles: left). It has a ring in the conversation's background colour and the primary tint when the session user reacted. The name and time line stays under it.
- **Who reacted:** clicking the pill opens a small popover: one row per emoji with its count and names ("You", the student's name, staff names; names come from Stream's latest reactions, so a long list ends in "+N"). Clicking a row with "You" removes the session user's reaction; other rows are read-only.
- **Hover bar:** on a mouse, hovering a message (or keyboard focus inside it) shows a floating bar on the bubble's top edge, growing toward the middle of the chat: the six reactions, Reply, and ⋯ (Copy, Edit, Delete as before, reactions and Reply also listed). On touch screens (phone and tablet browsers) a tap on the bubble opens the ⋯ menu; the always-visible ⋯ button goes away. Targets stay at least 44 px on touch.
- No data, permission or Stream change: the same six reactions and the same toggle.

## API contract

| Action / route | Input | Result / errors |
|---|---|---|
| `GET /api/chat/token` | — | `{ apiKey, userId, token, expiresAt }` · 401 signed out, 403 deactivated |
| `GET /api/inbox/threads` | `?filter=waiting\|all\|mine&q=&cursor=` | `{ threads: [{ studentId, channelId, name, lastMessage: { text, at, fromStudent }, waiting, unread: { count, more } }], waitingCount, nextCursor }` (13.6 adds `unread`) |

Sending, editing, deleting, reactions and read state go from the browser to Stream with the staff token. Student-side: [mobile 13](../../../meetta-v3/docs/features/13-chat.md).

## Rules and edge cases
- Any staff user can read and reply to any thread; the author is the staff member's own Stream user.
- Waiting = the last message is from the student, unless a staff-caused event (an event payload with `actorId`) is newer. Events the student or the system caused never change Waiting.
- Mine = `student_journeys.owner_id` is the session user.

## Decisions from grilling
- 2026-12-01 · Chat runs on Stream Chat. Both apps keep their own customized screens on Stream's plain `stream-chat` client, not Stream's UI kits.
- 2026-12-01 · Every student has a chat with Meetta from the moment their account exists. (User's call.)
- 2026-12-01 · Staff messages never make a thread Waiting. (User's call.)
- 2026-12-01 · The admin Inbox works on phones, and every new or changed admin screen must work at phone width (rule in `docs/design-system.md`). (User's call.)
- 2026-12-01 · Area 13 split into three areas, all kept last: 13 Chat (this inbox), [19 Notifications](19-notifications.md), and [20 Dashboard metrics](20-dashboard-metrics.md). (User's call.)
- 2026-12-03 · Group chat: every staff member is in every student's chat; the student sees "Meetta"; the admin shows each staff sender's name. Four steps: 13.1 group text chat, 13.2 images/video/stickers, 13.3 custom cards, 13.4 guides and templates. (User's call.)
- 2026-12-03 · Edit own messages (both sides, "Edited"); delete only in the admin, own messages only. (User's call.)
- 2026-12-03 · Deactivate revokes Stream tokens and removes chat membership; `stream-chat` added; docs approved. (User's call.)
- 2026-12-07 · 13.4: Ask for a file covers the student's journey papers; **Other file…** searches the rest of the journey and stores uploads on the journey and in R2 through the existing paper pages (no free-typed name, no schema change); Book a call shows no host name (no schema change). (User's calls.)
- 2026-12-07 · 13.4 lead's calls: badge row → right drawers (full screen under 768 px); due date sets the step's `due_at`; checklist ticks go into the message; Undo 10 s for file requests only; staff-authored action card in `custom.meetta_action`; 45-minute calls per the 03 constant.
- 2026-12-03 · Lead's calls: thread list read on the server and filtered there; search by name; Stream client on every workspace page; sidebar count waits for area 20; 13.3/13.4 sheets stay unmounted until their step.
- 2026-12-15 · Reactions become one pill on the bubble's corner with a who-reacted popover; hover shows a reaction and Reply bar; touch opens the menu by tapping the bubble; tablet layouts covered in both apps. (User's call, chat UI grill Q1–Q4.)

## Links
- [Mobile 13](../../../meetta-v3/docs/features/13-chat.md) · [19 Notifications](19-notifications.md) · [20 Dashboard metrics](20-dashboard-metrics.md)
- [03 Consultation booking](03-consultation-booking.md) (call booking) · [07 Passport review](07-passport-review.md) (file requests) · [15 Staff management](15-staff-management.md) (owner, deactivation)
