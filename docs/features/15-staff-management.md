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

_Details at this step's grill._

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

_Empty until this feature's /grill-me._

## Links

- [01-admin-foundation](01-admin-foundation.md) · [02-students](02-students.md)
- Mobile auth: [00-auth](../../../meetta-v3/docs/features/00-auth.md)
