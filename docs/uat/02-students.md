# UAT — Area 02 Students

Area doc: [02-students.md](../features/02-students.md). Built 2026-12-01: telent-os `632c237` (02.1), `e61822f` (02.2), `659239e` (02.3), `edf68cb` (02.4); meetta-v3 `37bb556` (02.2 sign-in claim). Mark each line ✅ or note what went wrong; problems go back to their owner before the area is accepted.

## Before you start

1. Restart the mobile auth server so it runs the 02.2 sign-in code (in `meetta-v3`): `npm run auth:dev` (port 3005).
2. Start the admin (in `telent-os`): `npm run dev`, then sign in with `UAT_SUPER_ADMIN_EMAIL` / `UAT_SUPER_ADMIN_PASSWORD`.
3. Have a phone with the app and a Gmail **you control that has never signed in to Meetta**. The student you add with it stays in the database (02 has no delete), so pick one you're happy to keep as a test student.

## 02.1 Students list

- [ ] `/students` (sidebar **Students**) lists the real students, newest first; staff never appear.
- [ ] Each row shows name, email (or "—"), photo or initials, sign-up badge, journey stage, next action, whose turn, next check, owner.
- [ ] Search by name and by email (results after a short pause); a search with no match shows the empty message.
- [ ] Whose-turn pills ("Meetta’s turn", "Student’s turn", "Office’s turn", "No one’s turn") filter the list.
- [ ] Page size and paging work; reload and Back keep the same search, filter and page.
- [ ] Myanmar, dark mode and phone width look right.

## 02.2 Add student and claim on Google sign-in

- [ ] **Add student** (Students page or My Work): name, Gmail typed twice, owner (pick from the staff suggestions), contact channel, next action, due date. Mismatched Gmails, an invalid Gmail and a past date show their messages.
- [ ] Add the student with **your test Gmail**. They appear as **Not signed up yet** with the owner and next action.
- [ ] Adding the same Gmail again shows **Already added — not signed up yet** with Open student.
- [ ] The pencil on that row edits the name (the Gmail doesn't need retyping when unchanged).
- [ ] On the phone, sign in with **Google** using that Gmail → you land in the same student; onboarding continues (no second journey).
- [ ] Back in the admin, the student now shows **Signed up <date>**; the pencil is gone; adding that Gmail again shows **This student already uses the app**.
- [ ] Optional: an Apple sign-in whose email already belongs to a student shows the account-link message instead of merging.

## 02.3 + 02.5 Student detail

The 02.5 layout (telent-os `f2346d2`, `319f77e`, `69a0055`) replaced the 02.3 page; these lines cover both.

- [ ] A click anywhere on a Students list row opens the student (the pencil still edits).
- [ ] Header: "← Back to Students" link above, avatar or initials, name, status badge, contact line (channel · phone · "added <date> by <staff>", or the sign-up date). Buttons: Plan, Record consultation (only when allowed), Set next action.
- [ ] **Overview / Profile** pills; Profile shows onboarding answers with readable labels ("—" when empty) and saved universities with route names. Reload and Back keep the tab.
- [ ] Stepper shows the 6 stages from the student's stage (done / current / upcoming), fully rounded pills with a date line; tabs and stepper stay on top while you scroll.
- [ ] Click a stage: Consultation shows the Consultation card; another stage shows its tasks (Document · App shows · Whose turn · Due, grouped Checking → To do → Long-term → Later → Done), or "The checklist starts after <name> confirms the plan". Reload keeps `?stage=`.
- [ ] Banner matches the student's state: Not booked ("Waiting for the student to book…", plus last no-show/cancel), Consultation booked, Plan to write, Plan sent ("Waiting for <name> to confirm plan vN"), Change requested, Plan confirmed (stage name + Open checklist). Check the ones your students have; 04–06 walk through the rest.
- [ ] On a student whose booking start time has passed: **Mark as completed** → banner moves to "Write the plan for <name>". Before the start time there's no button.
- [ ] Consultation card: 4 numbered steps (book, call, write the plan, student confirms); green check when done, blue number and blue text on the next open step; real dates, version and who.
- [ ] Contact and intake card (channel, phone, goal, timing, education; pencil only for unclaimed students); Next action card; Plan summary card once a plan was sent, linking to the plan page.
- [ ] **Set next action** with an owner, Meetta’s turn, an action and a date → saved toast; the Students list row shows the change without a reload.
- [ ] Meetta’s turn without an owner shows "Choose an owner…"; a past date is refused.
- [ ] Open the same student in a second tab, save there, then save in the first tab → "Someone else changed this student" and the page refreshes.
- [ ] `/students/MM-2026-0150` shows "not found".
- [ ] Myanmar, dark mode, and phone width (one column; the stepper scrolls sideways).

## 02.4 My Work

- [ ] My Work shows only two tiles: **Consultations today** and **No next action**; the panels below show empty states; the sidebar shows no fake counts.
- [ ] **No next action** matches the number of students with no next action or an overdue next check, and opens the Students list with a removable **Needs a next action** chip.
- [ ] The header search goes to the Students list with your text.

## Known and accepted

- A student who signed up on the phone and later uses Google on the **web** gets "account not linked"; web Google's refusal still shows Better Auth's own page.
- Myanmar dates show in English in some browsers.
- Staff-added students can't be deleted yet; test student 21 "UAT Added Student" stays.
- Message, Ask for a file, document review, Activity log, People and the `M-…` id stay hidden until their areas.
- 02.6 (intake fields and contact history) isn't built yet; the area is accepted after its lines are added.

## Result

- Date tested:
- Accepted: yes / no
- Problems found:
