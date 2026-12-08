# 01 — Admin foundation + staff login

Platform: Admin (`telent-os`) · Other side: `meetta-v3` schema only (one enum value; mobile code unaffected)

## Goal
Give the admin a real server layer: a server-only Prisma client on the shared Neon DB, Better Auth staff login on the same `users` table, role checks in every read and write, and route protection. Super admins manage staff accounts from a Staff page. Every later admin feature builds on this.

## Current state (before feature 01)
- 100% client-side. No route handlers, Server Actions, Prisma, or `process.env` reads anywhere in `src/`. No `.env*` files, no `proxy.ts`/`middleware.ts`.
- Mock auth: `src/common/auth/mock-auth.ts` holds two `mockUsers` (one `admin`, one `counselor`) with plaintext passwords. `findMockUser` compares in the browser; the active user ID lives in `localStorage` (`meetta-mock-user-id`).
- `src/features/auth/components/LoginForm.tsx` fakes a 700 ms delay, stores the mock user, sets a flash toast, and `router.replace("/")`. It renders one-click demo credential buttons from `mockUsers`.
- No route guard: `useMockUser()` falls back to the counselor user when nothing is stored, so every workspace page renders signed out.
- `useMockUser` consumers: `UserProfileMenu.tsx` (also `clearActiveMockUser` for logout), `InboxView.tsx`, `StudentActionDialog.tsx`, `DocumentReviewView.tsx`, `UniversityDialogs.tsx`.
- `AppSidebar` is rendered inside each page view (`MyWorkDashboard`, `StudentWorkspace`, `PlaceholderPage`, `SystemStatePage`, `PageSkeleton`); there is no `(workspace)/layout.tsx`. `/settings` renders `PlaceholderPage`.
- Tests: three `*.test.mjs` files (`students-store`, `students-data`, `my-work-data`) use `node:test` with a `registerHooks` alias shim. `package.json` has no `test` script and no `tsx`.
- DB facts (from `meetta-v3/prisma/schema.prisma`): `users.id` is an autoincrement `Int`; `account_role` is `admin | student`. `accounts.password` exists for email/password logins. Mobile code never reads `role`, and mobile Better Auth has no email/password provider.

## Roles
| Role | Admin access |
| --- | --- |
| `super_admin` (new) | Everything an `admin` can, plus on the Staffs page: add admins and super admins, and reset an **admin's** password. Super admin passwords can't be reset from the app (own change only; the CLI is the recovery path). |
| `admin` | The whole workspace and every student; can view the Staffs list; can change only their own password. "Counselor" is a label in copy, not a role. |
| `student` | None. Refused at sign-in and by every server check. |

All staff see all students; no read is scoped by `owner_id` in this feature.

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 01.1 | Admin | Admin sign-in and server layer: Prisma client, Better Auth, `super_admin` role (additive SQL), `staff:create` script, route guard, sign-out, `test` script |
| 01.2 | Admin | Staff list at `/staffs` (all staff; management actions super admins only, see decision 13) |
| 01.3 | Admin | Add staff (admin or super admin) |
| 01.4 | Admin | Change own password (My account at `/settings`) |
| 01.5 | Admin | Super admin resets a staff password |
| 01.6 | Admin | Change own display name in My account |

### 01.1 Admin sign-in and server layer

Status: committed on `dev` 2026-11-30 (UAT passed). No separate grill: every decision this step needs is in "Decisions from grilling" (1, 2, 4, 6, 8, 10). Repos: `telent-os`, plus `meetta-v3` for the enum value only.

**In scope**
- Schema: `super_admin` added to `account_role` in Neon (the SQL under Data, applied alone after review) and to `meetta-v3/prisma/schema.prisma`; `prisma db pull` + generate in telent-os.
- Server layer: `env.ts`, `db.ts`, `auth.ts`, the Better Auth route handler, `staff.ts` (`requireStaff`, `requireSuperAdmin`), `proxy.ts`.
- `staff-accounts.ts` with `createStaffAccount` and `resetStaffPassword` (used by the script now, by the Staff actions in 01.3 and 01.5).
- `npm run staff:create`: creates a staff account with a hidden password prompt. Rerunning it for an existing staff email resets that password and ends their sessions; it never changes the role (role changes are feature 15) and says so if `--role` differs. A student email is refused.
- Sign-in at `/login` with the generic error, `next` return, and `/login` → `/` when already signed in. Sign-out ends the session, clears the query cache, and returns to `/login`.
- `(workspace)/layout.tsx` calls `requireStaff()` and provides the session user (`id`, `name`, `email`, `role`) to client components through `staff-session.tsx`. `UserProfileMenu` shows the real name and role ("Super admin" / "Admin").
- `mock-auth.ts` deleted; the four other consumers read the session user instead.
- `package.json`: new packages, `test`, `postinstall`, `staff:create`.

**Not in this step**
- The Staff sidebar item and `/staffs` (01.2), Add admin (01.3), My account and change password (01.4), reset from the UI (01.5). `/settings` stays a placeholder until 01.4.

**Files**
- telent-os: `package.json`, `package-lock.json`, `.gitignore`, `.env.example`, `prisma.config.ts`, `prisma/schema.prisma` (pulled); `src/lib/server/env.ts`, `db.ts`, `auth.ts`, `staff.ts`, `staff-accounts.ts` and their `*.test.ts`; `src/app/api/auth/[...all]/route.ts`; `src/proxy.ts`; `scripts/create-staff.ts`; `scripts/fix-pulled-schema.ts`; `scripts/test-hooks.mjs`; `src/lib/server/auth-test-utils.ts`; `src/lib/auth-client.ts`; `src/lib/safe-next-path.ts` (+ test); `src/lib/staff-role.ts`; `src/lib/server/workspace-guard.test.ts`; every `src/app/(workspace)/**/page.tsx` (guard call only); `src/app/(workspace)/not-found.tsx`, `error.tsx` (new); `src/app/(workspace)/layout.tsx` (new); `src/common/auth/staff-session.tsx` (new); `src/common/auth/mock-auth.ts` (deleted); `src/features/auth/components/LoginForm.tsx`, `LoginPage.tsx`; `src/app/(auth)/login/page.tsx`; `src/common/components/UserProfileMenu.tsx`; `src/features/inbox/components/InboxView.tsx`; `src/features/students/components/StudentActionDialog.tsx`, `DocumentReviewView.tsx`; `src/features/universities/components/UniversityDialogs.tsx`; `src/common/i18n/dictionaries/en.json`, `my.json`; `src/app/not-found.tsx`, `src/app/error.tsx`, `src/features/navigation/components/SystemStatePage.tsx` (root 404 and error pages show the state panel without the sidebar and header, since they can be hit signed out); `src/app/loading.tsx` (deleted; the group loading screens remain); `docs/history.md`, this doc.
- meetta-v3: `prisma/schema.prisma`, `docs/database.md`, `docs/history.md`.

**Acceptance checks**
- [x] `npm test` runs `node --import tsx --test` over `src/**/*.test.ts` and the three existing `*.test.mjs`. Written test-first: env validation; `requireStaff` and `requireSuperAdmin` refuse no session, a revoked session, and a student; the session-create hook refuses a student (mobile students have no passwords, so this is covered by tests, not UAT); `createStaffAccount` refuses existing staff and student emails with the agreed messages; `resetStaffPassword` replaces the hash and deletes the user's sessions.
- [x] `super_admin` exists in Neon's `account_role` and in both Prisma schemas; `meetta-v3` typecheck, lint, and tests still pass.
- [x] `npm run staff:create` creates the first super admin from `UAT_SUPER_ADMIN_EMAIL`; rerunning it resets the password without changing the role; a student email is refused.
- [x] Signed out, `/`, `/students`, `/inbox`, `/universities`, and `/settings` redirect to `/login?next=…`; after sign-in staff lands on that page. `next` values pointing off-site go to `/`.
- [x] The UAT super admin signs in and sees their real name and "Super admin"; a wrong password and an unknown email show the same message.
- [x] Sign-out ends the session; reopening a workspace URL redirects to `/login`. Deleting the user's `sessions` row makes the next request redirect too.
- [x] `rg mock-auth src` is empty, and no demo credential buttons remain.
- [x] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` pass in telent-os; login copy works in en and my.

### 01.2 Staff list at `/staffs`

Status: committed on `dev` 2026-11-30; signed-in checks go to the area UAT. No separate grill: decisions 2, 5, 9. Lead decisions while running the area (2026-11-30) are marked *lead*.

- `/staffs` page: `requireSuperAdmin()` first (admins go to `/`). A server read `listStaff()` returns every `super_admin` and `admin` (`id`, `name`, `email`, `role`, `createdAt`); never students. Rows: super admins first, then by name (*lead*). Columns: name (with a "You" badge on your own row, *lead*), email, role, added date in the active locale.
- The list is rendered from the Server Component (no TanStack Query for this table); later mutations call `revalidatePath("/staffs")` (*lead*).
- Sidebar: a **Staffs** item after Universities, shown only when the session role is `super_admin`.
- Files: telent-os `src/lib/server/staff-directory.ts` (+ test), `src/app/(workspace)/staffs/page.tsx` (the group loading screen covers it), `src/features/staff/components/StaffView.tsx`, `src/common/components/AppSidebar.tsx`, `src/lib/server/workspace-guard.test.ts` (pages under `staffs/` must call `requireSuperAdmin`), `en.json`, `my.json`. Dates render in `Asia/Yangon` like sibling pages.
- Acceptance:
  - [ ] `listStaff` returns only staff, ordered as above (test); `/staffs` as an admin redirects to `/` and is covered by the workspace guard test.
  - [ ] A super admin sees the Staff item and the table; an admin sees no Staff item.
  - [ ] Copy works in en and my; checks pass.

### 01.3 Add staff

Status: committed on `dev` 2026-11-30; signed-in checks go to the area UAT. No separate grill: decisions 2, 5, 6, 11.

- **Add admin** button on `/staffs` opens a dialog: name, email, password (min 8), role (Admin default, or Super admin). No confirm-password field (*lead*).
- Server Action `createStaff` in `src/features/staff/actions.ts`: zod (`src/features/staff/schemas.ts`), `requireSuperAdmin()` first, then `createStaffAccount`, then `revalidatePath("/staffs")`. Returns `{ ok: true }` or `{ ok: false, error }` with error codes `staffExists`, `emailUnavailable`, `invalid` — never a thrown 500 for these.
- Dialog shows field errors inline, disables submit while pending, closes and toasts "Staff member added" on success; the new row appears.
- Files: telent-os `src/lib/staff-schemas.ts` (shared field rules), `src/features/staff/actions.ts`, `create-staff.ts`, `schemas.ts` (+ tests), `src/features/staff/components/AddStaffDialog.tsx`, `StaffView.tsx`, `src/lib/server/staff-accounts.ts`, `scripts/create-staff.ts`, `en.json`, `my.json`. A successful create logs `staff.create actor= target= role=` (no email or password).
- Acceptance:
  - [ ] Tests: schema validation; `createStaff` denies an admin and a signed-out caller; maps existing staff / student emails to the agreed messages.
  - [ ] A super admin adds an admin; that admin can sign in, sees no Staff item, and is refused at `/staffs`.
  - [ ] Existing staff email and student email show the agreed messages; copy in en and my; checks pass.

### 01.4 Change own password

Status: committed on `dev` 2026-11-30; signed-in checks go to the area UAT. No separate grill: decisions 3, 6, 9.

- `/settings` becomes **My account** (`requireStaff()`): name, email, role, and a **Change password** button.
- Dialog: current password, new password, confirm new password. Calls `authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })`. Wrong current password → "Current password is incorrect."; mismatch and min length checked before sending; success closes the dialog and toasts "Password changed".
- Server (`src/lib/server/auth.ts`): `/change-password` requires a staff session, `revokeOtherSessions: true`, and the shared password rules (`INVALID_NEW_PASSWORD`); success logs `staff.password_change actor=…`. Only four auth endpoints are served (see Rules).
- Files: telent-os `src/app/(workspace)/settings/page.tsx`, `src/features/settings/components/MyAccountView.tsx`, `ChangePasswordDialog.tsx`, `src/lib/server/auth.ts` (+ test), `auth-test-utils.ts`, `en.json`, `my.json`, `docs/design-system.md`; `PlaceholderPage.tsx` deleted.
- Acceptance:
  - [ ] Any staff member changes their password; the old one stops working, the new one works; their other sessions end and the current one stays.
  - [ ] Wrong current password and mismatched confirmation are refused with clear messages; copy in en and my; checks pass.

### 01.5 Super admin resets a staff password

Status: committed on `dev` 2026-11-30; signed-in checks go to the area UAT. No separate grill: decisions 3, 6.

- Super admins see **Reset password** on each admin row (not on super admin rows); everyone's own row has **Change password**, which opens the 01.4 dialog. Resetting a super admin returns `protected` (decision 13).
- Reset dialog: new password + confirm. Server Action `resetStaffPassword` in `src/features/staff/actions.ts`: zod, `requireSuperAdmin()` first, target must be staff and not the caller (`self` error), then `resetStaffPassword` (replaces the hash, deletes all of that person's sessions). Success toasts "Password reset. They'll need to sign in again."
- Files: telent-os `src/features/staff/actions.ts`, `reset-staff-password.ts`, `schemas.ts` (+ tests; `userId` capped at the int4 maximum), `src/features/staff/components/ResetPasswordDialog.tsx`, `StaffView.tsx`, `src/common/components/FormField.tsx` (shared field markup, now used by all three staff dialogs), `AddStaffDialog.tsx`, `ChangePasswordDialog.tsx`, `en.json`, `my.json`. A successful reset logs `staff.password_reset actor=… target=…`.
- Acceptance:
  - [ ] Tests: action denies an admin and a signed-out caller, refuses a student target and the caller's own ID, and ends the target's sessions.
  - [ ] A super admin resets an admin's password; the admin's open session goes to `/login` on the next click; the new password works.
  - [ ] Copy in en and my; checks pass.

### 01.6 Change own display name

Scope confirmed by the user 2026-12-07. Admin base `64dfcb9`. The existing Name row in My account gets an **Edit name** button that opens a dialog matching Change password. Prefill the current name. **Save changes** trims and validates with the shared staff name rule (1–100 characters). Cancel discards the draft. A failed save keeps the dialog available for retry. English and Myanmar use the same form and states.

The Server Action derives the target from `requireStaff()` and updates only the active caller's `users.name` and `updatedAt`. The latest successful save wins if the same staff member edits on two devices. The refreshed workspace shows the new name in My account and the profile menu. Email sign-in and existing sessions continue to work.

Files: Settings view, edit dialog and Server Action in `src/features/settings/`, focused Server Action tests, and the two dictionaries. Admin only.

- [ ] Tests cover validation, signed-out denial, caller-only updates and an account deactivated during the save.
- [ ] Save a display name in My account and verify it in the profile menu and after reload, then restore the UAT account's original name. Check Cancel and the validation message at desktop and phone width in both themes and languages.

## User flow
1. Staff opens any workspace URL. With no admin session cookie, the proxy redirects to `/login?next=<path>`.
2. Staff signs in with email + password (no demo buttons, no sign-up, no forgot-password link). Better Auth verifies against `accounts` and creates a `sessions` row.
3. A non-staff user (student) gets no session and sees the same "Invalid email or password" message as a wrong password or unknown email.
4. On success staff lands on `next` (same-origin paths only) or `/`. `UserProfileMenu` shows the real name and role. Sign-out ends the session, clears the TanStack Query cache, and returns to `/login`. A signed-in staff member opening `/login` goes to `/`.
5. `/settings` is **My account**: name, email, role, and a **Change password** button that opens a dialog (current password, new password, confirm). Success ends the user's other sessions and keeps the current one.
6. Every staff member sees a **Staffs** sidebar item at `/staffs`: a table of every `super_admin` and `admin` (name, email, role, created date).
   - **Add admin** opens a modal: name, email, password, role (admin or super admin). Creates the account immediately; the new person signs in with that password.
   - **Reset password** (super admins only) on each admin row opens a dialog with a new password and ends all of that person's sessions. Super admin rows have no Reset. Everyone's own row shows Change password (current password required).
   - Admins see the Staffs item and list but no Add admin or Reset; the actions are refused on the server. Super admin rows have no Reset for anyone (decision 13).
7. The first super admin is created by the owner with `npm run staff:create` (hidden password prompt). The script is kept as the recovery path if every super admin is locked out.

## Data
| Table | Use |
| --- | --- |
| `users` | Staff identity (`id`, `name`, `email`, `role`, `created_at`). Shared with mobile students. |
| `accounts` | Staff credential row: `"providerId" = 'credential'`, `"accountId"` = `users.id` as text (live auth columns are camelCase), `password` = Better Auth hash. |
| `sessions`, `verifications` | Better Auth tables, same as mobile. |

**Schema change (in `meetta-v3/prisma`, reviewed additive SQL applied by hand):**

```sql
ALTER TYPE account_role ADD VALUE IF NOT EXISTS 'super_admin';
```

Then add `super_admin` to `enum AccountRole` in `meetta-v3/prisma/schema.prisma`, run `npm run db:generate` there, and `prisma db pull` + `prisma generate` in telent-os. The new value cannot be used in the same transaction that adds it, so apply it alone, before the first super admin is created.

- Prisma in telent-os: `prisma/schema.prisma` produced by `npm run db:pull` from the shared Neon DB. No migration files in either repo; never `migrate`, `db push`, or hand-edit the schema here. Re-pull after `meetta-v3/prisma` changes.
- `db:pull` runs `prisma db pull` and then `scripts/fix-pulled-schema.ts`, which changes three back-relation fields from `?` to `[]` (`booking.student_plans`, and the two `student_checklists` back-references from `student_journeys`). Prisma misreads those composite foreign keys as one-to-one; the fix matches `meetta-v3`'s one-to-many models. No database change. (Decided during 01.1 building, 2026-11-30.)
- Generated client: `src/lib/server/generated/`, git-ignored, rebuilt by `"postinstall": "prisma generate"` (same convention as `meetta-v3/server/generated/prisma/`).

## API contract
No HTTP endpoints for staff besides the Better Auth handler. All server modules `import "server-only"`.

| File | Purpose |
| --- | --- |
| `src/lib/server/env.ts` | Zod-validated runtime env: `DATABASE_URL`, `BETTER_AUTH_SECRET` (≥32 chars), `BETTER_AUTH_URL`. Later: `ADMIN_CONFIRMATION_TOKEN` (feature 05). |
| `src/lib/server/db.ts` | Single Prisma client (Neon adapter, interactive transactions). |
| `src/lib/server/auth.ts` | Better Auth: Prisma adapter, `emailAndPassword` enabled with `disableSignUp: true`, min password length 8, integer user IDs (same `generateId` rule as mobile `server/auth.ts`), `user.additionalFields.role` with `input: false`, its own cookie prefix (`meetta-admin`), default session (7 days, refreshed daily). A session-create hook refuses users whose role is not staff. |
| `src/app/api/auth/[...all]/route.ts` | Better Auth handler. |
| `src/lib/auth-client.ts` | Better Auth React client for `signIn.email`, `signOut`, `changePassword` (`revokeOtherSessions: true`). |
| `src/lib/server/staff.ts` | `requireStaff()` → `{ userId, name, email, role }` or redirect/throw; `requireSuperAdmin()` the same for `super_admin` only. Role is re-read from `users` on every call. Called first in every Server Component read, Server Action, and route handler. |
| `src/lib/server/staff-accounts.ts` | `createStaffAccount` and `resetStaffPassword`: shared by the Server Actions and the CLI script. Hash with Better Auth's hasher; create `users` + `accounts` in one transaction; reset updates `accounts.password` and deletes all of that user's `sessions`. |
| `src/features/staff/actions.ts` | Server Actions `createStaff`, `resetStaffPassword`. Zod-validated, `requireSuperAdmin()` first. |
| `src/proxy.ts` | Next 16 Proxy. Optimistic cookie check + redirect to `/login`. Not an authorization layer. |
| `scripts/create-staff.ts` | `npm run staff:create -- --email … --name … --role super_admin\|admin`; prompts for the password with hidden input; never logs it. |

- `.env.local` (git-ignored) holds the shared dev DB URL and secrets; `.env.example` lists names only. No `NEXT_PUBLIC_*` secrets.
- Staff test logins come from `UAT_*` variables in `.env.local` (`UAT_SUPER_ADMIN_EMAIL`, `UAT_SUPER_ADMIN_PASSWORD`; an `UAT_ADMIN_*` pair created from the Staff page during UAT), never from code or docs.
- New packages (same versions as `meetta-v3`): `better-auth`, `@better-auth/prisma-adapter`, `@prisma/client`, `@prisma/adapter-neon`, `@neondatabase/serverless`, `server-only`; dev: `prisma`, `tsx`.
- `package.json` scripts: `"test": "node --import tsx --test"` covering `src/**/*.test.ts` and the existing `*.test.mjs`; `postinstall`; `staff:create`.

## Rules and edge cases
- Authorization lives in `requireStaff()` / `requireSuperAdmin()`, never in the proxy or UI. Hiding the Staff item is cosmetic.
- Every `page.tsx` and every server `layout.tsx` under `(workspace)` calls the guard itself (client layouts read no server data); the group layout's check alone is not enough, because Next can skip a layout on client navigation requests. A test fails when any of them has no guard call.
- The admin's `BETTER_AUTH_SECRET` must differ from `meetta-v3`'s, so a mobile session cookie is never valid on admin auth endpoints.
- Staff audit fields (`completed_by`, `sent_by`, `resolved_by`, …) always use the session `users.id`.
- Students share the `users` table; a student session or credentials never open the admin, even if a student row has a credential account.
- Admin and mobile share `sessions`; the admin cookie has its own prefix so a mobile web cookie on the same host (e.g. `localhost`) is never read as an admin session, and `requireStaff()` re-checks the role anyway.
- Adding an email that already exists in `users`: refused. Existing staff → "This email already belongs to a staff member." Existing student → "This email can't be used for a staff account." The student row is never changed. The script applies the same rule.
- Passwords: minimum 8 characters everywhere (modal, reset, change, script). Never stored in the repo, docs, logs, or shell history.
- Super admin reset of another person ends all that person's sessions; their next request redirects to `/login`.
- Login failures use one message for wrong password, unknown email, and non-staff role. Better Auth's built-in rate limit stays on.
- `next` redirect accepts only same-origin relative paths.
- Staff creation and super admin resets write one server log line each (actor ID, target ID, role; never email or password). A proper audit table comes with feature 15.
- The admin's Better Auth handler answers only the endpoints the admin uses (email sign-in, sign-out, get-session, change-password); everything else returns 404. Changing your own password always signs out your other sessions; the server refuses a request that doesn't.
- `/staffs` is open to all staff (read-only for admins); `createStaff` and `resetStaffPassword` stay super-admin only, and resetting a super admin returns `protected`.
- Role changes, deactivation, and student assignment are feature 15.

## Mocks to delete (all removed in 01.1–01.4)
- `src/common/auth/mock-auth.ts`
- Demo credential buttons and `findMockUser`/`setActiveMockUser` use in `LoginForm.tsx`
- `useMockUser` / `clearActiveMockUser` in `UserProfileMenu.tsx`, `InboxView.tsx`, `StudentActionDialog.tsx`, `DocumentReviewView.tsx`, `UniversityDialogs.tsx` (replaced by the session user from the server)
- `PlaceholderPage` use in `src/app/(workspace)/settings/page.tsx`

## Files each repo will touch

**telent-os**
- Config: `package.json`, `package-lock.json`, `.gitignore`, `.env.example`, `prisma.config.ts`, `prisma/schema.prisma` (pulled)
- Server: `src/lib/server/env.ts`, `db.ts`, `auth.ts`, `staff.ts`, `staff-accounts.ts` (+ `*.test.ts` next to each with logic), `src/app/api/auth/[...all]/route.ts`, `src/proxy.ts`, `scripts/create-staff.ts`
- Session in UI: `src/lib/auth-client.ts`, `src/app/(workspace)/layout.tsx` (new; `requireStaff()` + session provider), `src/common/auth/staff-session.tsx` (new; replaces `mock-auth.ts`)
- Login: `src/features/auth/components/LoginForm.tsx`, `LoginPage.tsx`, `src/app/(auth)/login/page.tsx`
- Shell: `src/common/components/AppSidebar.tsx`, `UserProfileMenu.tsx`
- Staff page: `src/app/(workspace)/staffs/page.tsx`, `src/features/staff/actions.ts`, `schemas.ts` (+ test), `components/StaffView.tsx`, `AddStaffDialog.tsx`, `ResetPasswordDialog.tsx`
- My account: `src/app/(workspace)/settings/page.tsx`, `src/features/settings/components/MyAccountView.tsx`, `ChangePasswordDialog.tsx`
- Mock consumers: `InboxView.tsx`, `StudentActionDialog.tsx`, `DocumentReviewView.tsx`, `UniversityDialogs.tsx`
- Copy: `src/common/i18n/dictionaries/en.json`, `my.json`
- Docs: `docs/history.md`, this doc

**meetta-v3**
- `prisma/schema.prisma` (`AccountRole` gains `super_admin`), `docs/database.md`, `docs/history.md`

## Acceptance checks
- [ ] `npm test` runs `node --test` with tsx; env validation, `requireStaff`, `requireSuperAdmin`, staff-account create/reset, and the Staff action schemas are covered test-first, including permission denial.
- [ ] `super_admin` exists in Neon's `account_role` and in both Prisma schemas; mobile typecheck and tests still pass.
- [ ] `npm run staff:create` creates the first super admin from `UAT_SUPER_ADMIN_EMAIL`; rerunning it for that email resets the password; a student email is refused.
- [ ] Visiting `/`, `/students`, `/inbox`, `/staffs`, `/settings` signed out redirects to `/login`, and back to the page after sign-in.
- [ ] Staff signs in, sees real name/role, signs out; a student account is refused with the generic message.
- [ ] A super admin adds an admin from the Staff modal; that admin signs in, sees no Staff item, and gets refused at `/staffs` and when calling the Staff actions directly.
- [ ] A super admin resets an admin's password; the admin's open session is ended and the new password works.
- [ ] Any staff member changes their own password from `/settings`; a wrong current password is refused; their other sessions end.
- [ ] Adding an existing staff email or a student email is refused with the agreed messages.
- [ ] A Server Action called without a session is rejected even when the proxy is bypassed.
- [ ] No mock-auth import remains; `rg mock-auth src` is empty.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass in telent-os; login, Staff, and My account copy works in en and my.

## Decisions from grilling
Grilled 2026-11-30.

1. **Counselor role:** no counselor role. Staff are `admin`; "counselor" is a label only.
2. **Super admin:** add `super_admin` to `account_role` (additive SQL in `meetta-v3/prisma`). Only super admins manage staff.
3. **Password resets:** super admins reset any admin or super admin; admins change only their own.
4. **First super admin:** created by the owner with the `staff:create` CLI script (hidden prompt), kept for recovery. Login stored only as `UAT_SUPER_ADMIN_*` in `.env.local`.
5. **Staff page scope:** list, add (admin or super admin), reset password. Role changes and deactivation stay in feature 15.
6. **Password behavior:** own change needs the current password and ends other sessions; super admin reset needs no old password and ends all the person's sessions; minimum 8 characters.
7. **Scoping:** all staff see all students (follows from 1).
8. **Packages and client:** same packages and versions as `meetta-v3`; generated client git-ignored, rebuilt on `postinstall`.
9. **Placement:** Staff is a sidebar item at `/staffs` (super admins only — superseded by 13); `/settings` is My account with a Change password dialog; no DB-counts smoke screen.
10. **Sign-in and sessions:** email + password only, one generic error, return to the requested page, Better Auth default 7-day refreshed session, sign-out clears the query cache, no forgot-password link.
11. **Existing emails:** refused; specific message for staff emails, generic message for student emails; student rows never change.
12. **Route and label (area UAT, 2026-11-30):** the staff page is `/staffs` and the sidebar item and page title read "Staffs". No redirect from `/staff`.
13. **Staffs access (area UAT, 2026-11-30):** every staff member sees the Staffs item and list; only super admins see Add admin and Reset password; your own row shows Change password; super admin rows have no Reset, and the server refuses it (`protected`). Supersedes the super-admin-only parts of decisions 5 and 9.
14. **Pagination (area UAT, 2026-11-30):** the Staffs table pages with the shared `Pagination` component, like the Students and Universities lists.

## Links
- [Mobile auth (shared users/sessions)](../../../meetta-v3/docs/features/00-auth.md)
- [Staff management (feature 15)](15-staff-management.md)
- [Design system](../design-system.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Staff authorization")
- Code: [mock-auth.ts](../../src/common/auth/mock-auth.ts) · [LoginForm.tsx](../../src/features/auth/components/LoginForm.tsx)
