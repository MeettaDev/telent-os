# UAT — Area 06 Shared checklist

Area docs: [mobile](../../../meetta-v3/docs/features/06-shared-checklist.md) · [admin](../features/06-checklist-process-view.md). Built 2026-12-02: meetta-v3 `d2d82dd` (06.2, local); telent-os `9de5978` (06.2 confirm sets the stage), 06.3 commit below. 06.1 was done before the grill. Run **after [05](05-plan-confirmation.md)** on the same test student: every check here needs a confirmed plan. Mark each line ✅ or note what went wrong.

## Before you start

1. Admin (in `telent-os`): `npm run dev`, sign in with `UAT_SUPER_ADMIN_EMAIL` / `UAT_SUPER_ADMIN_PASSWORD`.
2. Mobile server (in `meetta-v3`): `npm run auth:dev` (port 3005). Sign in as your 05 test student.

## Before a confirm (any student without a confirmed plan)

- [ ] App Journey and Tasks: only Consultation is open; Documents → Study are locked and can't be opened.
- [ ] Admin student → **Checklist**: "Plan not confirmed yet" in a dashed box; breadcrumb Students / name / Checklist.

## 06.2 App after you confirm in 05

- [ ] Tasks: Consultation done; Documents current with 6 rows in this order: Passport copy, Photo, Legalized papers, Application form, TOPIK Level <your target>, Bank balance. Application, Visa, Arrival, Study locked.
- [ ] Journey shows the same: Documents as the current stage, the same counts.
- [ ] Tap Passport copy → today's passport screen opens (its inside is still the old screen until 07).
- [ ] Kill and reopen the app (or sign in on Expo web): the same list.
- [ ] Sign out and in as another student: you never see the first student's tasks.
- [ ] Myanmar and dark mode on Journey and Tasks.

## 06.3 Admin checklist page

- [ ] Header: version, template revision, confirmed date, school · program, one-line description.
- [ ] Stage nav opens the first stage with tasks (Consultation, done); each stage shows its tasks; a task expands to steps, sub-steps and papers (code + requirement); Completed rows show a date.
- [ ] Same tasks, order and status as the app.
- [ ] Student detail → Journey shows **Documents** after the confirm (was Consultation).
- [ ] After the 05 replacement (v2 confirmed): **Active / Previous** switch appears; Previous is marked read-only and shows v1's tasks; Active shows v2's.
- [ ] Myanmar, dark mode, phone width (stage nav scrolls sideways, no page scroll).

## Look

- [ ] Myanmar text on the new app rows and the admin page reads right (team-written).

## Known and accepted

- Statuses are read-only until 07; nothing on these screens changes a task.
- Application, Visa, Arrival and Study keep their old screens until 10–12; they stay locked.
- A replacement starts fresh; carrying finished work over comes in 07.

## Result

- Date tested:
- Accepted: yes / no
- Problems found:
