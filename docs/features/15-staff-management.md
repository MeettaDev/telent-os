# 15 — Staff management + admin Settings

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: none

## Goal

Super admins change staff roles, deactivate staff, and assign students to staff. Staff work from a "Mine" view of their assigned students. Builds on the Staff page and My account screen from feature 01.

## Current state (after feature 01)

- Roles: `super_admin | admin | student` in `account_role`. There is no counselor role; "counselor" is a label in copy (feature 01 decision).
- `/staffs` lists staff for every staff member; super admins also add admins and super admins and reset admins' passwords (super admin passwords can't be reset from the app). `/settings` is My account with a Change password dialog. A `staff:create` CLI script exists for the first super admin and recovery.
- All staff see all students.
- Intake assigns an owner from a fixed list (`intakeOwners` in `AddStudentDialog.tsx`); `StudentDetailSidebar.tsx` shows an `OwnerAvatar`. Both read the zustand mock store (until feature 02).
- Database: `student_journeys.owner_id` (nullable `users.id`) exists but nothing writes it. No staff "deactivated" marker exists on `users`.

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 15.1 | Admin | Change a staff member's role |
| 15.2 | Admin | Deactivate staff |
| 15.3 | Admin | Assign students and the "Mine" filter |

### 15.1 Change a staff member's role

Grilled 2026-12-02. A super admin changes another staff member's role (Admin ↔ Super admin) on `/staffs`. Every staff account write from now on leaves a row in a new append-only `staff_audit_events` table (no screen yet).

**Screen (`/staffs`, lead's design, user's call)**
- Super admins see a **Change role** outline button on every row except their own, left of Reset password (which stays on admin rows only). Admins see no new button. The own row keeps Change password.
- **Change role** opens a small dialog like Reset password: the person's name, a role select (Admin / Super admin) with one line under it on what a super admin can do, Cancel / Save role. Save is disabled until the role differs from the current one and while saving (pending guard like `ResetPasswordDialog`).
- Success: toast "Role changed for {name}", dialog closes, the list refetches. A promoted person moves to page 1 (super admins first); the toast names them so a row leaving the page is expected.
- Errors show in the dialog: `self`, `notFound` ("This person is no longer staff."), `forbidden` ("You can no longer change roles."), `lastSuperAdmin` ("There must be at least one super admin."). Every result, including errors, refetches every cached staff page (`invalidateQueries({ queryKey: staffKeys.all, refetchType: "all" })`; create and reset switch to this too).
- Phone width: the table scrolls sideways as today; the dialog follows the sibling dialogs. Checked in both languages and dark mode. No button on this screen waits for a later area.

**Server**
- Server Action `changeStaffRole({ userId, role })` in `src/features/staff/actions.ts`, logic in `change-staff-role.ts` (deps pattern like `reset-staff-password.ts`). Zod: `userId` int 1…2147483647, `role` from `staffRoleSchema` (a student role is `invalid`). `requireSuperAdmin()` first; `userId` = caller → `self`.
- One `dbTransact` (`src/lib/server/sql.ts`): `set_config('lock_timeout','5s',true)`; lock `SELECT id, role FROM users WHERE role = 'super_admin' OR id = $target ORDER BY id FOR UPDATE`; caller not among the locked super admins → `forbidden` (returned, not a redirect); target missing or not staff → `notFound`; target already has `role` → `{ ok: true }` with no write and no audit row (double submit, or two super admins making the same change); demoting would leave no super admin → `lastSuperAdmin`; then `UPDATE users SET role, "updatedAt" = now() WHERE id = $target AND role IN ('admin','super_admin')` (row count must be 1) and insert the `role_change` audit row `{from, to}` in the same transaction. `revalidatePath("/staffs")`; logs `staff.role_change actor= target= from= to=` (IDs and roles only).
- Sessions are not revoked: Better Auth has no cookie cache here, so the role is re-read on every request. Keep the cookie cache off.
- Audit for the other writes (user's call: the table records all staff account writes from 15.1 on):
  - `createStaffAccount` and `resetStaffPassword` (`staff-accounts.ts`) move off the Better Auth adapter transaction onto `dbTransact` with raw SQL: hash with Better Auth's hasher first, then the users/accounts write (reset: update the hash and delete the sessions), then the audit row, all in one transaction; a failed audit insert rolls the write back (tested). `source` is `admin` (Server Action, actor = caller) or `cli` (`npm run staff:create`, actor NULL); the CLI's reset path is audited too.
  - `password_change`: written in the existing `/change-password` after-hook, best effort (Better Auth has already committed): try/catch, never rethrow, log `staff.password_change audit_failed actor= code=` (never the message).
- `details` holds only `from`, `to`, `role`, `source` (enforced in SQL); never emails or passwords.

**What the other person sees** (the workspace layout is not re-rendered on client navigation)
- Promoted: on their next visit to `/staffs` they see Add admin, Reset and Change role (gated on the page's `canManage`, never on the client session role). Their profile menu still says "Admin" until a full reload.
- Demoted with a Staffs dialog open: Save calls `requireSuperAdmin()`, which redirects them to Home with no message; Staffs then shows no manage buttons. Their profile label updates on reload.

**Data (meetta-v3, reviewed by security and dry-run on Neon, 22 cases, rolled back)**: enum `staff_audit_action` (`create, password_reset, password_change, role_change`); table `staff_audit_events` (`id` bigserial, `action`, `actor_id` integer → users (NULL = CLI, create/reset only), `target_id` integer NOT NULL → users, `details` jsonb object ≤ 2000 bytes with keys `from/to/role/source` only, `created_at` default `clock_timestamp()`); CHECKs: a role change has distinct admin/super_admin `from`/`to` and an actor other than the target; a password change has actor = target; index `(target_id, created_at DESC, id DESC)`; append-only and no-truncate triggers. FKs ON DELETE NO ACTION: a staff user with audit rows can't be hard-deleted (deactivation in 15.2 is soft). 15.2 adds its action with `ALTER TYPE … ADD VALUE` run alone. Mobile never reads it (added to `server/staff-only-intake.test.ts`).

**Test data**: one permanent test admin, created with `npm run staff:create` after the SQL lands and saved as `UAT_ADMIN_EMAIL` / `UAT_ADMIN_PASSWORD` in `telent-os/.env.local` (user's call). Agents return it to Admin after every test. Audit rows written while testing stay (append-only by design); agents list their ids in the report.

**Files**
- meetta-v3: `prisma/schema.prisma` (model + enum), `server/staff-only-intake.test.ts`, `docs/database.md`, `docs/history.md`.
- telent-os: `prisma/schema.prisma` (db pull), `src/lib/server/staff-accounts.ts` (+ test), `src/lib/server/staff-audit.ts` (new: one insert helper, + test), `src/lib/server/auth.ts` (after-hook), `scripts/create-staff.ts`, `src/features/staff/actions.ts`, `change-staff-role.ts` (new, + test), `create-staff.ts`, `reset-staff-password.ts` (+ tests), `schemas.ts` (+ test), `src/features/staff/components/ChangeRoleDialog.tsx` (new), `StaffView.tsx`, `AddStaffDialog.tsx`, `ResetPasswordDialog.tsx` (invalidate all pages), `src/common/i18n/dictionaries/en.json`, `my.json` (`staff.role.*` keys), `docs/history.md`, this doc.
- One backend covers both repos: the meetta-v3 part is the schema model, the guard regex and docs (lead's call).

**As built (2026-12-02):** the role SQL lives in `staff-accounts.ts` (`changeStaffAccountRole`) next to create and reset; the parallel race is tested as a lock wait plus a sequential opposite demotion, both rolled back (`staff-accounts.db.test.ts`), since a committed winner would leave permanent rows; `lastSuperAdmin` can't be reached through the action (self and forbidden come first) and is tested on the SQL function; the CLI prints ids, not emails; reset also takes the 5 s lock timeout. UAT audit rows: 38, 63, 64.

**Acceptance checks**
- [x] SQL applied on Neon after approval; Prisma models in both repos match; `meetta-v3` checks pass.
- [x] Tests: `changeStaffRole` refuses a signed-out caller and an admin, `self`, a student target (`notFound`), a `student` role (`invalid`), an out-of-range `userId`; already-that-role is ok with no audit row; demoting the last super admin is refused; a caller demoted inside the race gets `forbidden`; two opposite demotions in parallel leave at least one super admin and exactly one audit row; a failed audit insert leaves the role unchanged.
- [x] Tests: create and reset (admin and CLI) write one audit row in the same transaction; a failed audit insert rolls the account write back; a failed password-change audit doesn't fail the password change.
- [x] The UAT super admin promotes the UAT admin; the admin opens Staffs and sees Change role; the super admin demotes them back; both changes have audit rows with the right actor, target and from/to.
- [x] The UAT admin sees no Change role button, and a crafted `changeStaffRole` call from their session changes nothing.
- [x] Promoting from page 2 names the person in the toast and shows them on page 1; going away and back to page 2 doesn't show them there.
- [x] Copy in en and my; screens checked in dark mode and at phone width; `telent-os` typecheck, lint, test, build pass.

### 15.2 Deactivate staff

Grilled 2026-12-02/03. A super admin deactivates another staff member: their sessions end at once, they can't sign in, and their students become unassigned. Reactivate gives access back with their old password.

**Screen (`/staffs`, lead's design, user's call)**
- Deactivated people stay in the one list, after all active staff, with a grey **Deactivated** badge next to their role. Order: active super admins, active admins, then deactivated, each by name, then id. The total counts everyone.
- Super admins see **Deactivate** on every other active row (after Change role and Reset). It opens a confirm dialog: "Deactivate {name}? They're signed out now and can't sign in until a super admin reactivates them. Their students become unassigned." with Cancel / Deactivate (destructive). A deactivated row's only button is **Reactivate**, with a short confirm: "Reactivate {name}? They can sign in again with their old password. Their students stay unassigned." Admins see the badge but no buttons.
- Both dialogs have a pending guard. Success toasts name the person ("{name} deactivated" / "{name} reactivated"); the row moves to its new place (the last page for a deactivation). Every result invalidates `staffKeys.all` and `studentKeys.all` with `refetchType: "all"` (lists, detail, plan and the owner picker).
- Phone width and dark mode as in 15.1. No button here waits for a later area.

**Server**
- Server Actions `deactivateStaff({ userId })` and `reactivateStaff({ userId })` in `src/features/staff/actions.ts`, logic in `deactivate-staff.ts` (deps pattern), SQL in `staff-accounts.ts`. `requireSuperAdmin()` first, zod `userId` 1…2147483647, self → `self`.
- One `dbTransact` each: `lock_timeout` 5 s; `SELECT id, role, "deactivatedAt" FROM users WHERE (role = 'super_admin' AND "deactivatedAt" IS NULL) OR id = $target ORDER BY id FOR NO KEY UPDATE` (not `FOR UPDATE`: that also blocks the key-share lock every insert referencing a staff user takes, and deadlocked live in UAT; the whole transaction is retried once on `40P01`); caller not among the locked active super admins → `forbidden`; target missing or not staff → `notFound`; already in the requested state → `{ ok: true }`, no write, no audit; deactivating the last active super admin → `lastSuperAdmin`.
  - Deactivate, in this order: set `"deactivatedAt" = now()`, `"deactivatedById"` = caller; delete all the target's `sessions` (mobile shares the table); `UPDATE student_journeys SET owner_id = NULL, revision = revision + 1 WHERE owner_id = $target`; audit `deactivate` (details `{}`); log `staff.deactivate actor= target= journeys_cleared=N`.
  - Reactivate: clear both columns; delete the target's sessions again (a sign-in that raced the deactivation can't come back to life); audit `reactivate`; log `staff.reactivate actor= target=`.
- 15.1 changes: the role-change lock and the reset lock count only **active** super admins; Change role and Reset return `deactivated` ("This person is deactivated.") for a deactivated target.
- Sign-in and sessions: Better Auth `additionalFields.deactivatedAt` (`type: "date"`, `input: false`, not required; `deactivatedById` stays out). The session-create hook refuses a deactivated user with the generic "Invalid email or password"; `getStaff()` returns null for one (so every guard and route handler refuses); the `/change-password` before-hook refuses one (UNAUTHORIZED, hash not written).
- Owner writes refuse a deactivated owner and lock the owner row so a racing deactivation can't leave one behind: intake create (`student-intake-actions.ts`) and Set next action (`student-detail.ts`) use `EXISTS (SELECT 1 FROM users WHERE id = $owner AND role IN ('admin','super_admin') AND "deactivatedAt" IS NULL FOR SHARE)` and return a new `OWNER_UNAVAILABLE` ("{name} is deactivated. Pick someone else." on the owner field; the picker refetches); the consultation outcome uses `COALESCE(owner_id, (SELECT id FROM users WHERE id = $staff AND role IN ('admin','super_admin') AND "deactivatedAt" IS NULL FOR SHARE))`. `staffOptions` lists active staff only. A deadlock or lock timeout surfaces as the existing generic retry error, never a 500 with the message.
- Create and recovery: `createStaff` with a deactivated person's email returns `staffDeactivated` ("This person is deactivated. Reactivate them instead."); `npm run staff:create` refuses to reset a deactivated account and says so.
- Other staff's open browsers keep a stale owner picker until a reload or their next write; the server refusal above covers it.

**Status table**

| Staff state | They see | A super admin can |
|---|---|---|
| Active admin | Workspace; Staffs read-only | Change role, Reset password, Deactivate |
| Active super admin | Everything | Change role, Deactivate (never the last active super admin) |
| Deactivated (either role) | Can't sign in (generic error). Open tabs: the next page load or list fetch goes to `/login`; a dialog that saves through `getStaff()` (Set next action) shows its forbidden error | Reactivate only (Change role and Reset are refused on the server too) |

Worked example: a super admin deactivates Ko Min (admin, owner of 2 students). His open tab goes to `/login` on the next page load and his password stops working; his row shows "Admin · Deactivated" with Reactivate; the 2 students show Unassigned on the Students list, student page and plan page, still on Meetta's turn (the next Set next action asks for an owner; the next consultation outcome makes its recorder the owner); nobody can pick him as owner. Reactivate: he signs in with his old password; the students stay unassigned.

**History stays**: names joined from `users.name` (catalog and template "updated by", consultation completed-by, plan sent-by, checklist and step recorded-by, change requests) keep showing for deactivated people, with no badge. The mobile plan screen's counselor name falls back to the plan sender while the owner is empty; 15.3 assignment revisits it.

**Data (meetta-v3, reviewed by security, dry-run on Neon 11/11, rolled back)**
- Part 1, run alone: `ALTER TYPE staff_audit_action ADD VALUE 'deactivate'`, `'reactivate'`.
- Part 2, one transaction: `users."deactivatedAt"` timestamptz and `users."deactivatedById"` integer → users (ON DELETE NO ACTION); CHECKs `users_deactivated_together` (both or neither), `users_deactivated_staff` (only admin/super_admin can be deactivated), `users_deactivated_not_self`; `staff_audit_events_deactivation` (deactivate/reactivate rows need an actor other than the target and `details = {}`). The refusal cases for the new audit actions are dry-run right after part 1 is applied, before part 2.

**Test data**: test admin 200 and one of the 3 unowned journeys (never the super admin's 2): note the journey's `owner_id` (NULL), `next_actor` and `revision`; assign 200 as owner on the student page; deactivate 200 and check every screen above; reactivate; 200 ends active as Admin and the journey ends unowned with its `next_actor` restored (its `revision` only goes up). The super-admin deactivation path is covered by database tests only. Audit row ids are listed in the report.

**Files**
- meetta-v3: `prisma/schema.prisma` (users columns), `docs/database.md`, `docs/history.md`.
- telent-os: `prisma/schema.prisma` (15.2 hunks only), `src/lib/server/auth.ts` (+ test, `auth-test-utils.ts`), `staff.ts` (+ test), `staff-accounts.ts` (+ tests, db test), `staff-directory.ts` (+ test: one SQL query, `deactivated: boolean` in rows), `student-intake-actions.ts`, `student-detail.ts`, `consultation-outcome.ts` (+ tests), `scripts/create-staff.ts`, `src/lib/staff-schemas.ts`, `src/features/staff/actions.ts`, `deactivate-staff.ts` (new, + test), `create-staff.ts`, `schemas.ts` (+ tests), `components/DeactivateStaffDialog.tsx` (new, deactivate and reactivate), `StaffView.tsx`, `ChangeRoleDialog.tsx`, `ResetPasswordDialog.tsx` (`deactivated` error), the student owner picker and dialogs that show `OWNER_UNAVAILABLE`, `en.json`, `my.json` (`staff.deactivate.*` and the new error keys), `docs/history.md`, this doc.

**As built (2026-12-03):** lock `FOR NO KEY UPDATE` with one deadlock retry (see Server); reset shares the lock (the CLI passes no actor); race tests prove the owner writes wait on a held deactivation and refuse afterwards, all rolled back; `lastSuperAdmin` is tested on the SQL function; the deactivate/reactivate confirm is its own dialog on the shared `Dialog` primitive (ConfirmDialog has no error slot). Live check: sign-in refusal verified on a fresh production build, because `next dev` keeps the auth instance on `globalThis`.

**Acceptance checks**
- [x] Both SQL parts applied; Prisma in both repos matches; the new audit CHECK refuses a NULL actor, actor = target and non-empty details.
- [x] Tests: deactivate/reactivate refuse a signed-out caller, an admin, self, a student or missing target; no-ops write nothing; the last active super admin can't be deactivated or demoted even when a deactivated super admin exists; two super admins deactivating each other leave one active and the second gets `forbidden`; deactivation deletes sessions, clears owners with a revision bump and writes one audit row, all rolled back if the audit fails; reactivation deletes sessions too.
- [x] Tests: `getStaff()` refuses a deactivated user who still has a session; sign-in fails with the generic error; change-password returns 401 and writes no hash; Change role and Reset return `deactivated`.
- [x] Tests: intake, Set next action and the consultation outcome never leave a deactivated owner, also against a held deactivation transaction (rolled back); `staffOptions` omits deactivated people; `listStaff` pages across the active/deactivated boundary with no duplicates or gaps.
- [x] UAT on test admin 200 as in Test data: Unassigned on list, student page and plan page without a reload; a stale picker save is refused with the message; 200's open tab goes to `/login`; reactivated 200 signs in with the old password.
- [x] Copy in en and my; dark mode and phone width; `telent-os` typecheck, lint, test, build and `review:db-test` pass.

### 15.3 Assign students and the "Mine" filter

Grilled 2026-12-03. Every staff member can change a student's owner from the student page, every change is kept in an append-only history shown in Activity, and the Students list gets **Mine** and **Unassigned** pills.

**Screens (lead's design, user's call: the recommended layouts)**
- **Student page, Next card** (`StudentDetailPanels.tsx`): the Owner row keeps its value ("—" when unassigned) and gets a small **Change** link button after it, shown only while the student has an active journey. It opens a small dialog "Change owner" with the existing `OwnerPicker` (active staff only, yourself included) and Cancel / Save. Save is disabled while unchanged or pending. **Unassign** (link button under the picker) is hidden when the journey is already unassigned and saves `ownerId: null` at once after a confirm line inside the dialog ("Remove {name} as owner?"). Success toast: "Owner changed to {name}" / "Owner removed". Phone width: the dialog is the shared full-width sheet pattern (`StudentDialogFrame`); the Change link wraps under the value.
- **Students list toolbar** (`StudentsToolbar.tsx`): a second pill group labelled Owner (`role="group"`, `aria-pressed`) after the whose-turn pills: **Mine** and **Unassigned**. They share one URL param, so only one is on; tapping the active pill turns it off. At 375 px both groups wrap onto their own lines with no horizontal page scroll. Empty states: Mine alone → "No students are assigned to you."; Unassigned alone → "Every student has an owner."; with any other filter or search → the existing generic empty text.
- **Activity card** (`detail/ActivityCard.tsx`): a new entry kind `owner_changed`: "Owner: {from} → {to}" (missing side reads "Unassigned"), by {name}; a deactivation reads "Unassigned (staff deactivated)". Names of deactivated staff keep showing. Shows only the active journey's rows, like every Activity entry.
- My Work tiles keep linking without `owner`; their counts stay everyone's. No button here waits for a later area. Every touched screen is checked in en and my, light and dark.

**Server**
- Server Action `changeOwner({ studentId, journeyId, expectedRevision, ownerId: number | null })` in `src/app/(workspace)/students/actions.ts` (next to `setNextAction`), logic in `src/features/students/lib/change-owner.ts` (deps pattern), SQL in `src/lib/server/student-detail.ts`. zod: ids as in `setNextAction`, `ownerId` 1…2147483647 or null. Outcomes, in this order:
  1. No staff session (`getStaff()`, which refuses deactivated people) → `FORBIDDEN`.
  2. `journeyId` isn't this student's active journey → `NOT_FOUND`.
  3. Requested owner already the owner → `{ ok: true }`: no write, no history, no revision bump, whatever the revision (a double tap or two staff making the same change both succeed).
  4. Revision differs → `STALE` (existing `stale` copy; the dialog keeps the revision and owner it opened with, so a background refetch can't make a second Save win).
  5. New owner isn't active staff → `OWNER_UNAVAILABLE` (existing copy on the field; the picker refetches).
- One statement: `WITH c AS (UPDATE student_journeys SET owner_id = $owner, revision = revision + 1 WHERE id = $journey AND student_id = $student AND status = 'active' AND revision = $expected AND owner_id IS DISTINCT FROM $owner AND ($owner IS NULL OR EXISTS (SELECT 1 FROM users WHERE id = $owner AND role IN ('admin','super_admin') AND "deactivatedAt" IS NULL FOR SHARE)) RETURNING id, old.owner_id AS f, new.owner_id AS t) INSERT INTO student_owner_changes (…) SELECT id, f, t, 'change_owner', $staff FROM c`. Zero rows → re-read `{ revision, ownerId }` of the active journey and pick outcome 2–5 from it. Only `owner_id` and `revision` change: `next_actor`, the custom action and the check date stay as they are, also when an unowned "No one" journey gets an owner (not intake's owner → Meetta rule).
- The other owner writers add their history row in the same statement or transaction, from `RETURNING old.owner_id`, never from the client, and only `WHERE old IS DISTINCT FROM new`:
  - intake create (`student-intake-actions.ts`): `intake`, when an owner was picked, by the creator.
  - Set next action (`student-detail.ts`): `next_action`, by the session user (the store gains a staff id); a save that keeps the owner writes nothing.
  - consultation outcome (`consultation-outcome.ts`): `consultation`, only when COALESCE fills an empty owner with the recorder.
  - deactivation (`staff-accounts.ts`): `deactivation`, one row per cleared journey (closed ones too), from = target, by = caller, inside the existing transaction; `journeysCleared` counts these rows. Reactivate writes none.
- List filter: `GET /api/students?owner=me|none` (zod `z.enum(['me','none']).optional()`; anything else → 400, as for the other params). `me` = `j.owner_id = <session user id>`, never an id from the client, super admins included; `none` = an active journey with no owner (`j.id IS NOT NULL AND j.owner_id IS NULL`), so students without an active journey (who can't be assigned) never show there. Added in `studentsFrom` so rows and total filter the same way, and combines with search, turn, attention, changes and review.
- Client: `owner` joins `studentKeys.list`, `StudentsListParams`, the URL state (`?owner=me|none`, default left out, any other value falls back to everyone so the app never sends a 400, changing it goes back to page 1, it survives turn, search and page-size changes) and the "page past the end" effect in `StudentJourneys.tsx`. The `me` key is safe across users because sign-out and a revoked session clear the whole cache.
- Every Change owner result (ok, STALE, NOT_FOUND, OWNER_UNAVAILABLE) invalidates `studentKeys.all` with `refetchType: "all"` (list, detail with Activity, summary, plan); OWNER_UNAVAILABLE also refetches the staff options. Logs carry ids only: `student.owner_change student= journey= by= from= to=`.
- `NextActionDialog` captures the revision when it opens (it read `journey.revision` at submit time, so a refetch while open dropped its STALE protection).
- Mobile: the plan screen's counselor name keeps `COALESCE(owner.name, sender.name)` (a staff display name on the student's own journey; the owner can never be a deactivated person). `student_owner_changes` joins the staff-only guard in `meetta-v3/server/staff-only-intake.test.ts`.

**Status table** (owner states of an active journey; no new staff or journey status)

| Owner state | Staff see | Staff can | Student sees |
|---|---|---|---|
| Owned by X | X on list, student page, plan page; Mine for X | Change to anyone active, or Unassign | X as counselor on the plan screen |
| Unassigned | "—"; listed under Unassigned | Change to anyone active | The plan sender as counselor |
| Owner deactivated | Never happens: deactivation clears the owner in the same transaction | — | — |

Worked example: Ko Min opens Mya's page, taps Change next to Owner "—", picks Ma Su and saves. Mya now shows under Ma Su's Mine pill and no longer under Unassigned; her Activity reads "Owner: Unassigned → Ma Su, by Ko Min"; her turn and next action stay as they were. If Daw Hla had changed the owner a moment earlier, Ko Min's Save says the student changed and loads the latest; if Ma Su had just been deactivated, it says she's deactivated.

**Undo**: change the owner again. History rows are permanent (append-only).

**Data (meetta-v3, reviewed by security and edge-cases, dry-run on Neon 25/25, rolled back)**
- Enum `owner_change_reason` (`intake, change_owner, next_action, consultation, deactivation`).
- Table `student_owner_changes`: `id` uuid, `journey_id` text → `student_journeys`, `from_owner_id` / `to_owner_id` integer → users (NULL = unassigned), `reason`, `changed_by` integer NOT NULL → users, `changed_at` default `clock_timestamp()`; all FKs ON DELETE NO ACTION. CHECKs: from ≠ to; `deactivation` has a from, no to, and a caller other than the from; `intake` has no from and a to; `consultation` has no from and to = the recorder. Index `(journey_id, changed_at DESC, id)`; append-only and no-truncate triggers.

**Test data**: test admin 200 and one of the 3 unowned journeys (never the super admin's 2; never deactivate 7). Record its `owner_id`, `next_actor`, `custom_action`, `next_check` and `revision` first. Sequence: unassigned → 200 → 7 → unassigned; one Set next action that keeps the owner (0 history rows); assign 200, deactivate 200 (1 deactivation row), reactivate 200. End state: owner NULL and the other fields as recorded (`revision` only goes up); 200 active as Admin. Mine is checked as 200 and as 7, one login at a time. History rows stay; their ids are listed in the report.

**Files**
- meetta-v3: `prisma/schema.prisma` (model `StudentOwnerChange`, enum), `server/staff-only-intake.test.ts`, `docs/database.md`, `docs/history.md`.
- telent-os: `prisma/schema.prisma` (15.3 hunks only); `src/lib/server/student-detail.ts` (change owner SQL, Set next action history, Activity `owner_changed`), `student-intake-actions.ts`, `consultation-outcome.ts`, `staff-accounts.ts`, `students.ts` (+ tests, db tests); `src/app/(workspace)/students/actions.ts`; `src/features/students/lib/change-owner.ts` (new, + test), `types/detail.ts`, the list schema and `queries.ts`, `hooks/useStudentsUrlState.ts`; components `ChangeOwnerDialog.tsx` (new), `StudentDetailPanels.tsx`, `StudentsToolbar.tsx`, `StudentJourneys.tsx`, `detail/ActivityCard.tsx`, `NextActionDialog.tsx`, `StudentStatus.tsx` (delete the mock `OwnerAvatar`); `en.json`, `my.json` (`students.owner.*`); `docs/history.md`, this doc.

**As built (2026-12-03):** every owner write goes through `withOwnerHistory()` in `src/lib/server/owner-history.ts`, which builds the whole `WITH c AS (<update> RETURNING old/new owner), h AS (INSERT … WHERE f IS DISTINCT FROM t) <tail>` statement; intake keeps its own CTE (it inserts). `changeOwner` writes once and, on zero rows, re-reads the journey (`journeyOwner`) to pick the outcome. Activity orders by `at DESC, kind, key DESC` (`clock_timestamp()` already puts an owner row after its cause). `listStudents` takes the viewer id from the route's `getStaff()`. FORBIDDEN in Change owner clears the cache and goes to `/login`, like the sibling dialogs. The wait-then-refuse race is tested in two rolled-back halves, as in 15.2. Live UAT rows (test admin 200 and Min Khant on UAT student 13's journey, which ends unowned with its other fields unchanged, revision 3 → 9): `abd3a2a1`, `fd75d9c2`, `b34c5015`, `b8cde6a0`, `2743bd1e`, `08da462d`. OWNER_UNAVAILABLE and FORBIDDEN are covered by tests only. The Unassigned-alone empty state wasn't reached live (other journeys are unowned).

**Acceptance checks**
- [x] SQL applied; Prisma in both repos matches; the mobile guard refuses the new table.
- [x] Tests: Change owner returns each outcome in the order above; another student's or a closed journey → `NOT_FOUND`, no write; two parallel A→B and A→C: one wins, the other `STALE`; two parallel A→B: both ok, one history row; a held deactivation of the new owner makes the change wait and then refuse; every refusal writes nothing.
- [x] Tests: Set next action keeping the owner writes 0 rows, changing it writes 1 with the true from; a consultation on an owned journey writes 0, on an unowned one 1 (`consultation`, to = recorder); intake with an owner writes 1 (`intake`); deactivating someone with N journeys writes N rows and a failed insert rolls back the whole deactivation; a Set next action card left open across a Change owner gets `STALE`.
- [x] Tests: `owner=me` uses the session id (super admins too), `owner=none` lists only active unowned journeys, both combine with every filter with matching totals; any other `owner` value → 400.
- [x] UI: `?owner=me&page=3` with one page lands on page 1 with no skeleton flash; `?owner=bogus` shows everyone; after Save the Next card, Activity, the cached list page and the plan page show the new owner without a reload; Activity order is stable, an owner row sorts right above the entry that caused it.
- [x] UAT as in Test data; copy in en and my; dark mode and phone width; `OwnerAvatar` gone; typecheck, lint, test, build and `review:db-test` pass.

## User flow

1. A super admin changes a staff member's role (admin ↔ super admin) from `/staffs`.
2. A super admin deactivates a staff member; their sessions end, they cannot sign in, and their students show as unassigned.
3. Any staff member changes a student's owner from the student page; every change is kept and shown in Activity.
4. The Students list shows everyone, with Mine and Unassigned pills.

## Data

- Assignment stays `student_journeys.owner_id`; history in `student_owner_changes` (15.3).
- Deactivation: `users."deactivatedAt"` / `"deactivatedById"` (15.2). Audit: `staff_audit_events` (15.1).

## API contract

Server Actions only (no mobile endpoint): `changeStaffRole`, `deactivateStaff`, `reactivateStaff` (`requireSuperAdmin()` first) and `changeOwner` (any active staff). List filter `GET /api/students?owner=me|none`. `listStaff`, `createStaff`, `resetStaffPassword` already exist from feature 01.

## Rules and edge cases

- Only super admins change roles and deactivate. Every staff member changes owners (15.3).
- The last super admin cannot be demoted or deactivated.
- Everyone sees all students; Mine and Unassigned are filters (15.3).
- Deactivating a staff member ends their sessions; `requireStaff()` refuses deactivated users.
- Reassigning while a staff member has the student open: their next action re-checks access.
- **Open:** what else Settings holds beyond My account (language default, notification preferences).

- Audit: feature 01 only logs staff creation and password resets to the server log. Add an audit record (who, what, when) for creation, resets, role changes, and deactivation.

## Mocks to delete

- The mock `OwnerAvatar` in `StudentStatus.tsx` (15.3); no `intakeOwners` list remains.

## Acceptance checks

- [ ] A super admin promotes and demotes staff; the last super admin cannot be demoted.
- [ ] A deactivated staff member loses access immediately and cannot sign in.
- [ ] A staff member's "Mine" view shows only assigned students.
- [ ] An admin cannot change roles or deactivate (server denies it); every staff member can change an owner.

## Decisions from grilling

1. **Audit (15.1, user):** a durable append-only `staff_audit_events` table, no screen yet. From 15.1 it records staff creation, password resets (admin and CLI), own password changes and role changes; 15.2 adds deactivation. Replaces the log-line-only audit from feature 01.
2. **Who changes roles (15.1, user):** a super admin changes any other staff member's role, never their own; the last super admin can never be demoted (checked inside one locked transaction).
3. **Staffs screen (15.1, user: lead decides):** a Change role button per other row and a small dialog, as in 15.1.
4. **Test admin (15.1, user):** agents create one permanent test admin with `npm run staff:create` and save it as `UAT_ADMIN_*`.
5. **No-op and races (15.1, lead):** a change to the role someone already has succeeds with no write; no `expectedRole` (with two roles it adds nothing). Enum labels without dots so Prisma can name them.
6. **Deactivation marker (15.2, user):** own columns `users."deactivatedAt"` and `"deactivatedById"`, not the Better Auth ban plugin (its `/admin/*` endpoints and second role model aren't wanted).
7. **Undo (15.2, user):** Reactivate restores access with the old password.
8. **Staffs list (15.2, user):** deactivated people stay in the same list after active staff with a Deactivated badge; Reactivate is their only action.
9. **Their students (15.2, user):** deactivating clears `owner_id` on their journeys in the same transaction; reactivating doesn't give them back; deactivated people are never offered as owner.
10. **Who assigns (15.3, user):** every staff member can set or change any student's owner, as before 15.3.
11. **Students list (15.3, user):** shows everyone by default, with Mine and Unassigned pills next to the whose-turn pills; Unassigned means an active journey with no owner (lead).
12. **Where (15.3, user):** a Change link next to the owner on the student page opens an owner-only dialog; no bulk assign from the list.
13. **History (15.3, user):** every owner change from every writer goes into the append-only `student_owner_changes` table and shows in Activity; changing the owner bumps the journey revision so open dialogs go stale (lead).

## Links

- [01-admin-foundation](01-admin-foundation.md) · [02-students](02-students.md)
- Mobile auth: [00-auth](../../../meetta-v3/docs/features/00-auth.md)
