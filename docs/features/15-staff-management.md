# 15 — Staff management + admin Settings

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: none

## Goal

Admins invite counselors, assign students to them, and manage staff from a real Settings page. Counselors work from a "Mine" view of their assigned students.

## Current state (from code)

- `src/app/(workspace)/settings/page.tsx` renders `PlaceholderPage`; no settings exist.
- Staff are two hardcoded mock users in `src/common/auth/mock-auth.ts` (one `counselor`, one `admin`).
- Intake assigns an owner from a fixed list (`intakeOwners` in `AddStudentDialog.tsx`); `StudentDetailSidebar.tsx` shows an `OwnerAvatar`. Both read the zustand mock store.
- Database: the `AccountRole` enum has `admin | student` only. No staff-to-student assignment table or column exists.
- Feature 01 delivers the minimum this builds on: the counselor-role decision, a script that creates staff accounts, and every staff member seeing every student.

## User flow

1. An admin opens Settings → Staff and invites a counselor by email.
2. The counselor accepts and signs in with Better Auth.
3. An admin assigns students to a counselor from the students list or student detail.
4. A counselor's students list defaults to "Mine"; an admin sees everyone.
5. An admin deactivates a staff member; their students show as unassigned.

## Data

- Staff role on `users` (from feature 01).
- Assignment: an owner reference per student journey (for example `student_journeys.owner_id`) or a separate assignment table. **Open:** which, and whether history of reassignments is kept.
- Invitations: **Open:** Better Auth's invitation support or a small invitations table.

## API contract

Server Actions only (no mobile endpoint): `inviteStaff`, `deactivateStaff`, `assignStudent`, `listStaff`. Each checks the admin role on the server.

## Rules and edge cases

- Only admins invite, deactivate, and assign. Counselors read their own assignments.
- **Open:** whether counselors can see unassigned or other counselors' students read-only.
- Deactivating a staff member ends their sessions.
- Reassigning while a counselor has the student open: their next action re-checks access.
- **Open:** what else Settings holds (profile, language default, notification preferences).

## Mocks to delete

- `src/common/auth/mock-auth.ts` (if feature 01 has not already removed it)
- `intakeOwners` and other hardcoded owner lists
- `PlaceholderPage` usage for Settings

## Acceptance checks

- [ ] An admin invites a counselor who can then sign in.
- [ ] A counselor's "Mine" view shows only assigned students.
- [ ] A counselor cannot invite, assign, or deactivate (server denies it).
- [ ] A deactivated staff member loses access immediately.

## Decisions from grilling

_Empty until this feature's /grill-me._

## Links

- [01-admin-foundation](01-admin-foundation.md) · [02-students](02-students.md)
- Mobile auth: [00-auth](../../../meetta-v3/docs/features/00-auth.md)
