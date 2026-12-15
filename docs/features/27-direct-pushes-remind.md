# 27 — Direct pushes and Remind

Platform: Admin (`telent-os`) · Other side: [mobile 27](../../../meetta-v3/docs/features/27-direct-pushes-remind.md)

## Goal

Staff-action pushes go out through our own Firebase sender (area 22's) instead of a pushing chat line, so a tap opens the related page in the app. The **Remind** pill on a student's To do task sends a reminder. Grilled 2026-12-14 and 2026-12-15.

## Current state (from code)

- `postChatEvent` (`src/lib/server/chat-events.ts` 166) decides push after commit (`reads()`: active student, then `notify_tasks`, no row = on) and posts a non-silent line with `mentionedUsers: [student]`; Stream pushes it.
- Writers that write a student `notifications` row and pass `{ push }`: `student-plan.ts` (send plan; decline change request), `evidence-review-actions.ts` (decide; decidePaper on the closing paper), `consultation-outcome.ts` (completed, no-show, reschedule), `consultation-actions.ts` (complete, no-show), `inbox-book-call.ts` (Book a call). Inserts are `ON CONFLICT DO NOTHING` without `RETURNING`. Most dedupe keys can be rebuilt from the event, but `papers_closed` (`attempt-<id>-close-<sequence>`) needs the closing sequence, which only the transaction knows.
- Our FCM sender: `announcement-push.ts` (`pushAnnouncement`, batches, limits, dead-token codes), `firebase-admin.ts` (`fcmSender()`), `announcements.ts` (`pushTargets`: signed-in, unexpired sessions; `removeGoneTokens`).
- Remind: `StageTasksCard.tsx` 215-224 logs to the console. It shows on To do rows with no attempt for an active student (`actionFor`, 252-261). Label `detailLayout.stage.remind` (en "Remind", my "သတိပေးရန်").

## Steps

The step list, the push message, the SQL, the student side and the decisions live in [mobile 27](../../../meetta-v3/docs/features/27-direct-pushes-remind.md#steps). This doc details the admin side.

### 27.1 Direct pushes

**Status:** committed 2026-12-15. Security nothing blocking; edge-cases 1 blocking (overlapping Messages saves), fixed and rechecked. Real-phone checks wait for the area UAT on UAT 27.

**Base commits:** meetta-v3 `5193736`, telent-os `12eefd4` (`dev`, 2026-12-15). Docs and the 27.2 SQL approved by the user 2026-12-15.

#### Push sender

- **One rule source:** new `src/lib/server/student-push.ts`: `pushStudentNotification({ studentId, notificationId, actorId })`. After the write commits, it reads in one statement the row `WHERE n.id = $notificationId AND n.student_id = $studentId AND n.actor_id = $actorId AND n.audience = 'student' AND n.notified`, the student's active state and `notify_tasks` (no row = on), and only that student's signed-in phones (`t.user_id = $studentId`, the `pushTargets` join: session set, unexpired). Nothing to send → returns. Then one FCM message per phone ([mobile 27, Push message](../../../meetta-v3/docs/features/27-direct-pushes-remind.md#push-message-one-rule-source-telent-os-srclibserverstudent-pushts)) through `fcmSender()`, then `removeGoneTokens` for dead tokens.
- **Text:** English, built on the server from `event_code` and `payload` (new `student-push-text.ts`, one test per row of the mobile table; booking times in Yangon time with the app's format).
- **Shared code:** the batching, time limits and error-code logging move out of `announcement-push.ts` into a shared helper that both senders use (no behavior change for announcements; their tests stay green).
- **Never blocks or fails the action:** called after commit, capped at 8 s, never throws; logs carry the event code, counts and FCM codes only (no token, text or student id; announcements keep logging only `id=`). One rule: the Server Action schedules it with `after()` from `next/server` (backend checks the bundled Next 16 docs); the writers take a `defer` function so tests run without a request scope.
- **`notified` means "eligible to push"**, not "delivered": Task updates turned off between the write and the push, or no phone, leaves `notified = true` with no push.
- **Call sites:** each writer's notifications insert gets `RETURNING id`, taken inside the transaction (also on `decidePaper`'s `closeLines` replay; keys lowercase as stored). The writer keeps `postChatEvent(...)` (now always silent) and calls the sender only when **this call inserted the row**, or on its own replay (the 19.3 rule: the stored row's `actor_id` is this staff member and its `notified` decides). A second entry point that finds a row another call wrote (Consultations-page Complete, then `record()`) sends nothing. `postChatEvent` drops the `push` option, `mentionedUsers` and the `notifyTasks` read; the "silent unless push" comment becomes "always silent".
- **Duplicates:** an own replay can push again. Android replaces it (same `notification-<id>` id); iOS collapses it with `apns-collapse-id: notification-<id>`.
- **Chat badge:** staff-action lines no longer count as unread in Stream, so they stop raising the Chat tab badge; the Notifications bell counts them (as today).
- **Release order:** 27.1 commits both repos together; the telent-os sender must never ship after the meetta-v3 `chatLevelFor` change (messages-off students would lose staff-action pushes in between).

#### Files (one editor each)

| File | Editor |
|---|---|
| `src/lib/server/student-push.ts`, `student-push-text.ts` (new) and tests; `announcement-push.ts` (shared helper) and test | backend (telent-os) |
| `src/lib/server/chat-events.ts` and test; `student-plan.ts`, `evidence-review-actions.ts`, `consultation-outcome.ts`, `consultation-actions.ts`, `inbox-book-call.ts` and their tests | backend (telent-os) |
| `docs/features/19-notifications.md` (push now in 27), this doc | lead |

#### Acceptance checks

- [ ] For each always-push action and each ticked action: one FCM call per signed-in phone with the documented data; the chat line is silent with `skip_push` (unit tests with a fake sender and a fake Stream port).
- [ ] Unticked action, Task updates off, deactivated student, no phone: no FCM call; the row is as before.
- [ ] A dead token is deleted after the send.
- [ ] The sender pushes only a row matching its id, student and actor, and only that student's phones (db test with two students holding the same key; security B1).
- [ ] A second entry point that finds an existing row (Complete on the Consultations page, then `record()`) sends no push; an own replay does.
- [ ] `papers_closed` pushes once, with the id taken in the transaction.
- [ ] Announcements still send and count as before (22 tests).
- [ ] Live loop on UAT 27: a ticked Fix pushes to the user's phone and the tap opens the document (with the user, in UAT).

### 27.2 Remind

**Status:** committed 2026-12-15. Security, edge-cases and ui nothing blocking. Live sends, the last-reminder line and the notifications-off note wait for the area UAT on UAT 27.

**Base commits:** meetta-v3 `465111e`, telent-os `3101f38` (`dev`, 2026-12-15). SQL applied 2026-12-15.

#### Who

Active staff (`admin`, `super_admin`) on an active student's page. Every read and the send call `getStaff()`; `actor_id` comes from the session. The pill stays hidden for a deactivated student (16.2).

#### Remind dialog (new `src/features/students/components/detail/RemindTaskDialog.tsx`)

Built like `DeactivateStudentDialog` (`Dialog`, title, description, `pillActionClass` buttons; same density, both themes, phone width). Opening it creates a `requestKey` (uuid) and reads the task's reminder info.

- **Title:** "Send a reminder?"
- **Description:** "{student name} gets a notification: “Reminder: {task title} is waiting for you”."
- **Last reminder** (only when one exists): "Last reminded {date, time} by {staff name}." (Yangon time, the admin's date format; "by a staff member" when the name can't be read.) No limit: staff can still send.
- **Task updates off:** "{student name} has task notifications off: this adds it to their list without a phone alert."
- **Buttons:** **Cancel**, **Send reminder** (disabled and showing the pending state while sending).
- **Loading:** the info line shows a skeleton line; **Send reminder** works without it. **Info failed:** the lines are left out; sending still works.
- **After send:** dialog closes, `toast.success("Reminder sent")`.
- **Errors (toast.error, dialog closes; the student's checklist and detail reload on `NOT_TODO`, `NOT_FOUND` and `STUDENT_DEACTIVATED`):** `NOT_TODO` "{task title} isn't waiting on {student name} any more."; `NOT_FOUND` "This task is no longer on {student name}'s checklist."; `STUDENT_DEACTIVATED` (the existing code) "This student is deactivated."; `FORBIDDEN` "Your session ended. Sign in again."; anything else "Couldn't send the reminder. Try again." (dialog stays open).
- Copy in `en.json` and `my.json` under `detailLayout.stage.remindDialog.*` (ux).

#### Server (`src/lib/server/task-reminders.ts`, Server Actions in `src/features/students/actions`)

- `taskReminderInfo({ studentId, taskId })` → `{ ok: true, lastAt: string | null, lastByName: string | null, notifyTasks: boolean } | { ok: false, error: 'FORBIDDEN' | 'INVALID' | 'FAILED' }` (the wrapper refuses without redirecting). The latest `task_reminder` row of that student with `payload->>'taskId' = taskId`; staff name read live.
- `remindTask({ studentId, taskId, requestKey })` (zod `.strict()`: positive int, uuid, uuid) → `{ ok: true } | { ok: false, error: 'NOT_TODO' | 'NOT_FOUND' | 'STUDENT_DEACTIVATED' | 'FORBIDDEN' | 'INVALID' | 'FAILED' }` (`FAILED` = any database error).
  - **Replay first:** look up `remind-<requestKey>` for this student. Found with the same `taskId` → `ok`, no push; with another `taskId` → `INVALID`.
  - **One To do rule:** a pure `canRemind(task)` (`taskGroup(task) === 'todo'` and `latestAttempt === null`) in `src/features/students/lib/stage-tasks.ts`, used by both `actionFor` and `remindTask`. The action loads the task through the `student-checklist.ts` loader of the student's **active** checklist (same read as the page), so the server answer matches the pill. Not on the active checklist → `NOT_FOUND`; `canRemind` false → `NOT_TODO`; student deactivated → `STUDENT_DEACTIVATED`.
  - Then `INSERT … ON CONFLICT (student_id, audience, dedupe_key) DO NOTHING RETURNING id`; after commit, push only when a row came back: `pushStudentNotification({ studentId, notificationId, actorId })`.
  - Target: `stageKey` = the task's stage; `stepKey` = its first step that isn't approved, else its first step; left out when the task has no steps (the app opens the stage page).
  - Remind and the student's send landing in the same second can remind a task already sent: accepted (the tap opens the task, shown as Checking).
  - Title and target come from the database, never from the client. The title is the `{ en, mm }` the page shows (placeholders filled), each cut to 200 characters with "…" so the payload CHECK always passes.
  - Both actions return a refusal result (not `redirect`) when `getStaff()` is null. Every database error becomes the generic "Couldn't send the reminder" result; no database message reaches the client or the log text.
  - A task on an archived journey or an old checklist gives `NOT_FOUND` (db test; the SQL trigger accepts any journey of the student, the action enforces the active checklist).

#### Status table (Remind)

| Task / student state | Pill | Send result | Student sees |
|---|---|---|---|
| To do, no attempt, active | Remind | row + push (if Task updates on and a phone is signed in) | row; push opens the task |
| Same, reminded before | Remind | dialog shows last reminder; sends again | another row and push |
| Student sent the task after the page loaded | Remind (stale) | `NOT_TODO`, list reloads | nothing |
| Task approved / long-term | none | — | — |
| Task left the checklist (new plan) | Remind (stale) | `NOT_FOUND`, list reloads | nothing |
| Student deactivated meanwhile | Remind (stale) | `STUDENT_DEACTIVATED` | nothing |
| Staff session ended mid-dialog | Remind | `FORBIDDEN` ("Your session ended…") | nothing |
| Retry of a sent reminder after the student sent the task | — | `ok`, no second row or push (replay first) | one row |
| Two staff send at once | Remind | both send (no limit, user Q2) | two rows |
| Double click / retry | — | one row (`requestKey`) | one row |

#### Files (one editor each)

| File | Editor |
|---|---|
| `src/lib/server/task-reminders.ts` and tests (`.test.ts`, `.db.test.ts`), the two Server Actions, `canRemind` in `src/features/students/lib/stage-tasks.ts` and its test | backend (telent-os) |
| `RemindTaskDialog.tsx`, `StageTasksCard.tsx` (open the dialog), the query/mutation hooks in `src/features/students/queries.ts`, `en.json` / `my.json` keys | ux |
| Look of the dialog against `DeactivateStudentDialog` (review, fixes in `RemindTaskDialog.tsx` styling only through ux) | ui |

#### Acceptance checks

- [ ] Remind on a To do row opens the dialog with the right title and, after a send, the last-reminder line.
- [ ] Send writes one row and pushes once; a double click writes one row.
- [ ] Stale page after the student sends: `NOT_TODO` toast, list reloads.
- [ ] Task updates off: the dialog shows the note; the row is written, no push.
- [ ] A student session or a deactivated admin is refused; a task of another student gives `NOT_FOUND`.
- [ ] Dark mode, 1280 px and 375 px.

## Links

- Mobile: [27](../../../meetta-v3/docs/features/27-direct-pushes-remind.md) · [19](19-notifications.md) · [22](22-announcements.md)
