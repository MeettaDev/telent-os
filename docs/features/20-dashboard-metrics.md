# 20 — Dashboard metrics

> 20.1 committed 2026-12-08 (telent-os `807ffd8`): UAT passed, compact page signed off by the user. Retro next.

Platform: Admin (`telent-os`) · Other side: none

## Goal
Replace the last admin mocks: dashboard metrics, waiting items and sidebar counts derived from real statuses. The real dashboard shell arrives in [02](02-students.md), and each step from 03 on adds its own queue items; this area adds metrics, waiting items, and counts. Split out of area 13 on 2026-12-01.

## Current state (from code, 2026-12-08)
**My Work dashboard** — route `src/app/(workspace)/page.tsx` (`/today` redirects; both `requireStaff()`) renders `MyWorkDashboard.tsx` (client) with no server data. It composes `SummaryMetrics`, `ActionQueue`, `WaitingPanel`, `AppActivityPanel` (`src/features/dashboard/components/`). The dashboard mock file is gone.
- `SummaryMetrics` already shows four real tiles, each linking to the list whose total it matches: **Consultations** (`useConsultationsToday`, `/consultations?day=<Yangon today>`), **No next action** (`/students?attention=1`), **Change requests** (`/students?changes=1`), **Documents to review** (`/students?review=waiting`). The last three come from `GET /api/students/summary` (`studentsSummaryResponse` in `src/lib/server/students.ts`), which reuses the list SQL (`studentsFrom`, so deactivated and self-deleted students are already left out).
- `ActionQueue` ("Do first"), `WaitingPanel` ("Waiting on others") and `AppActivityPanel` ("From the app · no action needed") render only a title and an empty line (`today.queueEmpty`, `today.waiting.empty`, `today.activity.empty`). No static dates or totals remain in `today.*`.
- Sidebar `src/common/components/AppSidebar.tsx`: no counts at all; `sidebar.assignedStudents` is gone. It still rehydrates the old `useStudentsStore` (`src/features/students/stores/students-store.ts`, localStorage), which nothing else reads; the store's seed `src/features/students/mocks/students-data.ts` (+ test) and `storedWorkspaceSchema`/`WorkspaceData` in `types/student.ts` are used only by it.
- Inbox: `GET /api/inbox/threads` already returns `waitingCount` (student sent the last message), and has its own copy of the deactivated filter (`src/lib/server/inbox.ts`).

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 20.1 | Admin | Today dashboard: five tiles, the Do first queue with Claim, sidebar counts; old students mock store deleted |


### 20.1 Today dashboard, Do first queue and sidebar counts

Grilled 2026-12-08. Design: the user's screenshot of Today and the sidebar (2026-12-08, kept in the lead's scratchpad, not in the repo). Existing screens are the design for everything the screenshot doesn't show (dark mode, 375 px, collapsed sidebar, empty and error states).

**Base commits:** telent-os `54c84c3` (16.2's commit, 2026-12-08). meetta-v3 untouched. Building started 2026-12-08 on the user's go-ahead. 16.2 exported no shared active-student filter, so 20.1 adds `ACTIVE_STUDENT` in `students.ts` and `studentsFrom` and `inbox.ts` use it.

**Waits for 16.2.** 16.2 is editing `src/lib/server/students.ts`, `students.test.ts`, `en.json`, `my.json` and the Students list toolbar. 20.1 starts building only after 16.2 commits, and only on the user's go-ahead. Every count here leaves out deactivated and self-deleted students by reusing 16's filter (the `u."deactivatedAt" IS NULL` in `studentsFrom`, or the shared constant 16.2 exports for it), never a copy. `inbox.ts` switches its own copy to the same shared filter.

#### Screen

**Header.** The title is today's Yangon date as in the design ("2026-12-08 Tue", Myanmar weekday in Myanmar); the description line goes. **Add student** stays as it is. Search works like the Universities search (user, 2026-12-08): it filters the Do first queue in place by student name as you type (short wait, spinner, then a clear × button), lives in the URL as `?q=` next to `?owner=me`, and leaves tiles and sidebar counts unchanged; no match shows “No queue items for “{q}”.” It no longer opens the Students list.

**Tiles** (five, the design's order). Each opens the list whose total it matches; the number is "…" while loading and "–" on error, as today.

| Tile | Counts | Opens |
|---|---|---|
| Reviews | students with a waiting review (`WAITING_REVIEW`) | `/students?review=waiting` |
| Chat replies | Inbox threads where the student sent the last message | `/inbox` (Waiting is its default) |
| Consultations | today's open calls (the existing `useConsultationsToday` count; it keeps deactivated students' past open bookings, as 16 decided) | `/consultations?day=<Yangon today>` |
| Plans | students whose active journey has a completed consultation and no plan yet, or an open change request | `/students?plans=1` (new list filter, same SQL) |
| No next action | `NEEDS_ACTION` (blank action, or next-check before today) | `/students?attention=1` |

The Change requests and Documents to review tiles go (folded into Plans and Reviews). Tiles show label and number only (no hint lines; user, 2026-12-08, compact Today).

**Do first queue.** One card per group, in this order, each with its heading as in the design; a group with no rows is hidden:

1. **Overdue** (red heading, red-bordered rows): due day before today.
2. **Today**: due today.
3. **Tomorrow**: due tomorrow.
4. **Later**: due after tomorrow.
5. **No next action** (red heading): its own group, no due day.

A **All / Mine** pill pair above the queue (same pill style as the Students toolbar), All by default, kept in the URL (`?owner=me`). Mine = rows whose student's active journey `owner_id` is the session user (15.3's rule). The pill filters only the queue; tiles and sidebar counts always count All. Mine with no rows: "Nothing on your students right now."

**Row** (design columns): when · student · what (title and one grey detail line) · turn chip · owner · action button.

| Kind | When column | Title / detail | Due day | Action |
|---|---|---|---|---|
| Review | submitted day, "Promised <date>" (red once overdue) | "Review <step title> · <task title>" / "<n> waiting" when more than one | oldest waiting attempt's submitted day + 2; n and "oldest" follow `WAITING_REVIEW` exactly (each Legalized paper counts any submitted attempt, other steps only their latest) | **Open review** → `/students/<id>/review/<documentId>` of that oldest attempt |
| Chat reply | "Waiting <5h / 2d>" (red once overdue) | "Reply in Chat" / the student's last message, first line, in quotes | the day the student wrote | **Reply** → `/inbox?student=<id>` |
| Consultation | "Today 14:00" / "Tomorrow 10:30" | "Consultation call · online/office" or "Interview practice · online/office" (by `purpose`) / "Online" or "Office" | the slot's day; scheduled or delayed bookings of both purposes the Consultations page counts (`todayOpen`'s rule, grid hours) starting today or tomorrow | **Open in Consultations** → `/consultations?day=<slot day>` |
| Outcome to record | "Was <date> <time>" (red) | same title / "Record the outcome" | the slot's day (always before today, so Overdue) — a scheduled or delayed booking whose start passed before today | **Record outcome** → `/consultations?day=<slot day>` |
| Plan to write | "Promised <date>" | "Write the plan" / "Consultation <date>" | latest completed consultation's day + 2 | **Open plan** → `/students/<id>/plan` |
| Change request | "Promised <date>" | "Answer the change request" / "Asked <date>" | `requested_at` day + 2 | **Open plan** |
| No next action | "—" / "No date", or "Check was <date>" | "Set the next action" / the current action or "Nothing scheduled" | none | **Set next action** → `/students/<id>` |

- Consultation and Outcome rows carry the student's active journey (not the booking's own), so Claim and Mine never see an archived journey; with no active journey they have none, like the chat case below.
- Chat rows can belong to a student with no active journey (wrote before onboarding): `journey` is null, the row shows no turn chip, no owner and no Claim, and never appears under Mine.
- One row per student per kind: a student with 3 waiting papers has one Review row ("3 waiting"), so the Reviews tile equals the Review rows. A student can still have several rows of different kinds.
- Order inside a group: due day, then the item's own time (oldest first).
- All days are Yangon calendar days; the 2-day promise counts calendar days (no weekends or holidays).
- Turn chip: the journey's `next_actor` with the existing actor labels ("Meetta", "Student", "No one" in red, as in the design).
- Owner: the owner's avatar initial with their name in the tooltip; an unowned row shows **Claim** instead.
- Student name links to the student page.
- At 375 px a row stacks: when + student on the first line, title and detail, then chip, owner and button on one wrapped line; no horizontal page scroll.
- Empty queue (no rows at all): the existing `today.queueEmpty` line.
- Error: one inline line in the queue card with a **Try again** button; tiles fail on their own.
- Loading: a skeleton of three rows.

**Claim.** Sets the session user as owner through the existing 15.3 `changeOwner` action (`{ studentId, journeyId, expectedRevision, ownerId: <session user> }`), so it writes the history row and keeps every 15.3 and 16 guard. On success: toast "You own {name} now", the queue refetches and the row shows your avatar. Refusals use 15.3's messages: STALE → "Someone changed this student a moment ago. The list is updated." and the queue refetches; STUDENT_DEACTIVATED → 16's message; FORBIDDEN → clear the cache and go to `/login` like the sibling dialogs. The button is disabled while saving. OWNER_UNAVAILABLE (the caller was deactivated meanwhile) → clear the cache and go to `/login`, like FORBIDDEN. Any revision bump since the read (for example a Set next action) also refuses as STALE even if the row is still unowned; the refetch then shows a fresh revision. Shown only on unowned rows with a journey.

**Removed from the screen.** The Waiting on others and From the app panels (user, 2026-12-08). The design's "First contact · new sign-up" row is not built: we store no contact flag, lead source or Viber number.

**Sidebar.** Badges only where staff must act (user, 2026-12-08: no badge for the Students total), on two items, from the same read as the dashboard; a zero shows no badge, and the collapsed sidebar shows a small dot instead of the number (tooltip "Today · 7"):

| Item | Count |
|---|---|
| Today | the Do first queue rows that need staff now: Overdue, Today and No next action (All); Tomorrow and Later rows are in the queue but not in the badge (user, 2026-12-08) |
| Inbox | the Chat replies tile |

The badge style follows the design (grey pill, right-aligned); active item keeps its current style.

#### Server read

`GET /api/dashboard` (route handler, `getStaff()`; 401 `{ error: "unauthorized" }` otherwise; `Cache-Control: no-store`), logic in `src/lib/server/dashboard.ts`:

```ts
type DashboardRow = {
  kind: "review" | "chat" | "consultation" | "outcome" | "plan" | "changeRequest" | "noNextAction";
  key: string;                 // kind + student id (+ booking id for consultations)
  group: "overdue" | "today" | "tomorrow" | "later" | "noNextAction";
  dueDay: string | null;       // YYYY-MM-DD, Yangon
  at: string | null;           // ISO: submitted, last student message, slot start, consultation, request
  student: { id: number; name: string };
  journey: { id: string; revision: number; turn: Actor; owner: { id: number; name: string } | null } | null; // the active journey; null on chat rows before onboarding, or booking rows with no active journey
  detail: {                    // only the fields the kind uses
    count?: number; documentId?: string; stepTitle?: { en: string; mm: string }; taskTitle?: { en: string; mm: string }; // review, bilingual as stored
    text?: string;                                                                     // chat
    mode?: "online" | "office"; purpose?: "consultation" | "interview_practice"; // consultation, outcome
    customAction?: string | null; nextCheck?: string | null;                          // noNextAction
  };
};
type Dashboard = {
  today: string;               // Yangon YYYY-MM-DD the server used
  counts: { reviews: number; chatReplies: number | null; consultations: number; plans: number;
            noNextAction: number; queue: number; students: number };
  rows: DashboardRow[];        // sorted: group order, due day, at
};
```

Example: `{ today: "2026-12-08", counts: { reviews: 4, chatReplies: 1, consultations: 0, plans: 4, noNextAction: 3, queue: 12, students: 12 }, rows: [{ kind: "plan", key: "plan:95", group: "overdue", dueDay: "2026-12-03", at: "2026-12-01T03:30:00.000Z", student: { id: 95, name: "UAT 02.6 Test" }, journey: { id: "…", revision: 4, turn: "meetta", owner: { id: 7, name: "…" } }, detail: {} }] }`.

- Reviews, plans, change requests, no next action and Students total reuse the `students.ts` SQL pieces (`WAITING_REVIEW`, `OPEN_CHANGE_REQUEST`, `NEEDS_ACTION`, the new `PLAN_TO_WRITE`, and 16's active-student filter) so tile, list and rows never disagree. `counts.reviews/plans/noNextAction` equal the matching `/students?…` totals by construction.
- Chat rows and `chatReplies` come from the same Stream read as the Inbox's Waiting filter (`inbox.ts` exports the piece that lists waiting threads; no second copy). The Stream read has a 5 s limit; a timeout counts as a failure. If Stream fails, the read still answers with `chatReplies: null` and no chat rows: the tile shows "–", the Inbox badge shows nothing, and the Today count (rows) simply has no chat rows.
- Consultations: `counts.consultations` is the same number as `/api/consultations/today`.
- `counts.queue` = the rows in the Overdue, Today and No next action groups (not Tomorrow or Later).
- `counts.plans` counts students; it also equals plan rows + change-request rows, because a change request needs a sent plan (plans are only inserted as `sent`), so one student never has both. A test holds this invariant.
- No student in any row or count is deactivated or self-deleted (16), except the consultations count, which matches its page.
- Staff only; nothing here reaches a student response. Read only, apart from Claim (15.3's action).

New list filter: `GET /api/students?plans=1` (zod like `changes`), `PLAN_TO_WRITE OR OPEN_CHANGE_REQUEST` in `studentsFrom`, where `PLAN_TO_WRITE` = an active journey with a completed `booking` (`purpose = 'consultation'`) and no `student_plans` row. URL-only like `?changes=1`, with the same "clear filter" treatment on the Students toolbar.

**Refresh.** One query key `dashboardKeys.all` in `src/features/dashboard/queries.ts`, read by the dashboard and the sidebar (`select` for the counts). Because students change these numbers from the other app, this key alone uses `staleTime: 60_000`, `refetchInterval: 60_000` and `refetchOnWindowFocus: true` (an exception to `staleTime: Infinity`, noted in `docs/data-fetching.md`). Opening Today always refetches (the page's observer uses `staleTime: 0`), so every action elsewhere shows up when staff come back; the sidebar's observer keeps the 60 s rule. Only Claim invalidates the key itself. (Build call, 2026-12-08: replaces a per-action invalidation list across a dozen screens.) The header date comes from `Dashboard.today`, never the client clock, so a page left open past Yangon midnight regroups on the next refetch.

#### Status table (who sees what)

| Item state | Dashboard | Student side | Worked example |
|---|---|---|---|
| Paper submitted, not decided | Review row, due submitted + 2 | waiting for Meetta | Ma Su sends her passport on Mon, so it is promised Wed: Later on Mon, Tomorrow on Tue, Today on Wed, Overdue from Thu. |
| Paper decided (approved or fix) | row gone; a fix becomes the student's turn | sees the decision | Staff approve on Tue; the row and the Reviews tile drop by one on next refetch. |
| Student wrote last in chat | Chat row, due that day | — | Ko Aung writes at 09:00; "Waiting 5h" at 14:00 in Today; next day it is Overdue. |
| Staff replied | row gone | — | — |
| Consultation scheduled today/tomorrow | Consultation row | sees the booking | Thiri's 14:00 call shows "Today 14:00"; after Record outcome it leaves (outcome sets completed). |
| Booking start passed before today, no outcome | Outcome to record row, Overdue | — | Ko Min's Dec 7 call was never recorded → on Dec 8 it is Overdue with **Record outcome**. |
| Student wrote in chat before onboarding | Chat row without journey, no Claim | — | A new sign-up writes "hi" → Today row, no owner, not under Mine. |
| Consultation done, no plan | Plan row, due consult day + 2 | waits for the plan | UAT 02.6 Test: consulted Dec 1 → overdue from Dec 4. |
| Change request open | Change request row, due request + 2 | waits for an answer | — |
| No next action / check date passed | No next action row | — | Aung Min's check was Dec 6 → listed with "Check was 6 Dec". |
| Student deactivated or deleted (16) | every row and count drops (except a past open booking in the Consultations count) | — | — |
| Unowned journey | rows show Claim | — | Hsu Wai claims Aung Min; other staff see her avatar after their next refetch. |

**Stale and simultaneous.** Two staff claim the same row: the first wins; the second gets STALE ("Someone changed this student a moment ago…") and a refetch shows the winner. A row already handled elsewhere stays until the next refetch (focus or 60 s); its button opens the real page, which shows the current state. Claim on a student deactivated meanwhile → 16's message and the row leaves on refetch.

#### Files and editors

| Editor | Files |
|---|---|
| backend | `src/lib/server/dashboard.ts` (+ `dashboard.test.ts`), `src/app/api/dashboard/route.ts`, `src/lib/server/students.ts` (+ test: `PLAN_TO_WRITE`, `plans` filter, export of the active-student filter if 16.2 didn't), `src/features/students/types/list.ts` (`plans` param), `src/lib/server/inbox.ts` (export the waiting-threads read, use the shared active-student filter) |
| ux | `src/features/dashboard/queries.ts`, `MyWorkDashboard.tsx` (header date, pills, layout), `ActionQueue.tsx` (groups, rows, Claim flow, states), `SummaryMetrics.tsx` (five tiles), `StudentsToolbar.tsx` / `useStudentsUrlState.ts` (`plans` param only), dictionary keys `today.*` in `en.json` and `my.json` |
| ui | `AppSidebar.tsx` (badges, collapsed dot; remove the store rehydrate), row and tile styling inside ux's components after ux lands, dictionary keys `sidebar.*` |
| backend (deletions) | `WaitingPanel.tsx`, `AppActivityPanel.tsx`, `src/features/students/stores/students-store.ts` (+ test), `src/features/students/mocks/students-data.ts` (+ test), `storedWorkspaceSchema`/`WorkspaceData`/`workspaceSchema` in `types/student.ts` if nothing else uses them, `today.waiting.*` and `today.activity.*` keys, the `today.metrics.changeRequests/documentsToReview` keys once unused |

Team: backend, security (short check of the route and Claim), edge-cases, ux, ui.

#### Copy (en; Myanmar by ux, English fallback allowed)

Tiles: Reviews · Chat replies · Consultations · Plans · No next action. Group headings: Overdue · Today · Tomorrow · Later · No next action. Pills: All · Mine. Buttons: Open review · Reply · Open in Consultations · Record outcome · Open plan · Set next action · Claim. Titles: "Interview practice" · "Record the outcome" · "Was {date} {time}". Lines: "Promised {date}" · "Waiting {duration}" · "Check was {date}" · "No date" · "{n} waiting" · "Nothing scheduled" · "Online" · "Office". Toast: "You own {name} now". Mine empty: "Nothing on your students right now." Error: "Couldn't load your queue." + Try again.

#### Acceptance checks

- [ ] Each tile's number equals its list's total on the same data (Reviews ↔ `/students?review=waiting`, Plans ↔ `/students?plans=1`, No next action ↔ `/students?attention=1`, Chat replies ↔ Inbox Waiting, Consultations ↔ the Consultations day).
- [ ] Sidebar Today = queue rows, Students = Students list default total, Inbox = Chat replies; zero shows no badge; collapsed shows a dot.
- [ ] A deactivated student (16) appears in no row and no count except the Consultations count rule; tested with a db test, not on 1288.
- [ ] Rows land in the right group by Yangon day for each kind, including the 2-day promise (unit tests with fixed dates across midnight Yangon).
- [ ] Mine shows only rows whose journey owner is the session user; tiles and sidebar don't change with the pill.
- [ ] Claim on test student 95 (after unassigning it) makes the UAT admin owner, writes one `student_owner_changes` row, and a second stale Claim is refused with the message; the owner is then set back to 7.
- [ ] Stream down or slower than 5 s: the dashboard still loads; Chat replies shows "–" and the Inbox badge nothing.
- [ ] Today's Consultation rows equal the Consultations tile (16's deactivated rule aside); an unrecorded past booking shows as Outcome to record.
- [ ] Review n and promise day follow `WAITING_REVIEW` (unit test: two Legalized papers plus an old open arrival attempt).
- [ ] A page left open refetches within 60 s and regroups after Yangon midnight.
- [ ] 375 px, tablet, desktop; dark mode; Myanmar; no horizontal scroll.
- [ ] No mock files or localStorage store left in `src/features` (`find src/features -path '*mocks*'` empty, no `persist(` in `src/features`).
- [ ] `npm run typecheck`, `lint`, `test`, `build` pass.

**Test data.** Test student **95 "UAT 02.6 Test"** is area 20's and stays untouched until 20's UAT. Before UAT record its journey `owner_id` (7 now), `next_actor`, `custom_action`, `next_check`, `revision`. UAT: unassign, Claim as the `UAT_ADMIN_*` login, then set the owner back to 7; end with the same fields (revision only goes up). The owner-history rows stay and are listed in the report. Everything else is read only.

## User flow
1. Staff open Today: five tiles, then the Do first queue grouped Overdue / Today / Tomorrow / Later / No next action, All by default.
2. Each row's button opens the page where the work happens; Claim takes an unowned student.
3. Sidebar shows Today, Students and Inbox counts from the same read.

## Data
- Read-only queries over `submission` / `task_steps` / `student_checklist_tasks`, `student_journeys` (`next_check`, `next_actor`, `owner_id`, `custom_action`, `revision`), `booking`, `student_plans`, `route_change_requests`, `users` (16's filter), and Stream channels (13). No schema change.

## API contract

| Action | Input | Result / errors |
|---|---|---|
| `GET /api/dashboard` | — | `Dashboard` (20.1); 401 without staff |
| `GET /api/students?plans=1` | as the list | list filtered by plans to write or open change requests |
| Claim | 15.3 `changeOwner` | 15.3 results |

## Rules and edge cases
- Dashboard numbers come only from real status timestamps and the rules above; never mock totals (`meetta-system-fixes.md` §21).
- One SQL source per rule in `students.ts`; dashboard, list and tiles all use it.

## Mocks to delete
- `WaitingPanel.tsx`, `AppActivityPanel.tsx`, `students-store.ts` (+ test), `students/mocks/students-data.ts` (+ test), the workspace schemas only they use, and the unused `today.*` keys (20.1).

## Decisions from grilling
1. **Tiles (user, 2026-12-08):** the design's five: Reviews, Chat replies, Consultations, Plans (plans to write plus open change requests), No next action. Change requests and Documents to review stop being their own tiles.
2. **Panels (user):** Waiting on others and From the app are dropped; student activity stays on each student's Activity card.
3. **Mine and Claim (user):** queue shows everyone by default with an All / Mine pill (Mine = `student_journeys.owner_id` = session user, as 15.3); Claim on unowned rows through 15.3's `changeOwner`; tiles and sidebar always count All.
4. **Promise and groups (user):** due day per kind — review submitted + 2, plan consultation + 2, change request requested + 2, chat the day written, consultation its slot; groups Overdue / Today / Tomorrow / Later by due day, No next action its own group.
5. **First contact row (user):** not built; no data behind it.
6. **Sidebar (user):** Today = queue rows due now (Overdue, Today, No next action), Inbox = Chat replies; no other counts (the Students badge was dropped, user 2026-12-08). Changed by [13.6](13-inbox.md#136-unread-message-counts) (user, 2026-12-11): the Inbox badge is the session user's unread student messages (`inboxUnread`); the Chat replies tile is unchanged.
7. **Test student (user):** 95 "UAT 02.6 Test", reserved for 20's UAT; Claim tested by unassign → claim → owner back to 7.
8. **Build calls (lead, 2026-12-08):** no column says who made a booking, so the consultation detail line shows Online/Office instead of "Booked via app"; review titles travel as stored `{ en, mm }` and the screen picks the language (empty Myanmar falls back to English).
9. **UAT (agent, 2026-12-08):** tiles vs lists, sidebar, groups and buttons, All/Mine, Claim with a real stale refusal on test student 95, 375 px / tablet / desktop in both themes and languages, and 401 signed out all passed. Owner-history rows left on 95 (append-only): `a4d34784`, `88d730b8`, `93c674e4`, `98caf0ec`, `becf5c60`, `a0bb5b47`; 95 ends with owner 7 and its other fields unchanged (revision 5 → 11). Not seen live (covered by db or unit tests): Consultation and Outcome rows (no open booking existed), Stream down, the 60 s refetch and midnight regroup, the deactivated-student exclusion. A second Claim by the same staff member returns success (15.3 returns ok when the owner already matches), which is accepted; only a different change refuses with the stale message. The Myanmar weekday is right in Node and real browsers; the test browser lacks Myanmar locale data.
10. **Compact Today (user, 2026-12-08):** "make the Today page more compact and simple": hint lines dropped, centred stacked tiles in a 3-column grid on phones and 5 across on desktop (the user's own edit, kept on their "Yes, keep them"), one-line search and + button on phones, one-line rows on desktop and two-line rows on phones without the detail line, Overdue as one card with a red date instead of red-bordered cards, tighter group spacing. All decided content stays.
11. **Lead's calls:** calendar days in Yangon for the promise; one row per student per kind; consultations today and tomorrow only (both purposes the Consultations page counts), plus Overdue "Outcome to record" rows for past unrecorded bookings (edge-cases review); chat rows may have no journey; header title is the Yangon date; dashboard key refreshes every 60 s and on focus; new `?plans=1` list filter so the Plans tile opens a matching list; Stream failure degrades to "–"; the dashboard reads Yangon today once per request (the No next action rule keeps the list's own `now()`, so only a request crossing midnight can differ); each dashboard read reads every student's Stream channel through the Inbox's shortcut, fine at today's size, and needs a stored last-message state at scale; collapsed sidebar shows a dot.

## Links
- [02 Students](02-students.md) (dashboard shell) · [13 Inbox](13-inbox.md) · [15 Staff management](15-staff-management.md) (owner, Mine) · [19 Notifications](19-notifications.md)
- `../../meetta-v3/docs/features/16-account-deletion.md` (deactivated filter)
- `meetta-v3/docs/reference/meetta-system-fixes.md` §21
