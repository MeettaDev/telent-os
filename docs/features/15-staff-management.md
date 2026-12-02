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

_Details at this step's grill._

### 15.3 Assign students and the "Mine" filter

_Details at this step's grill._

## User flow

1. A super admin changes a staff member's role (admin ↔ super admin) from `/staffs`.
2. A super admin deactivates a staff member; their sessions end, they cannot sign in, and their students show as unassigned.
3. A super admin assigns students to a staff member from the students list or student detail.
4. A staff member's students list can filter to "Mine"; everyone can still see all students unless this feature decides otherwise.

## Data

- Assignment: `student_journeys.owner_id` or a separate assignment table. **Open:** which, and whether history of reassignments is kept.
- Deactivation: **Open:** a nullable `users.deactivated_at` (additive SQL in `meetta-v3/prisma`) or Better Auth's ban fields.

## API contract

Server Actions only (no mobile endpoint): `changeStaffRole`, `deactivateStaff`, `assignStudent`. Each calls `requireSuperAdmin()` (feature 01) first. `listStaff`, `createStaff`, `resetStaffPassword` already exist from feature 01.

## Rules and edge cases

- Only super admins change roles, deactivate, and assign. Admins read assignments.
- The last super admin cannot be demoted or deactivated.
- **Open:** whether admins see only their assigned students by default or all students with a "Mine" filter.
- Deactivating a staff member ends their sessions; `requireStaff()` refuses deactivated users.
- Reassigning while a staff member has the student open: their next action re-checks access.
- **Open:** what else Settings holds beyond My account (language default, notification preferences).

- Audit: feature 01 only logs staff creation and password resets to the server log. Add an audit record (who, what, when) for creation, resets, role changes, and deactivation.

## Mocks to delete

- `intakeOwners` and other hardcoded owner lists

## Acceptance checks

- [ ] A super admin promotes and demotes staff; the last super admin cannot be demoted.
- [ ] A deactivated staff member loses access immediately and cannot sign in.
- [ ] A staff member's "Mine" view shows only assigned students.
- [ ] An admin cannot change roles, assign, or deactivate (server denies it).

## Decisions from grilling

1. **Audit (15.1, user):** a durable append-only `staff_audit_events` table, no screen yet. From 15.1 it records staff creation, password resets (admin and CLI), own password changes and role changes; 15.2 adds deactivation. Replaces the log-line-only audit from feature 01.
2. **Who changes roles (15.1, user):** a super admin changes any other staff member's role, never their own; the last super admin can never be demoted (checked inside one locked transaction).
3. **Staffs screen (15.1, user: lead decides):** a Change role button per other row and a small dialog, as in 15.1.
4. **Test admin (15.1, user):** agents create one permanent test admin with `npm run staff:create` and save it as `UAT_ADMIN_*`.
5. **No-op and races (15.1, lead):** a change to the role someone already has succeeds with no write; no `expectedRole` (with two roles it adds nothing). Enum labels without dots so Prisma can name them.

## Links

- [01-admin-foundation](01-admin-foundation.md) · [02-students](02-students.md)
- Mobile auth: [00-auth](../../../meetta-v3/docs/features/00-auth.md)
