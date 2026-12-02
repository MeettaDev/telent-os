# UAT — Area 05 Plan confirmation

Area docs: [admin](../features/05-plan-confirmation.md) · [mobile](../../../meetta-v3/docs/features/05-plan-confirmation.md). Built 2026-12-02: telent-os `81daa45` (05.1), `e841888` (05.4); meetta-v3 `141d364` (05.2), `20b5af8` (05.3), `2674dc8` (05.4, local). Run after [04 Send plan](04-send-plan.md) on the same test student. Mark each line ✅ or note what went wrong.

Confirming creates a permanent checklist, and requests and declines stay as history. Use one test student for the whole run.

## Before you start

1. Admin (in `telent-os`): `npm run dev`, sign in with `UAT_SUPER_ADMIN_EMAIL` / `UAT_SUPER_ADMIN_PASSWORD`.
2. Mobile server (in `meetta-v3`): `npm run auth:dev` (port 3005). Both `.env` files already hold `ADMIN_CONFIRMATION_TOKEN`; `meetta-v3/.env` has `ADMIN_API_BASE_URL=http://localhost:3000`.
3. From the 04 UAT you have a test student with a completed consultation and a **sent** plan (v1). Sign in as that student in the app.

## 05.3 Request a change (app → admin)

- [x] App plan screen shows **Confirm plan** and **Request a change**.
- [x] Request a change: pick a reason, write a message (counter to 2000), optionally pick a backup → Send → "Request sent to your counselor"; the plan screen shows "waiting for your counselor" and hides both buttons.
- [x] Admin: My Work shows **Change requests 1**; the tile opens `/students?changes=1` with the student and a removable chip.
- [x] Admin plan page shows the request box (reason, message, backup, "on version 1", time); **Confirm for student** is disabled with "The student has requested a change."

## 05.4 Decline

- [x] **Decline** → "Message to student" required (max 500) → the request box disappears, tile back to 0.
- [x] App (pull to refresh): "Your counselor kept your plan:" with your message; Confirm is back.

## 05.2 Confirm in the app

- [x] Tap **Confirm plan** → dialog → Confirm → you land on Tasks → Documents; the plan shows confirmed.
- [x] Admin plan page shows "Confirmed by <student> … (in the app)"; the form is locked.
- [x] Optional stale check: open the Confirm dialog in the app, send a new version from the admin, then confirm in the app → "Your counselor updated your plan", nothing confirmed.

## 05.4 Replacement

- [x] App: Request a change on the confirmed plan → Documents and Tasks stay open; the plan shows "waiting".
- [x] Admin: **Prepare replacement** → change the school → note "Sending creates version 2…" and "answers this change request" → **Send** → v2.
- [x] Prepare replacement → **Cancel** locks the form again; edit, reload, Prepare replacement again → "Unsent changes restored".
- [x] App: v2 shows with Confirm; Documents stays open (old checklist kept). Confirm v2 → confirmed.

## 05.1 Confirm for student (staff)

- [x] On a second test student with a sent plan (or after sending v3 here): **Confirm for student** → dialog shows "Version N · school · program", Confirm stays off until "Student agreed to this plan in person" is ticked → confirmed "(in person)".
- [x] App: "Confirmed by your counselor".

## Look

- [x] Myanmar text on every new screen and dialog (both apps) reads right — it was written by the team, not a native speaker.
- [x] Dark mode and phone width on the plan page, Decline dialog and the app plan screen.

## Known and accepted

- A confirmed checklist, sent plans, requests and declines can't be deleted.
- The Tasks screen still shows the existing task UI; real checklist tasks come in area 06 (which also decides whether finished work carries over to a replacement).
- If staff send at the same moment a student confirms, staff may see "A newer version was sent" instead of "The student confirmed this plan"; the plan stays confirmed either way.

## Result

- Date tested: 2026-12-02
- Accepted: yes (user)
- Problems found: none
