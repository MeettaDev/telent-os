# UAT — Area 04 Send plan

Area docs: [admin](../features/04-send-plan.md) · [mobile](../../../meetta-v3/docs/features/04-send-plan.md). Built 2026-12-02: telent-os `111a0fb` (04.1), `3cbfdf4` (04.2); meetta-v3 `eab29c9` (04.3, local). Run after (or together with) [02 Students](02-students.md). Mark each line ✅ or note what went wrong.

## Before you start

1. Restart the mobile server so it runs the 02–04 server code (in `meetta-v3`): stop the old one on port 3005, then `npm run auth:dev`.
2. Start the admin (in `telent-os`): `npm run dev`, then sign in with `UAT_SUPER_ADMIN_EMAIL` / `UAT_SUPER_ADMIN_PASSWORD`.
3. Pick a student you'll use for the whole flow. Both a consultation record and a sent plan are permanent, so use a test student (for example the student you add with your own Gmail in the 02 UAT, or users.id 21 "UAT Added Student").

## 04.1 Statuses and Record consultation

- [ ] The Students list and the student detail show **Onboarding** and **Consultation** as done / not yet, matching what you know about each student.
- [ ] On your test student, **Record consultation**: pick a past date and an hour between 09:00 and 20:00, Office or Online. A future hour is refused.
- [ ] After saving, Consultation shows done, and the booking appears on **Consultations** on that day as Completed by you.
- [ ] Record consultation is now unavailable ("Consultation already done"). A student with an open booking shows a hint linking to that day on Consultations.

## 04.2 Plan form

- [ ] From the student detail, open **Plan**. If the student saved a university in the app, its route and program are prefilled; otherwise the form is empty.
- [ ] Pick route → program (search works) → visa; fill start, TOPIK target, why (one reason per line), up to 2 backups, switch-if and a note. The phone preview shows the student's plan as you type; its Confirm / Request buttons are inactive.
- [ ] Leave the page and come back: your unsent changes are restored with a note.
- [ ] **Send plan** → v1 saved toast. Send stays disabled for a student without a completed consultation.
- [ ] Change something and send again → v2. Open the same plan in a second tab, send from one, then send from the other → "someone else sent a newer version" and your typing is kept.

## 04.3 Student sees the plan (app)

- [ ] Sign in as that student in the app (Google with the student's Gmail, or the test-student session on Expo web) and finish onboarding if needed.
- [ ] Before a consultation the plan is locked; after it, before a plan, it says preparing.
- [ ] After you sent the plan: Tasks shows "Your plan is ready"; the plan screen shows school, program, visa, start, TOPIK, the route name (not a code), reasons, backups, switch-if, note and "From <counselor>".
- [ ] Send v2 from the admin, pull down to refresh on the plan screen → v2 shows.
- [ ] Journey, My, Application and Visa show the same school, program and visa.
- [ ] Myanmar and dark mode look right.

## Known and accepted

- Confirming the plan and requesting a change come in area 05 (the app shows a "you'll confirm soon" note).
- A recorded consultation and a sent plan can't be deleted; a wrong plan is fixed by sending a corrected version before the student confirms.
- No catalog program has a visa yet, so staff always pick it; universities have no catalog key, so the app shows the university name as typed; the apply-by date isn't stored yet.
- Two identical Record consultation clicks at the same instant could save twice.

## Result

- Date tested:
- Accepted: yes / no
- Problems found:
