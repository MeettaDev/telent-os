# 22 — Announcements

Platform: Admin (`telent-os`) · Other side: [mobile announcements](../../../meetta-v3/docs/features/22-announcements.md)

## Goal

Staff send one announcement (a title and a message) to every active student from a new **Announcements** page: a phone alert through our own Firebase sender, plus a row in each student's Notifications list. Grilled 2026-12-11.

## Current state (from code)

- No announcements page or table. Students are reached only through chat lines (Stream), which also carry every push (area 19).
- telent-os has no Firebase dependency or credentials.

## Steps

The step list, the SQL, the push message, the student side and the decisions live in [mobile 22](../../../meetta-v3/docs/features/22-announcements.md#steps). This doc details the admin side of 22.1.

### 22.1 Announcements

**Base commits:** meetta-v3 `95fbc80`, telent-os `0b91c8e` (`dev`, 2026-12-11).

#### Who

Any active staff member (`admin` or `super_admin`) reads the page and sends (user, 2026-12-11). Every read and the send call `getStaff()` first; `sent_by` always comes from the session. A student session gets 401.

#### Announcements page (`src/app/(workspace)/announcements/page.tsx`)

- **Sidebar:** **Announcements** (`Megaphone` icon) in the Outreach group (moved there by the 2026-12 sidebar regroup, `b9bdbf1`; it first sat under Inbox); no count badge.
- Laid out like Employers: `WorkspacePageHeader` "Announcements", description "Send news to every student's phone.", action **New announcement**.
- **List** (newest first, 20 per page, the shared `Pagination` without the rows-per-page select): a table in a card at 1280 px and up, stacked rows below 768 px like the Employers list.

| Column | Value |
|---|---|
| Announcement | the title (bold, one line) and the message start (muted, one line) |
| Sent by | the staff member's name |
| Sent | date and time, Yangon (`formatDate` + time, as Consultations) |
| Students | `recipients` |
| Phones | by the row's `status`, computed on the server from `now()`: `done` → "{reached} of {targeted}"; `sending` (`send_finished_at` NULL, under 2 minutes old) → "Sending…"; `unfinished` (NULL, older) → "Alerts didn't finish" (warning text) |

- Clicking a row opens a read-only dialog with the whole message, sender, time and the counts. No edit or delete anywhere (decision 8).
- Empty: "No announcements yet" / "Announcements you send reach every student's phone." Error: "Couldn't load announcements." + **Try again**. Loading: `TableSkeleton`.
- Refresh: on load and on window focus; the send invalidates the list.

#### New announcement dialog

Reuses the Employers Add dialog pattern (`Dialog` + `FormField`), two views in the same dialog:

1. **Write:** **Title** (required, 1–80, counter) and **Message** (required, 1–1000, textarea with counter, line breaks kept). Both trimmed; zod schema in `src/features/announcements/schemas.ts` shared by the form and the action. Buttons **Cancel** and **Continue** (disabled while invalid).
2. **Confirm:** title "Send to {n} students?" ({n} = active students, read when the view opens; the toast shows the stored `recipients`, which can differ), body "It goes to every active student now. It can't be edited or deleted after sending.", a preview card (title and message as the phone list shows them), buttons **Back** and **Send**. While the count loads, **Send** is disabled (spinner in the title); if the count fails: "Couldn't count students." + **Try again**; with 0 active students, **Send** is disabled: "No active students to send to." While sending, **Send** shows a spinner and both buttons and closing are disabled.

- Result: success toast "Sent to {recipients} students · {reached} of {targeted} phones reached", the dialog closes, the list shows the new row on top. Firebase failing for every phone still succeeds (rows are written); the toast says "Sent to {recipients} students · alerts didn't reach any phone". A replay that finds the alerts still going out (or cut off): "Sent to {recipients} students · alerts still sending".
- `FAILED` returned by the server (the transaction rolled back, nothing written): "Couldn't send. Nothing was sent; try again." stays in the dialog, inputs kept, same `request_key`.
- No answer or an unexpected error (network, timeout, server stopped): "We couldn't confirm the send. Press Send again; it won't send twice." The dialog stays open with the same `request_key` and the list is refreshed. Closing it then asks "Close without confirming? It may already have been sent."
- `ALREADY_SENT` (same key, changed text, after an unconfirmed send): "This announcement was already sent as first written. Close and send a correction if needed." Only **Close** remains.
- A `request_key` (uuid) is made when the dialog opens and sent with the action; reopening the dialog makes a new one.

#### Status table

| # | Status (how known) | Staff who sends | Other staff | Student | Can still do |
|---|---|---|---|---|---|
| 1 | Writing (dialog open, key K, nothing stored) | Title and message with counters; Cancel / Continue | nothing | nothing | Cancel (K discarded), Continue |
| 2 | Confirm (count n read on open) | "Send to {n} students?", preview; Back / Send (disabled while the count loads, or n = 0) | nothing | nothing | Back (keeps K), Send |
| 3 | Sending, not committed | Spinner; buttons and closing disabled | nothing | nothing | wait |
| 4 | Sending, committed (`send_finished_at` NULL, under 2 min) | Spinner | Row "Sending…" | Row in Notifications (unread; bell +1); alerts arriving where the switch is on and a phone is signed in | Student: open the row or page |
| 5 | Sent (`send_finished_at` set) | Toast with counts (or "alerts didn't reach any phone"); dialog closes | Row "{reached} of {targeted}" | Same as 4; switch off, signed-out or locked phones show no alert (Android locked: shown after unlock) | View details; send a correction. No edit, delete or retry |
| 6 | Sent, alerts unfinished (NULL, 2 min or more) | "We couldn't confirm…", or "alerts still sending" on a replay | Row "Alerts didn't finish" (may later turn to counts if the send ends late) | Row present; some phones may have the alert | View details only; no re-push |
| 7 | Failed, nothing written (`FAILED` / `INVALID`) | "Couldn't send. Nothing was sent; try again."; inputs and K kept | nothing | nothing | Send again (same K), Back, Cancel |
| 8 | Unknown (no answer) | "We couldn't confirm the send…"; K kept | Row may exist (4–6) | Row may exist | Send again with K (gives 5/6, or a first send); Close with a warning |
| 9 | Replay with K | Same text: stored result (5, or "alerts still sending"). Changed text: `ALREADY_SENT`. Another staff member's K: `INVALID` | — | unchanged | Close |

Worked examples: (5) 16 students, 3 phones, one with the switch off → recipients 16, targeted 2, reached 2. (6) The server stops after the commit → 16 rows, "Alerts didn't finish" after 2 min; Send again with K → "Sent to 16 students · alerts still sending". (7) A student deactivated mid-insert → `FAILED`, 0 rows; Send again → 15 rows.

Copy (en, my; Myanmar drafted by the agent, checked later by a native speaker):

| Key | en |
|---|---|
| `sidebar.announcements` | Announcements |
| `announcements.title` | Announcements |
| `announcements.description` | Send news to every student's phone. |
| `announcements.new` | New announcement |
| `announcements.columns.*` | Announcement · Sent by · Sent · Students · Phones |
| `announcements.phones` | {reached} of {targeted} |
| `announcements.sending` | Sending… |
| `announcements.unfinished` | Alerts didn't finish |
| `announcements.empty` / `emptyHint` | No announcements yet / Announcements you send reach every student's phone. |
| `announcements.error` | Couldn't load announcements. |
| `announcements.form.title` / `message` | Title / Message |
| `announcements.form.continue` / `back` / `send` | Continue / Back / Send |
| `announcements.confirm.title` | Send to {n} students? |
| `announcements.confirm.body` | It goes to every active student now. It can't be edited or deleted after sending. |
| `announcements.sent` | Sent to {recipients} students · {reached} of {targeted} phones reached |
| `announcements.sentNoPhones` | Sent to {recipients} students · alerts didn't reach any phone |
| `announcements.sendError` | Couldn't send. Nothing was sent; try again. |
| `announcements.sendUnknown` | We couldn't confirm the send. Press Send again; it won't send twice. |
| `announcements.closeUnconfirmed` | Close without confirming? It may already have been sent. |
| `announcements.alreadySent` | This announcement was already sent as first written. Close and send a correction if needed. |
| `announcements.sentPending` | Sent to {recipients} students · alerts still sending |
| `announcements.countError` / `noStudents` | Couldn't count students. / No active students to send to. |

#### Server

| Action / read | Input | Result |
|---|---|---|
| `GET /api/announcements` (guarded route handler for TanStack) | `?page=<n>` | `{ total, items: [{ id, title, body, sentByName, sentAt, recipients, phonesTargeted, phonesReached, finishedAt, status: 'sending' \| 'unfinished' \| 'done' }] }` |
| `GET /api/announcements/recipients` | — | `{ count }` (active students now; for the confirm view) |
| `sendAnnouncement` (Server Action) | `{ requestKey, title, body }` | `{ id, recipients, phonesTargeted: number \| null, phonesReached: number \| null }` (null while `send_finished_at` is NULL) or `{ error: 'UNAUTHORIZED' \| 'INVALID' \| 'FAILED' \| 'ALREADY_SENT', id? }` (`UNAUTHORIZED`: no staff session) |

Example list item:

```json
{ "id": "4", "title": "Office closed on Friday", "body": "Our Yangon office is closed on Friday 19 December. Chat stays open.",
  "sentByName": "Thiha", "sentAt": "2026-12-12T03:00:00Z", "recipients": 16, "phonesTargeted": 3, "phonesReached": 3,
  "finishedAt": "2026-12-12T03:00:02Z", "status": "done" }
```

`sendAnnouncement` (`src/lib/server/announcements.ts`):

1. `getStaff()`, zod parse.
2. One transaction (explicit 15 s timeout; Prisma's default is 5 s): `INSERT INTO announcements … ON CONFLICT (request_key) DO NOTHING RETURNING id`; on conflict, read the row by `request_key` and `sent_by = me`: same `title` and `body` → return its stored result (no second insert, no second push); different text → `{ error: 'ALREADY_SENT', id }`; a key used by someone else → `INVALID`. Any error before the commit rolls back and returns `FAILED`. Then `INSERT INTO notifications (student_id, actor_id, audience, event_code, payload, target, dedupe_key, notified) SELECT … FROM users WHERE role = 'student' AND "deactivatedAt" IS NULL` with `payload = {announcementId}`, `target = {kind: 'announcement', id}`, `dedupe_key = 'announcement-<id>'`, `notified = true`; then `UPDATE announcements SET recipients = <rows inserted>`, only after the notifications insert and in the same transaction (the trigger refuses rows once it is set).
3. After commit: read the tokens: `device_tokens t JOIN sessions s ON s.id = t.session_id AND s."userId" = t.user_id AND s."expiresAt" > (now() AT TIME ZONE 'UTC')` (`expiresAt` has no time zone), for the recipients, minus students with `user_preferences.notify_announcements = false`; each token paired with its `notifications.id` by `n.student_id = t.user_id AND n.dedupe_key = 'announcement-<id>'`, never by position.
4. Send with `src/lib/server/announcement-push.ts` (message shape: [mobile 22, Push message](../../../meetta-v3/docs/features/22-announcements.md#push-message-one-rule-source-srclibserverannouncement-pushts-in-telent-os)), `sendEach` in batches of 500, one after another, each with a 10 s limit and 60 s in all (well under the 2-minute Sending label); a failed or late batch counts its tokens as not reached ("reached" = FCM confirmed it; a late batch may still reach some phones).
4a. Tokens FCM answers `registration-token-not-registered` or `invalid-registration-token` are dead for good: `DELETE FROM device_tokens WHERE token = ANY(...)` (user, 2026-12-11, during UAT). A failed delete is logged (`announcements.tokens_remove_failed`) and changes nothing else. The app posts its new token on its next launch.
5. `UPDATE announcements SET phones_targeted, phones_reached, send_finished_at = now()` and return.

- After the commit the action never returns an error: any failure in steps 3–5 finishes with the counts so far, or leaves `send_finished_at` NULL, and returns `{ id, recipients, … }`.
- If telent-os is hosted serverless later, the announcements page sets `maxDuration` above 60 s (hosting isn't decided; noted for the hosting step).

- Firebase: `firebase-admin` (new dependency; read its current docs through Context7 before coding), initialised once per server from `FIREBASE_SERVICE_ACCOUNT_JSON` (server env only). Missing or unreadable key: rows are still written, targeted = the token count, reached = 0, and the server log says "announcement push: no Firebase key" (no key content in logs).
- `firebase-admin.ts` and `announcement-push.ts` import `server-only`. A key parse or init error is caught and logs only the fixed line (never the error object: a `JSON.parse` message can quote the key). FCM results are logged as counts and error codes only, through fixed lines like the other server logs. Logs never contain tokens, the key or student emails.

#### Files (one editor each)

| Files | Editor |
|---|---|
| `src/lib/server/announcements.ts` (send, list, recipients count; + tests), `src/lib/server/announcement-push.ts` (+ tests), `src/lib/server/firebase-admin.ts`, `src/app/api/announcements/route.ts`, `src/app/api/announcements/recipients/route.ts`, `src/features/announcements/actions.ts`, `schemas.ts` (+ tests), `package.json` (`firebase-admin`), `.env.example` (`FIREBASE_SERVICE_ACCOUNT_JSON=` empty), `prisma db pull` | backend (telent-os) |
| `src/features/announcements/` (queries, `AnnouncementsView.tsx`, `NewAnnouncementDialog.tsx`, `AnnouncementDetailDialog.tsx`), `src/app/(workspace)/announcements/page.tsx`, `AppSidebar.tsx` (item under Inbox) | ux (flows, states, dialog behaviour) and ui (layout); ux owns queries and dialogs' behaviour, ui owns components |
| `src/common/i18n/dictionaries/en.json`, `my.json`: `announcements.*`, `sidebar.announcements` | ux |

#### Acceptance checks

- [ ] A staff member (admin and super admin) sends: one announcement, one row per active student, toast with the counts, the row on top of the list; a deactivated student gets no row.
- [ ] Double-clicking **Send**, or replaying the action with the same `requestKey`, writes once and pushes once; another staff member's key is refused; same key with changed text → `ALREADY_SENT`, nothing written.
- [ ] A send whose answer is lost (action aborted after commit), then **Send** again: one announcement; the toast shows the stored result.
- [ ] Invalid input (empty, 81-character title, 1001-character message) is refused by the form and by the action.
- [ ] By test, not a live send: no Firebase key → rows written, Phones "0 of N", the log names no secret; one `sendEach` batch throwing → its tokens not reached, the rest sent; `status` is `sending` / `unfinished` / `done` from `finishedAt` and `sentAt`.
- [ ] A student session gets 401 on both routes and the action.
- [ ] Dark mode, Myanmar, 1280 px (table fits its card) and 375 px.

## Decisions from grilling

See [mobile 22](../../../meetta-v3/docs/features/22-announcements.md#decisions-from-grilling-2026-12-11).

## Links

- [Mobile 22](../../../meetta-v3/docs/features/22-announcements.md) · [19 Notifications](19-notifications.md) · [21 Employers](21-employers.md) (page and dialog pattern)
