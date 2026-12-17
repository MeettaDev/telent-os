# 02 — Students list & detail from real data

> Grilled 2026-12-01 (area 02, area-level grill). Build from the decisions below.

Platform: Admin (`telent-os`) · Other side: none

## Goal
Show real students in the students list and student detail, read on the server from `users`, `onboarding_submissions`, and `student_journeys`. Replace mock string IDs with the integer `users.id`.

## Current state (from code)
- Routes: `src/app/(workspace)/students/page.tsx` (list), `students/[studentId]/page.tsx` (detail, uses `generateStaticParams` over mock `students`), plus `plan/` and `review/[documentId]/` children. `students/layout.tsx` wraps them in `StudentWorkspace` (sidebar shell).
- Data: everything comes from `src/features/students/stores/students-store.ts` (zustand `persist`, key `meetta-student-workspace-v1`, 603 lines). It holds `students`, `plans`, `reviews`, `documents`, `history`, `messages`, seeded by `createWorkspace()` in `src/features/students/mocks/students-data.ts` (6 fixture students with IDs like `MM-2026-0150`).
- Types: `src/features/students/types/student.ts` (`studentSchema`, `workspaceSchema`, zod).
- List: `StudentJourneys.tsx` → `StudentsToolbar.tsx` (filter by whose turn) + `StudentsTable.tsx` (journey step dots, "now" action, next check, owner). Search is client-side; `filterStudents` in `lib/student-workflow.ts`.
- Detail: `StudentDetailView.tsx` → `StudentDetailHeader`, `JourneyProgress` (6 stages), "now" card, `StudentDocuments`, `StudentGoals` (hard-coded TOPIK/bank copy), `StudentDetailSidebar` (intake details, timeline), `StudentActionDialog` (set next action, message, file request).
- Intake: `AddStudentDialog.tsx` (641 lines, react-hook-form + `studentIntakeFormSchema` in `lib/student-intake.ts`) lets staff create a student by phone/office/Viber/etc. with duplicate-contact detection (`findIntakeMatches`) and a consultation status (inquiry/scheduled/completed). Creates `STU-<uuid>` IDs. Owners are hard-coded `intakeOwners = { H, N }`.
- `AppSidebar.tsx` reads `useStudentsStore` for nav counts.
- DB: no admin code reads students yet. Since 03.1 the mobile onboarding save creates the student's `student_journeys` row (since 36.6 a staff-written onboarding snapshot creates it too); 03.4–03.6 read `booking` and `consultation_blocks`.

## Steps

Build one step at a time, back to back; one UAT after 02.4.

| Step | Platform | Scope |
|---|---|---|
| 02.1 | Admin | Students list from real users, onboarding and journeys |
| 02.2 | Both | Add student (staff-created row + journey) and claim on Google sign-in; schema SQL; closes the implicit email-linking gap |
| 02.3 | Admin | Student detail: profile, onboarding answers, saved universities, journey, real next-action dialog |
| 02.4 | Admin | Real dashboard shell (mock tiles removed; real consultations and "no next action" counts) |
| 02.5 | Admin | Student detail layout from the design (`meetta/student-detail.png`), real data only; Mark as completed on the page |
| 02.6 | Both | Add student intake (design `meetta/student-adding.png`), name/Gmail duplicate check, staff-only contact history; schema SQL; after 02.5 |
| 02.7 | Admin (SQL in mobile repo) | Consultation outcome, reschedule and Activity from the designs `meetta/consultation-steps.png`, `record-outcome.png`, `outcome-saved.png`; schema SQL; after 02.6 |

### 02.1 Students list

**Scope.** `/students` (sidebar "Students", all staff) lists every `role = 'student'` user from the database with the existing `StudentsTable` design: name, sign-up status, journey stage dots (from `current_stage`), now/next action, next check, owner, whose turn. Server paging (`GET /api/students?page=&pageSize=&q=&turn=`, page sizes 5/10/25/100, default per the repo rule), search by name or email (debounced, server), the existing whose-turn filter, table state in the URL, skeletons per `AGENTS.md`. Missing values show "—". Rows open `/students/<users.id>`.

**Files.** `src/lib/server/students.ts` (+ test), `src/app/api/students/route.ts`, `src/features/students/queries.ts`, `StudentJourneys.tsx`, `StudentsToolbar.tsx`, `StudentsTable.tsx`, dictionaries; remove the `students` list slice of the mock store and its tests; `AppSidebar.tsx` stops reading the store for counts.

**Acceptance.**
- [ ] The 3 real students show (2 onboarded students + the test student); staff never appear.
- [ ] Search, whose-turn filter and paging run on the server and survive reload and Back.
- [ ] **Reload** refreshes the current list query and keeps the selected filters and page when that page still exists.
- [ ] Non-staff get 401 from the route.

### 02.2 Add student and claim on Google sign-in

**Scope.** The existing **Add student** dialog keeps its look with fewer fields: **name** (required), **Gmail** (required, typed twice, compared on the server), **owner** (search input with suggestions from real staff), **contact channel**, **next action**, **due date**. Saving creates, in one transaction, a `users` row (`role = 'student'`, email trimmed and lowercased, `emailVerified = false`, `createdById` = session staff) and its active `student_journeys` row (owner, `custom_action`, `next_check`, `contact_channel`, `next_actor = meetta` when an owner is set). An email that already exists → "This student already uses the app" with a link to open them (a staff email → generic "email in use"). While unclaimed, staff can edit the name and Gmail; there is no delete in 02.

**Claim (mobile, `server/auth/firebase-plugin.ts`).** Where today's sign-in throws `409 FIREBASE_ACCOUNT_LINK_REQUIRED` (no Firebase account, no Google subject match, but an email match), one atomic step claims the row only if it is unclaimed — `role = 'student' AND "createdById" IS NOT NULL AND "claimedAt" IS NULL AND` no `accounts` row — setting `claimedAt = now()`, `emailVerified = true`, then inserting the Firebase account and creating the session. Any other email match keeps the 409. Emails match exactly after lowercasing (no Gmail dot/plus rewriting). The staff-entered name is kept; Google fills only the image. Log `student.claimed user=<id>` (no email, no token).

**Also (security, existing gap).** `account.accountLinking.disableImplicitLinking = true` in `meetta-v3/server/auth.ts`, so Better Auth never merges by email on its own (today an Apple sign-in with the same real email would silently merge into a Google student). `verify-firebase-token.ts` also requires the token email to appear in `firebase.identities.email`. Better Auth's `/update-user` is disabled on mobile (`disabledPaths`), so a student can't set their own name or image to arbitrary values (security, 02.1 review; the admin list already shows only `https://*.googleusercontent.com` images).

**SQL D (additive; applied by hand after approval, as in 03):**
```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS "createdById" integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "claimedAt" timestamptz;
ALTER TABLE users ADD CONSTRAINT users_email_lower CHECK (email = lower(email)) NOT VALID;
ALTER TABLE users VALIDATE CONSTRAINT users_email_lower;
-- separately (cannot run inside a transaction):
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS accounts_provider_account_key ON accounts ("providerId", "accountId");
```
Checked read-only on 2026-12-01: no mixed-case emails, no duplicate (`providerId`, `accountId`) pairs.

**Files.** Admin: `src/lib/server/students.ts` (`createStudent`, `updateUnclaimedStudent`), actions, `AddStudentDialog.tsx`, `lib/student-intake.ts` (slimmed schema, `intakeOwners` removed), dictionaries. Mobile: `server/auth.ts`, `server/auth/firebase-plugin.ts` (+ tests), `server/auth/verify-firebase-token.ts` (+ test), `prisma/schema.prisma` (`User.createdById`, `claimedAt`), `docs/features/00-auth.md` (linking rule names the claim exception and the implicit-linking setting), `docs/database.md`.

**Acceptance.**
- [ ] Staff add Aye Aye with her Gmail; she shows as **Not signed up yet** with owner and next action.
- [ ] She signs in with Google using that Gmail → same `users.id`; onboarding continues on the same journey (no second journey); the list shows **Signed up <date>**.
- [ ] A second concurrent claim, a staff email, an already-claimed student, and a row without `createdById` all keep the 409.
- [ ] An Apple or web-Google sign-in matching an existing email is refused, not merged.
- [ ] Uppercase input is stored lowercase; an existing email shows "already uses the app".

### 02.3 Student detail

**Scope.** `/students/<users.id>` (all staff) with the existing detail design: header (name, sign-up status, initials or Google image), journey progress (6 stages from `current_stage`), the now/next card, **onboarding answers** from the latest submission (goal, timing, education, fields, Korean, English, passport, birth year, phone; "—" when empty), **saved universities** (up to 3, university + route, from `university_submissions`), and the existing next-action dialog writing for real (`setNextAction`: custom action, next check, whose turn, owner; `turn = meetta` needs an owner; bumps `revision`, stale → `STALE`). Panels not real yet (documents, reviews, messages, history, the plan link and the review routes) are hidden until their areas (04, 07–11, 13). Non-numeric or unknown id → 404.

**Files.** `src/lib/server/students.ts` (`getStudent`, `setNextAction`), `src/app/api/students/[id]/route.ts`, actions, `StudentDetailView.tsx` and its sections, `StudentActionDialog.tsx`, `students/[studentId]/page.tsx` (no `generateStaticParams`), dictionaries; mock detail slices removed.

**Acceptance.**
- [ ] `/students/<id>` shows real onboarding, saved universities and journey; `/students/MM-2026-0150` is 404.
- [ ] Setting a next action persists across reload and another browser; a stale save gets a clear message.
- [ ] **Reload** refreshes the current student and visible section data while keeping the selected tab and stage.
- [ ] Hidden panels leave no gaps; phone width and Myanmar look right.

### 02.5 Student detail layout (done 2026-12-02)

Added during the 02–06 UAT (user, 2026-12-02), from the design `meetta/student-detail.png`. Real data only; parts of the design without data stay hidden until their areas (Message → 13, Ask for a file and document review → 07–11, Activity log, People, Legalization tab, staff booking, Record outcome tags and notes, the `M-…` student id).

**Layout** (the design is the reference; reuse existing cards, badges and buttons):
- **Header:** avatar, name, a status badge (from the banner state below), a contact line (contact channel · phone if any · "added <date> by <staff>" for staff-created students, else the sign-up date), the back button. Buttons: Set next action (primary, existing dialog), Plan, Checklist, Record consultation (existing, shown only when allowed).
- **Tabs:** Overview and Profile (`?tab=profile`). Profile holds today's onboarding answers and saved universities.
- **Stepper:** the 6 journey stages from the stored `current_stage` (before = done, equal = current, after = upcoming); numbered circles, the current stage's sub-label is the status badge label. The stages are clickable tabs (`?stage=<stage>`, default `current_stage`, user's call in UAT): Consultation shows the Consultation card; every other stage shows that stage's tasks from the active checklist (06.3 read), or "The checklist starts after <name> confirms the plan". Banner, Next action, Plan and Contact and intake show under every stage.
- **Tabs look:** pill segmented control as in the design.
- **Stage card** (user's second design, UAT): one shared card for every stage but Consultation, from the active checklist: columns Document · App shows (the student-app label) · Whose turn · Due, grouped Checking (`submitted`, Meetta) → To do · student (`current`, `changes_requested`) → Long-term (task key `topik` / `bank-balance`, or a `goal_check_in` / `external_milestone` step; a long-term row shows its step bar) → Later (`locked`) → Done (`completed`). Rule in `lib/stage-tasks.ts`. Stepper pill is fully rounded with a date line (consultation day; other stages "by" the latest task due). Tabs and stepper are sticky; the page header scrolls away on this page. No review, remind, People or History pieces until their areas.
- **Banner:** one line for the current state and at most one button (table below).
- **Overview left:** **Consultation** card with 4 steps from real rows — Book the first consultation (booked day, time, mode), Consultation call (done: completed at · by), Write the plan (sent: version), Student confirms (confirmed: date, in app / in person) — and **Contact and intake** (contact channel, phone, goal, timing, education; the pencil edit stays as today for unclaimed students).
- **Overview right:** **Next action** (action, due, owner; existing data), **Plan** summary once a plan was sent (school, program, start, TOPIK, status vN, link to the plan page).
- **Phone width:** one column (banner, left cards, right cards); the stepper scrolls sideways.

**UAT changes (user, 2026-12-02):** a click anywhere on a Students list row opens the student (the name link stays the keyboard path); header buttons are Plan, Record consultation (when allowed) and Set next action last, the Checklist button is gone (the banner's Open checklist and the stage tabs cover it); every detail page shows a small "← Back to <page>" link above the title in place of the breadcrumb and icon button; the Consultation card uses numbered circles (green check done, blue number for the first open step, grey after). A student with a pending change request shows a red dot after the name in the Students list; hover or focus shows "<name> asked to change the plan" and a click opens the plan page. Design buttons each come with their area, hidden until then: Open review, View and file previews with 07 (then 08–11 per document), Ask for a file with 07, Remind with 19, Message with 13; the Record the outcome step with 02.7.

**Banner states** (first match wins, in this order):

| State | Banner text | Button | Badge |
|---|---|---|---|
| No active journey | "No active journey" | — | — |
| Plan confirmed, no pending change request | the current stage name (e.g. "Documents") | **Open checklist** | Plan confirmed |
| Pending change request on the journey (plan sent or confirmed; same rule as the Change requests tile) | "<name> asked to change the plan" | **Open plan** | Change requested |
| Plan sent, not confirmed (also a replacement sent over a confirmed plan: the stepper and checklist stay on the old confirmed plan) | "Waiting for <name> to confirm plan vN" | **Open plan** | Plan sent |
| Consultation done (a completed booking, including one saved with Record consultation), no plan sent (a draft counts as not sent) | "Write the plan for <name>" | **Open plan** | Plan to write |
| Open booking (scheduled or delayed) | "Consultation · <day> · <time> · <mode>" | **Mark as completed** only once the start time has passed; before that, no button | Consultation booked |
| No booking and no completed consultation | "Waiting for the student to book a consultation"; after a no-show or cancellation also "Last booking: no-show / cancelled on <day>" | — | Not booked |

**Data:** the detail read (`/api/students/[id]`) adds the open booking (id, starts at, mode, status), the last completed booking (completed at, by name), the last closed booking (no-show or cancelled, with its day), the plan summary (version, status, school, program, start, TOPIK, sent at, confirmed at + method) and `changePending` (any pending change request on the journey); staff-only route, no new SQL tables.

**Files.** `src/lib/server/student-detail.ts` (+ test), `src/features/students/types/detail.ts`, `StudentDetailView.tsx`, `StudentDetailHeader.tsx`, `StudentDetailPanels.tsx`, new presentational pieces under `src/features/students/components/detail/`, dictionaries.

**Acceptance.**
- [ ] Each banner state shows its text, button and badge (unit-tested state function, including a completed booking plus an open one, and a change request on a confirmed plan; live on the states the dev data has).
- [ ] The detail query key sits under `studentKeys.all`, so a booking action anywhere refreshes the page; a booking changed elsewhere returns its error and the page refetches.
- [ ] Mark as completed completes the booking and the banner moves to "Write the plan"; a booking cancelled or no-show elsewhere shows the error and refreshes; one already completed elsewhere returns success and refreshes (existing `completeBooking`).
- [ ] Profile tab shows onboarding answers and saved universities; Back and reload keep the tab.
- [ ] en/my, dark mode, phone width.

### 02.6 Add student intake and contact history

Grilled 2026-12-02 (user, during the 02–06 UAT) from the design `meetta/student-adding.png`. Built after 02.5 is committed; it extends 02.5's detail page. Supersedes decision 3 (what Add student saves).

**Add student dialog** (the design is the reference):
- Fields: **name**, **phone**, **Gmail** typed twice (as today; the Gmail is how the Google sign-in claims the row), **contact channel** (Viber, Phone, Facebook), **contact person** (Student, Guardian), **came in by** (Phone, Office visit, Viber, Facebook, TikTok, Referral, Other), **heard about Meetta from** (TikTok, Facebook, Friend or family, Event, Other; optional), **assigned to** (owner picker as today).
- Required: name, Gmail, contact channel, contact person, came in by. Optional: phone (any format, trimmed), heard from, assigned to.
- Next action and due date leave the dialog; staff use Set next action on the detail page (the No next action tile catches students without one).

**Duplicate check** (server, when staff press Add student, before anything is saved):
- **Name match:** same name ignoring case and repeated spaces, against every student (staff-added and self-signed-up). Shows the **Possible existing record** dialog: the match (name, first contact, channel · phone), **Open record**, and **Different student?** with a required reason that unlocks **Save as new student**. The reason becomes the note of the new student's first contact-history entry ("Not <name>: <reason>").
- **Gmail match:** the same dialog with **Open record** only and the line "This Gmail already belongs to <name>" (a Gmail can't be shared). A staff Gmail stays the generic "email in use", with no id.
- **Open record** goes to that student's page with **Record this contact** open: channel prefilled from the dialog's "came in by", empty note, required "I confirmed this is <name>" checkbox. Save adds one history entry and toasts "Contact added to <name> · no new record". Nothing else typed in the dialog changes the existing record.

**Contact history** (staff only; never in a student response or the mobile app):
- New table, one row per contact: student, channel (the 7 "came in by" values), note, recorded by, recorded at. Append-only: no edit or delete; a mistake is fixed by adding an entry.
- Add student writes the first entry (came in by + the reason note, if any).
- **Record contact** button on every student's page (staff-added and self-signed-up) opens the same card.
- Detail page: a **Contact history** card (newest first: date, channel · note, recorded by) and intake rows in 02.5's **Contact and intake** card (contact: phone · channel · person; first channel; heard from). A self-signed-up student starts with an empty history and first channel "App sign-up". The `M-…` student id stays hidden.

**Editing:** the Contact and intake pencil edits phone, contact channel, contact person, came in by and heard from for any student; name and Gmail stay editable only while unclaimed (02.2).

**SQL (additive, `meetta-v3/prisma`, reviewed by security; applied by hand in one transaction with `lock_timeout = '5s'` after a rolled-back dry run that exercises every CHECK and the trigger).** Live data (2026-12-02): 4 journeys, all `contact_channel` NULL, no intake columns, no contact table. Intake lives on the active journey (it already holds `contact_channel`); history is keyed by the student (`users.id`) so it outlives a journey.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE student_journeys
  ADD COLUMN phone          text CHECK (phone IS NULL OR char_length(btrim(phone)) BETWEEN 1 AND 40),
  ADD COLUMN contact_person text CHECK (contact_person IN ('student', 'guardian')),
  ADD COLUMN came_in_by     text CHECK (came_in_by IN ('phone', 'office', 'viber', 'facebook', 'tiktok', 'referral', 'other')),
  ADD COLUMN heard_from     text CHECK (heard_from IN ('tiktok', 'facebook', 'friend_family', 'event', 'other'));
ALTER TABLE student_journeys
  ADD CONSTRAINT student_journeys_contact_channel_check
  CHECK (contact_channel IN ('phone', 'viber', 'facebook', 'other'));

CREATE TABLE student_contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  integer NOT NULL REFERENCES users(id),
  channel     text NOT NULL CHECK (channel IN ('phone', 'office', 'viber', 'facebook', 'tiktok', 'referral', 'other')),
  note        text CHECK (note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 1000),
  recorded_by integer NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_id  uuid NOT NULL,
  UNIQUE (student_id, request_id)
);
CREATE INDEX student_contacts_student ON student_contacts (student_id, recorded_at DESC);

CREATE FUNCTION student_contacts_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'student_contacts rows are append-only';
END $$;
CREATE TRIGGER student_contacts_append_only BEFORE UPDATE OR DELETE ON student_contacts
  FOR EACH ROW EXECUTE FUNCTION student_contacts_append_only();
CREATE TRIGGER student_contacts_no_truncate BEFORE TRUNCATE ON student_contacts
  FOR EACH STATEMENT EXECUTE FUNCTION student_contacts_append_only();

COMMIT;
```

Notes: CHECKs with `IN` pass NULL, so every intake column stays optional in SQL; required fields (contact channel, contact person, came in by on Add student) live in one zod schema, `src/features/students/types/create.ts`, shared by the dialog and the Server Action. The contact channel set drops `other` from the dialog (design: Viber, Phone, Facebook) but keeps it valid for rows written earlier by code. A self-signed-up student has no rows and shows "App sign-up" as first channel (derived, not stored). The duplicate check needs no index at this size (one `lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))` scan over `role = 'student'` users). Prisma: four optional fields on `StudentJourney` and model `StudentContact` (`student_contacts`) in `prisma/catalog.prisma`.

**Server rules (security review, 2026-12-02):**
- **Record contact** (`recordContact`): staff session required; `recorded_by` from the session, never input. `INSERT … SELECT … WHERE EXISTS (SELECT 1 FROM users WHERE id = $student AND role = 'student')`, so a staff id gets `NOT_FOUND`. zod checks `channel` against the 7 values and trims the note (blank → NULL, ≤ 1000). The client makes a `request_id` (uuid) when the card opens and keeps it across retries; the insert uses `ON CONFLICT (student_id, request_id) DO NOTHING` and succeeds either way; Save is disabled while pending. The "I confirmed this is <name>" checkbox is UI only. The toast name comes from the server row. Log `student.contact_recorded student=<id> by=<id>` (no note, no phone).
- **Add student:** the first contact row is a third CTE in today's single `create` statement (`student-intake-actions.ts`), with a server-made `request_id`, so user, journey and first entry commit together; the button is disabled while pending (a second submit hits the Gmail check or unique email index, no second row).
- **Save as new student** sends `{ ...form, overrideReason }`; the server re-runs the full check. The reason (trimmed, 1–500) skips only a name match; a Gmail match and the unique email index still refuse. The note `Not <name>: <reason>` is built from the server's own lookup of the matched name, never a client-sent name.
- **Duplicate-check response:** id, name, first contact, channel and phone of the match only (no email, no note). The name match covers `role = 'student'` only. A Gmail match reuses 02.2's `STUDENT_EXISTS` (id for `role = 'student'` only); a staff Gmail stays `EMAIL_IN_USE` with no id or name.
- **Phone:** trimmed; blank stored as NULL (never `''`), ≤ 40.
- **Known gap:** two staff adding the same name at the same moment can both pass the name check; accepted at this size (the fix would be an advisory lock on the normalized name).
- **No journey:** a self-signed-up student without onboarding has no journey row, so the intake pencil is hidden until one exists (lead call); Record contact works (keyed by student).
- **History order:** `recorded_at DESC, id DESC`.
- **Guard test:** a meetta-v3 test (style of `server/catalog/program-reads.test.ts`) fails if `server/` or `src/app/api/` references `student_contacts`, `came_in_by`, `heard_from`, `contact_person` or `j.phone`.

**Acceptance.**
- [ ] Adding a student with only the required fields works; the first history entry shows on their page.
- [ ] A same-name add shows the dialog; Save as new student needs a reason and stores it in the new student's first entry.
- [ ] A same-Gmail add shows the dialog without Save as new student.
- [ ] Open record → Record this contact needs the checkbox; saving adds one entry and the toast; the existing record is otherwise unchanged.
- [ ] Record contact works for a self-signed-up student; no student response contains contact history.
- [ ] en/my, dark mode, phone width.

### 02.7 Consultation outcome, reschedule and activity

Grilled 2026-12-02 (user) from the designs `meetta/consultation-steps.png`, `consultation-banner.png`, `record-outcome.png` and `outcome-saved.png` (the designs are the reference). Builds after 02.6. Platform: admin screens in `telent-os`; SQL in `meetta-v3/prisma`; the mobile app only shows a moved booking's new time (it already reads `booking.starts_at`, no mobile code change).

**Consultation card** (replaces 02.5's four steps):

| # | Step | Done when | Detail line | Button |
|---|---|---|---|---|
| 1 | Book the first consultation | an open or completed booking exists | day · time · mode | — |
| 2 | Consultation call | the booking is `completed` | open: blue "day · time · with <owner>"; done: "Completed <date> · <staff>" | **Reschedule** while the booking is open (scheduled or delayed). **Mark as completed** (also before the start time) asks to confirm, then completes the booking (`completeBooking`); step 2 is done and step 3 Record the outcome becomes current with its **Record** button (user, 2026-12-09). |
| 3 | Record the outcome | a `completed` outcome row exists for the completed booking, or a plan was sent | "<outcome> · <route label>"; "Not recorded" when a plan was sent without one | **View notes** when an outcome row exists |
| 4 | Write your plan | a plan was sent | open: blue "Due <next check>" when the latest completed outcome is Ready for a plan; done: "Sent vN" | — |

"Student confirms" leaves the card; the banner and Plan card already show confirmation (lead call). Circles as in 02.5 (green check, blue number for the first open step, grey after).

**Banner** (replaces these 02.5 rows; order, first match wins): … Plan sent → **Completed booking, no `completed` outcome row, no plan sent**: "Record the outcome for <name>", **Record outcome**, badge Plan to write (a call completed on the Consultations page lands here) → **Consultation done, latest outcome Ready for a plan, no plan sent**: "Write your plan for <name>", **Open plan editor** (the plan page), badge Plan to write → **Consultation done with any other outcome, no plan sent**: "Consultation done for <name> · <outcome>", no button, badge Consultation done; step 4 Write your plan stays grey (user, 02 UAT 2026-12-03) → **Open booking**: as 02.5, with **Record outcome** in place of Mark as completed, shown once the start time has passed → Not booked. The three existing completed bookings have plans or no outcome; the order keeps "Plan confirmed" for them.

**Header Record outcome:** opens the sheet on the open booking once it has started, or on a completed booking without an outcome; as a walk-in when the journey has only cancelled or no-show bookings (refused with an open or completed one, 04.1); hidden with an open booking that hasn't started, or once an outcome is recorded (View notes covers changes).

**Record outcome sheet** (right-side sheet; full screen at phone width):
- **Did it happen?** Completed · No-show · Moved (segmented).
  - **Completed:** date (the booking's day, read-only for a booked call), **Program interest** (dropdown of active routes by admin label; required for Ready for a plan, optional otherwise), **Outcome** chips (Ready for a plan, Needs help choosing, Not now, Not eligible; one required), **Notes** (optional, ≤ 2000 chars), **Next** preview card. Save → booking `completed` (`completed_at = now()`, `completed_by` = staff) + one outcome row + the next action, in one transaction.
  - **No-show:** notes optional; Save → booking `no_show` + one outcome row (`result = no_show`) + next action "Rebook consultation", due tomorrow.
  - **Moved:** the reschedule picker below; Save → the booking moves + one outcome row (`result = moved`, old and new start).
- **Walk-in** (no open booking and no completed one): the sheet opens from the header's **Record outcome** button (replaces **Record consultation** and its dialog) with Completed only, plus date and hour (Yangon, not in the future) and mode (office or online); Save creates the completed booking (04.1 rules) and the outcome row together.
- Input: `{ bookingId, expectedStartsAt, result, outcome?, routeId?, notes? }` (walk-in: `{ studentId, date, hour, mode, outcome, routeId?, notes? }`).
- Server guards: Completed and No-show on an open booking before `starts_at` → `NOT_STARTED` (as `completeBooking`); a changed `starts_at` → `BOOKING_CHANGED`. Only result Completed is added to an already completed booking (Change outcome). No-show or Moved on a booking that is no longer open → `BOOKING_CHANGED`, except No-show on a booking already `no_show` with no outcome row (marked on the Consultations page): that adds the `no_show` row and the next action and succeeds. The banner rule is display only.
- Retries: each write locks first (the booking row `FOR UPDATE` for record, change and reschedule; the journey row for walk-in). A request is a no-op success with no new row when the booking's latest outcome row has the same result, outcome, route, notes and staff and is under 60 s old; for reschedule when the booking already has `starts_at = newStartsAt`; for walk-in when 04.1's "recorded" case applies (no second outcome row). Save is disabled while pending.
- Toast: "Outcome saved · plan due <date>" (or the matching next action).

**Next action per outcome** (written to `student_journeys.custom_action` / `next_check`; English text like Set next action; `owner_id` kept when set, otherwise the saving staff becomes owner — lead call; staff change it later with Set next action):

| Result / outcome | Next action | Due |
|---|---|---|
| Completed · Ready for a plan | Write your plan | +2 days |
| Completed · Needs help choosing | Follow-up call | +3 days |
| Completed · Not now | Check back | +30 days |
| Completed · Not eligible | cleared (no next action; journey stays active) | — |
| No-show | Rebook consultation | +1 day |
| Moved | unchanged | — |

Days count from the save date in Yangon. A next action stays until staff change it (a student rebooking after a no-show doesn't clear "Rebook consultation"). The same transaction updates the active journey: `custom_action`, `next_check`, `next_actor`, `owner_id = COALESCE(owner_id, <session staff id>)` and `revision = revision + 1`, `WHERE id = <booking's journey_id> AND status = 'active'`, so a Set next action dialog left open gets the 02.3 stale error instead of overwriting it. Staff ids come only from the session, never from input.

**Reschedule** (step 2 button, and Moved in the sheet): date + hour picker for an open booking. Allowed: any future whole Yangon hour from 09:00 to 20:00 (staff skip the student's 2-hour lead and today + 4 days window; a move to under 2 hours ahead means the student can no longer cancel in the app), not the same time (`INVALID`), not blocked (`consultation_blocks`) and not taken by another open booking (the existing partial unique index refuses a clash → "That time was just taken"; the clash is classified by re-reading, since the Neon adapter drops the constraint name, 03 build note 14). Moving back uses the same guards; a booking that was delayed before the first move stays scheduled. Same booking row: `starts_at` updated, a delayed booking returns to `scheduled`; one outcome row `result = moved` keeps the old and new times. The meeting link stays. Server: `UPDATE booking … WHERE id = $1 AND status IN ('scheduled','delayed') AND starts_at = expectedStartsAt`; the new time is checked on the server (future, whole Yangon hour, inside consultation hours, not in an active `consultation_blocks` range), and the outcome row's `new_starts_at` equals the updated `starts_at`. The student's app shows the new time on its next load (no push until 19).

**View notes:** read-only side sheet with the latest outcome (result, outcome, route, notes, staff, time), earlier outcome rows below (newest first), and **Change outcome**, which opens the sheet on Completed prefilled; saving adds a new row (latest = max `recorded_at`, then id) and resets the next action per the table, except after a plan was sent (sent or confirmed): then the row is added, the next action stays, and the toast says "Outcome updated". The same holds for any Completed or No-show save once a plan was sent (lead, 02.7 build). A completed booking can't be un-completed.

**Program interest → plan:** the plan form (04.2) starts with the latest `result = completed` row's route, when that route is still active, when the plan has no route yet; staff can change it.

**Activity card** (Overview right, under Next action; read-only, newest first, at most 20 rows with "Show all"): built from existing rows — student added (`users."createdAt"` + `createdById` name) or signed up; bookings booked (`booking.created_at`, new column; old rows and walk-ins show no "booked" line), completed, no-show, cancelled (cancelled and no-show bookings without an outcome row show as "<status> · booking for <day of starts_at>" ordered by `starts_at`, since `booking` stores no status time); outcome rows (completed · outcome · route; moved old → new; no-show); plan sent (vN) and confirmed. No new activity table. Later areas add their events.

**Who:** all staff (`admin`, `super_admin`) see and use everything here; outcome rows, notes and the Activity card are staff-only and never in any Expo response.

**Status table (consultation, per booking):**

| Booking | Outcome rows | Staff sees and can do | Student app |
|---|---|---|---|
| none | — | Step 1 open; header Record outcome (walk-in) | Book a consultation |
| scheduled / delayed, before start | — | Step 2 blue + Reschedule | Booked time |
| scheduled / delayed, after start | — | Banner Record outcome; Reschedule | Booked time |
| scheduled after a move | `moved` | As above with the new time; Activity "moved" | New time |
| no_show | `no_show` | Step 1 open again ("Last booking: no-show"); next action Rebook | Book again |
| no_show (marked on the Consultations page) | none | Step 1 open; no next action written; Record outcome as a walk-in | Book again |
| cancelled (nothing open or completed after it) | — | Step 1 open, "Last booking: cancelled on <day>"; header Record outcome as a walk-in | Book a consultation |
| completed (Consultations page, or an old row) | none | Step 3 blue (done "Not recorded" once a plan was sent); banner Record outcome when no plan sent | Consultation done |
| completed | `completed` (latest) | Step 3 green + View notes / Change outcome; step 4 per plan | Consultation done (outcome never shown) |

Worked examples: Hnin Ei Phyu's Oct 5 call is moved by Hsu Wai to Oct 6 14:00 (one `moved` row, app shows Oct 6); after the call Hsu Wai records Completed · D2 Caregiver · Ready for a plan → next action Write your plan due Oct 8, badge Plan to write, step 3 green; Ko Aung walks in → Record outcome from the header creates his completed booking and a Not now outcome → Check back in 30 days; Ma Su doesn't come → No-show → Rebook consultation due tomorrow, her app lets her book again.

**Stale and simultaneous actions:**

| Action | Case | Result |
|---|---|---|
| Record outcome (Completed/No-show) | booking cancelled, no-show or moved elsewhere since the sheet opened | refused (`BOOKING_CHANGED`), error toast, page refetches |
| Record outcome (Completed) | booking already completed elsewhere | the outcome row is still added to that booking (latest wins); success |
| Record outcome (No-show / Moved) | booking completed or cancelled elsewhere | refused (`BOOKING_CHANGED`), refetch |
| Any save | double tap or retry | no-op success, no second row (retry rule above) |
| Record outcome | two staff save at once | both rows stored; the later one wins; Activity shows both |
| Reschedule | slot taken or blocked meanwhile | refused ("That time was just taken" / "blocked"), picker stays open |
| Reschedule | student cancelled (and maybe rebooked) while the picker was open | refused (`BOOKING_CHANGED`), refetch; the new booking is never touched |
| Reschedule | booking completed, cancelled or moved elsewhere | refused (`BOOKING_CHANGED`) via `expectedStartsAt` guard; page refetches |
| Walk-in record | a booking appeared meanwhile | refused as in 04.1; page refetches |
| Set next action | an outcome reset the next action meanwhile | the existing stale check of 02.3 applies |

**Undo:** outcome rows are append-only (a mistake is fixed with Change outcome); a move is undone by moving back; completed and no-show bookings stay as in 03. Test rows can't be deleted, so agents test on the UAT test student only and name the rows in `docs/history.md`.

**One rule source:** `src/features/students/lib/consultation-outcome.ts` (outcome keys, the next-action table, required fields, zod schema) shared by the sheet and the Server Actions; reschedule slot rules reuse the 03 booking rules (`src/lib/server/consultation-*`). Dates in the existing Yangon day/time formats. Record, change and reschedule lock the booking with `SELECT … FOR UPDATE` joined to `student_journeys` and `users` (`role = 'student'`, `j.student_id = studentId`); the outcome row's and journey update's `journey_id` come from that row, `recorded_by` / `completed_by` from `requireStaff()`, and `route_id` must be an active route (the FK only proves it exists). The zod schema trims notes and maps empty to `null`; the 2000 limit applies after trimming. Each action logs one line with ids only (no notes), e.g. `consultation.outcome_recorded student=… booking=… result=… by=…` and `consultation.rescheduled …`.

**SQL (additive, `meetta-v3/prisma`, reviewed by security; applied by hand in one transaction with `lock_timeout = '5s'` after a rolled-back dry run that exercises every CHECK and the trigger):**

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE consultation_result AS ENUM ('completed', 'no_show', 'moved');
CREATE TYPE consultation_outcome AS ENUM ('ready_for_plan', 'needs_help_choosing', 'not_now', 'not_eligible');

ALTER TABLE booking ADD COLUMN created_at timestamptz;
ALTER TABLE booking ALTER COLUMN created_at SET DEFAULT now();

CREATE TABLE consultation_outcomes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id         uuid NOT NULL,
  journey_id         text NOT NULL,
  result             consultation_result NOT NULL,
  outcome            consultation_outcome,
  route_id           text REFERENCES routes(id),
  notes              text CHECK (notes IS NULL OR char_length(btrim(notes)) BETWEEN 1 AND 2000),
  previous_starts_at timestamptz,
  new_starts_at      timestamptz,
  recorded_by        integer NOT NULL REFERENCES users(id),
  recorded_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (booking_id, journey_id) REFERENCES booking(id, journey_id),
  CHECK ((result = 'completed') = (outcome IS NOT NULL)),
  CHECK (outcome IS DISTINCT FROM 'ready_for_plan' OR route_id IS NOT NULL),
  CHECK (result = 'completed' OR route_id IS NULL),
  CHECK ((result = 'moved') = (previous_starts_at IS NOT NULL AND new_starts_at IS NOT NULL)),
  CHECK (result = 'moved' OR (previous_starts_at IS NULL AND new_starts_at IS NULL)),
  CHECK (previous_starts_at IS DISTINCT FROM new_starts_at OR result <> 'moved')
);
CREATE INDEX consultation_outcomes_booking ON consultation_outcomes (booking_id, recorded_at DESC);
CREATE INDEX consultation_outcomes_journey ON consultation_outcomes (journey_id, recorded_at DESC);

CREATE FUNCTION consultation_outcomes_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'consultation_outcomes rows are append-only';
END $$;
CREATE TRIGGER consultation_outcomes_append_only BEFORE UPDATE OR DELETE ON consultation_outcomes
  FOR EACH ROW EXECUTE FUNCTION consultation_outcomes_append_only();
CREATE TRIGGER consultation_outcomes_no_truncate BEFORE TRUNCATE ON consultation_outcomes
  FOR EACH STATEMENT EXECUTE FUNCTION consultation_outcomes_append_only();

COMMIT;
```

Notes: `recorded_at` uses `clock_timestamp()` so a save serialized behind another's lock still sorts after it. The composite FK ties each row to its booking's journey (needs the existing `booking (id, journey_id)` unique). `booking.created_at` stays NULL for the 25 existing rows (no backfill: their real booking time is unknown); the mobile booking insert gets it from the default. Prisma models in `meetta-v3/prisma/consultation/booking.prisma` (`Booking.createdAt DateTime? @default(now()) @map("created_at") @db.Timestamptz(6)`; model `ConsultationOutcome`, enums `ConsultationResult` and `ConsultationOutcomeKind` with `@@map("consultation_outcome")` to avoid a name clash); `telent-os` runs `prisma db pull`.

**Files.**
- `meetta-v3` (backend): SQL above, `booking.prisma`, `docs/database.md`.
- `telent-os` (backend): `src/lib/server/consultation-outcome.ts` (+ test) for record, change and reschedule (one transaction each, booking row locked), `consultation-record.ts` folded into it, `student-detail.ts` (latest outcome, outcome history, activity rows), `students/actions.ts`, plan form prefill in the 04.2 read.
- `telent-os` (ui/ux): `ConsultationSteps.tsx`, `DetailBanner.tsx` / `lib/detail-banner.ts`, `StudentDetailHeader.tsx`, new `RecordOutcomeSheet.tsx`, `OutcomeNotesSheet.tsx`, `RescheduleDialog.tsx`, `ActivityCard.tsx` under `components/detail/`, `lib/consultation-outcome.ts`, dictionaries (en/my); `RecordConsultationDialog.tsx` deleted.

**Acceptance.**
- [ ] SQL applied after a rolled-back dry run (each CHECK refused and accepted, trigger blocks update/delete/truncate); Prisma models; `db:generate` and `db pull` pass.
- [ ] Record outcome on a booked call: booking completed, outcome row, next action per the table, toast; step 3 green with View notes; banner and badge "Plan to write".
- [ ] Each outcome and No-show sets the next action in the table; Not eligible clears it; Ready for a plan needs a route.
- [ ] Walk-in: header Record outcome creates booking + outcome; Record consultation dialog gone.
- [ ] Reschedule: moves the same booking, refuses taken/blocked/past times, records `moved`; the student app shows the new time.
- [ ] Change outcome adds a row; View notes lists history; nothing is overwritten.
- [ ] Plan form starts with the outcome's route.
- [ ] Activity card shows added, booked (new rows only), moved, completed, no-show, outcome, plan sent and confirmed.
- [ ] Stale cases in the table return their errors and refetch (`node --test` on the server functions).
- [ ] No outcome, note or activity field in any Expo response; staff-only routes; a mobile test asserts the consultation and booking reads never reference `consultation_outcomes`.
- [ ] An outcome save while a Set next action dialog is open makes that dialog's save stale.
- [ ] en/my, dark mode, phone width.

### 02.4 Real dashboard shell

**Scope.** My Work (`/today`) keeps its layout; the mock summary tiles, action queue and panels go. Real content: the consultations tile (03.5) and a **No next action** tile (active journeys with no next action — blank counts as none — or a past next check), linking to `/students?turn=…` as fits. The action queue and waiting/app-activity panels show an honest empty state until later areas add items.

**Files.** `src/features/dashboard/**`, `src/app/api/students/summary/route.ts` (+ `attention` on the list route), dictionaries; dashboard mocks and their tests removed.

**Acceptance.**
- [ ] No mock numbers or rows remain on My Work.
- [ ] Both tiles match the database and link to the filtered lists.

## User flow
1. Staff open **Students**: every student, with sign-up status, stage, next action, owner and whose turn; search and filter.
2. **Add student** for someone who hasn't signed up: name, Gmail (twice), owner, contact channel, next action, due date. They appear as **Not signed up yet**.
3. The student signs in to the app with Google using that Gmail → their sign-up attaches to that record; onboarding continues there.
4. Staff open a student: profile, onboarding answers, saved universities, journey; set the next action.
5. My Work shows today's consultations and students with no next action.

## Data
| Shown | Source |
| --- | --- |
| id | `users.id` (Int), `role = 'student'` |
| name, image | `users.name`, `users.image` |
| email, sign-up status | `users.email`; `createdById` + `claimedAt` (staff-created: unclaimed until `claimedAt`); app sign-ups: `users.createdAt` |
| phone and onboarding answers | latest `onboarding_submissions` (+ `field_submissions`) |
| saved universities | that submission's `university_submissions` → `universities`, `routes` |
| stage, now, turn, next check, owner, contact channel | active `student_journeys`: `current_stage`, `custom_action`, `next_actor`, `next_check`, `owner_id` → staff `users`, `contact_channel` |

## API contract
Staff-only (`requireStaff()`-equivalent first; reads are guarded route handlers with `no-store`, writes are Server Actions; errors are codes):

| Function | Kind | Input | Output |
| --- | --- | --- | --- |
| `GET /api/students` | Read | `page`, `pageSize`, `q?`, `turn?`, `attention?` (`1` = needs a next action) | `{ rows, total, page, pageSize }` |
| `GET /api/students/summary` | Read | — | `{ noNextAction }` (the `attention=1` total) |
| `GET /api/staff-options` | Read | `q?` | `[{ id, name }]` (owner picker) |
| `GET /api/students/[id]` | Read | `id` (int) | profile, sign-up status, latest onboarding, saved universities, active journey, owner |
| `createStudent` | Action | `name`, `email`, `emailConfirm`, `ownerId?`, `contactChannel?`, `customAction?`, `nextCheck?` | `{ ok, studentId }` or `{ code: INVALID | EMAIL_IN_USE | STUDENT_EXISTS }` |
| `updateUnclaimedStudent` | Action | `studentId`, `name`, `email`, `emailConfirm` | `{ ok }` or `{ code: CLAIMED | EMAIL_IN_USE | NOT_FOUND | INVALID }` |
| `setNextAction` | Action | `studentId`, `journeyId`, `customAction`, `nextCheck`, `turn`, `ownerId?`, `expectedRevision` | `{ ok: true }` or `{ code: STALE | INVALID | NOT_FOUND | FORBIDDEN }` |

## Rules and edge cases
- Only `role = 'student'` users are listed; staff never appear. All staff see and edit every student (01); assignment and "Mine" come in 15.
- `createdById` and the acting staff always come from the session; the email is lowercased and compared on the server; edits re-check `"claimedAt" IS NULL` in the same statement.
- Claim rules as in 02.2; the journey created by Add student is the one onboarding continues (03.1 never creates a second).
- Staff free text is stored as typed. English required, Myanmar optional with English fallback.
- Staff-only data (owner notes, who created the row) stays out of every mobile student response.

## Mocks to delete
- `students` fixtures and seeding in `src/features/students/mocks/students-data.ts`; the `students`, `addStudent`, `createIntakeStudent`, `setNextAction` slices of `students-store.ts` and their tests (keep only what later areas still read, then delete there).
- `generateStaticParams` in `students/[studentId]/page.tsx`; `intakeOwners` and the dropped intake fields in `lib/student-intake.ts`; store-driven sidebar counts; dashboard mocks (02.4).

## Acceptance checks
- [ ] Server reads and actions tested first with `node --test` (permission denial, bad id, stale revision, claim conditions).
- [ ] Every step's checks above; en and my; light and dark; phone width; lint, typecheck, test, build in telent-os and typecheck, lint, test in meetta-v3.

## Decisions from grilling
Area grill 2026-12-01 (user's answers Q1–Q3; the rest decided by the lead and listed so the user can veto).

1. **Journey creator (was Open).** The mobile onboarding save creates it (03.1); a staff-added student gets theirs at Add student, and onboarding continues on it.
2. **Q1 Staff-created students.** Staff create a `users` row with the student's Gmail; a later Google sign-in with that Gmail attaches to it instead of creating a new account, only while the row is unclaimed. Worked example: staff add Aye Aye (`aye.aye@gmail.com`) → "Not signed up yet"; a week later she signs in with Google as that Gmail → same record, onboarding and bookings attach there; with another Gmail she becomes a separate student; adding an email that already uses the app shows "already uses the app". Security reviewed it (guards in 02.2) and found the existing implicit email-linking gap, closed in 02.2. Apple's hidden email won't match; staff tell these students to use Google.
3. **Q2 What Add student saves.** Only what fits existing tables: name, Gmail (twice), owner, contact channel, next action, due date (as the student's journey). Channel, referral, contact person, consultation status, goal, note and phone are dropped from the dialog.
4. **Q3 Design.** The existing list, detail and Add student dialog are the design, with the slimmer dialog, a sign-up status badge, and hidden not-yet-real panels.
5. **Lead decisions.** Four steps as above; all staff can add, edit (unclaimed only) and set next actions; no delete in 02; owner picker from real staff with suggestions; staff name kept at claim, Google fills the image; not-yet-real detail panels hidden; empty fields "—"; My Work keeps only real tiles.

6. **02.6 grill (2026-12-02, user).** Gmail stays required (typed twice); phone optional, any format; dialog fields follow `student-adding.png`, next action and due date leave it; duplicate check on name (exact, case/space-insensitive, all students) and Gmail (no save-as-new); override reason stored as the first history note; contact history staff-only and append-only, Record contact for every student; intake editable for any student; built after 02.5.
7. **02.7 grill (2026-12-02, user).** Staff reschedule an open booking themselves (Moved = the same picker); every outcome sets a next action (Not eligible clears it, journey stays open); one Record outcome sheet replaces Record consultation for walk-ins and plan send still needs only a completed consultation; outcomes are re-recorded with history (latest wins), notes staff-only; Program interest is a route picker, required for Ready for a plan, and prefills the plan form; Activity card built from existing rows (no activity table). Lead calls: card drops Student confirms, owner kept or set to the saving staff, sheet full screen on phones, `booking.created_at` not backfilled.

## Links
- UAT checklist: [docs/uat/02-students.md](../uat/02-students.md)
- [01 Admin foundation](01-admin-foundation.md)
- [Mobile onboarding (source of onboarding rows)](../../../meetta-v3/docs/features/00-onboarding.md) · [Mobile 14 Recommendations (saved universities)](../../../meetta-v3/docs/features/14-recommendations.md)
- [Mobile profile](../../../meetta-v3/docs/features/00-profile.md)
- Code: [students-store.ts](../../src/features/students/stores/students-store.ts) · [students-data.ts](../../src/features/students/mocks/students-data.ts) · [student.ts](../../src/features/students/types/student.ts)
