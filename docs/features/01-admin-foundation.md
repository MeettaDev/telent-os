# 01 — Admin foundation + staff login

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: none (mobile unaffected)

## Goal
Give the admin a real server layer: a server-only Prisma client on the shared Neon DB, Better Auth staff login on the same `users` table, role checks in every read and write, and route protection. Every later admin feature builds on this.

## Current state (from code)
- 100% client-side. No route handlers, Server Actions, Prisma, or `process.env` reads anywhere in `src/`. No `.env*` files, no `proxy.ts`/`middleware.ts`.
- Mock auth: `src/common/auth/mock-auth.ts` holds two `mockUsers` (one `admin`, one `counselor`) with plaintext passwords. `findMockUser` compares in the browser; the active user ID lives in `localStorage` (`meetta-mock-user-id`).
- `src/features/auth/components/LoginForm.tsx` fakes a 700 ms delay, stores the mock user, sets a flash toast, and `router.replace("/")`. It renders one-click demo credential buttons from `mockUsers`.
- No route guard: `useMockUser()` falls back to the counselor user when nothing is stored, so every workspace page renders signed out.
- `useMockUser` consumers: `UserProfileMenu.tsx` (also `clearActiveMockUser` for logout), `InboxView.tsx`, `StudentActionDialog.tsx`, `DocumentReviewView.tsx`, `UniversityDialogs.tsx`.
- Tests: three `*.test.mjs` files (`students-store`, `students-data`, `my-work-data`) use `node:test` with a `registerHooks` alias shim. `package.json` has no `test` script and no `tsx`.
- DB facts (read from `../../../meetta-v3/prisma/schema.prisma`): `users.id` is an autoincrement `Int`; `account_role` enum is only `admin | student` — there is no `counselor` value. `accounts.password` exists for email/password logins. Old note `meetta-dbml-notes.md` says counselor maps to `admin`.

## User flow
1. Staff opens any workspace URL. With no session cookie, the proxy redirects to `/login`.
2. Staff signs in with email + password. Better Auth verifies against `accounts`, creates a `sessions` row, sets the cookie.
3. The server rejects users whose role is not staff (students get the same "invalid credentials" message).
4. Workspace loads; `UserProfileMenu` shows the real user name and role. Logout ends the session and returns to `/login`.
5. Smoke screen: `/settings` (today a placeholder) shows the signed-in staff identity and a live DB check (e.g. counts of students and published template revision) read in a Server Component.

## Data
| Table | Use |
| --- | --- |
| `users` | Staff identity (`id`, `name`, `email`, `role`). Shared with mobile students. |
| `sessions`, `accounts`, `verifications` | Better Auth tables, same as mobile. |

- Prisma: `prisma/schema.prisma` in this repo produced by `prisma db pull` from the shared Neon DB. Never `migrate`, `db push`, or edit the schema here. Re-pull after `meetta-v3/prisma` changes.
- Generated client output under `src/lib/server/generated/` (git-ignored or committed — **Open:**).

## API contract
No HTTP endpoints for staff. Proposed server modules (all `import "server-only"`):

| File | Purpose |
| --- | --- |
| `src/lib/server/env.ts` | Zod-validated runtime env: `DATABASE_URL`, `BETTER_AUTH_SECRET` (≥32 chars), `BETTER_AUTH_URL`. Later: `ADMIN_CONFIRMATION_TOKEN` (feature 05). |
| `src/lib/server/db.ts` | Single Prisma client (Neon adapter, interactive transactions). |
| `src/lib/server/auth.ts` | Better Auth: Prisma adapter, email/password only, integer user IDs (same `generateId` rule as mobile `server/auth.ts`), public sign-up disabled. |
| `src/app/api/auth/[...all]/route.ts` | Better Auth handler. |
| `src/lib/server/staff.ts` | `requireStaff()` → `{ userId, role }` or redirect/throw. Called first in every Server Component read, Server Action, and route handler. |
| `src/proxy.ts` | Next 16 Proxy (renamed from Middleware; see `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md`). Optimistic cookie check + redirect to `/login`. Not an authorization layer. |

- `.env.local` (git-ignored) holds the shared dev DB URL and secrets; `.env.example` lists names only. No `NEXT_PUBLIC_*` secrets.
- Staff test logins for UI checks come from `UAT_*` variables (per `AGENTS.md`), never from code.
- `package.json`: add `tsx` (dev) and `"test": "node --import tsx --test"` covering `src/**/*.test.ts` and the existing `*.test.mjs`.

## Rules and edge cases
- Authorization lives in `requireStaff()`, never in the proxy or UI. A mock or client-side role grants nothing.
- Staff audit fields (`completed_by`, `sent_by`, `resolved_by`, …) always use the session `users.id`.
- Students share the `users` table; a student session or credentials must never open the admin.
- Admin and mobile share `sessions`; each app only trusts cookies issued for its own origin.
- **Open:** counselor role — add `counselor` to `account_role` via reviewed additive SQL in `meetta-v3/prisma`, or keep everyone `admin` and treat "counselor" as a work label (old dbml note)?
- **Open:** how staff accounts are created — one-off seed script run by the owner, or an admin-only invite screen? Passwords are typed by staff, never stored in the repo.
- **Open:** which reads are counselor-scoped (e.g. only journeys where `owner_id` = self) vs. all students.

## Mocks to delete
- `src/common/auth/mock-auth.ts`
- Demo credential buttons and `findMockUser`/`setActiveMockUser` use in `src/features/auth/components/LoginForm.tsx`
- `useMockUser` / `clearActiveMockUser` in `UserProfileMenu.tsx`, `InboxView.tsx`, `StudentActionDialog.tsx`, `DocumentReviewView.tsx`, `UniversityDialogs.tsx` (replace with the session user passed from the server)

## Acceptance checks
- [ ] `npm run test` runs `node --test` with tsx; `requireStaff` and env validation are covered test-first.
- [ ] Visiting `/`, `/students`, `/inbox` signed out redirects to `/login`.
- [ ] Staff signs in, sees real name/role, logs out; a student account is refused.
- [ ] A Server Action called without a session is rejected even when the proxy is bypassed.
- [ ] `/settings` smoke screen shows live DB data.
- [ ] No mock-auth import remains; `rg mock-auth src` is empty.
- [ ] `npm run lint`, `npm run typecheck`, `npm run build` pass; login copy works in en and my.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile auth (shared users/sessions)](../../../meetta-v3/docs/features/00-auth.md)
- [Design system](../design-system.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Staff authorization")
- Code: [mock-auth.ts](../../src/common/auth/mock-auth.ts) · [LoginForm.tsx](../../src/features/auth/components/LoginForm.tsx)
