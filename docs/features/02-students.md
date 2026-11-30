# 02 — Students list & detail from real data

> Draft — confirm in this feature's /grill-me before building.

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
- DB: no admin code reads the DB. No mobile code creates `student_journeys` rows yet (only Prisma models exist).

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 02.1 | Admin | Students list from real users and onboarding submissions |
| 02.2 | Admin | Student detail: profile, onboarding answers, and saved universities |
| 02.3 | Admin | Real dashboard shell (starts empty; replaces the mock dashboard); later steps add their own queue items |

### 02.1 Students list from real users and onboarding submissions

_Details at this step's grill._

### 02.2 Student detail

- Includes **Saved universities** (up to 3) from the latest submission's `university_submissions`, each shown as university + route (for example "Kunjang — Root"). `route_id` on that table arrives with mobile [14.3](../../../meetta-v3/docs/features/14-recommendations.md); before 14.3 ships, the section shows an empty state. Decided in the 2026-11-30 area 14 grill.
- Routes shown to the student are not stored; if the detail needs them, recalculate with the current route settings.

_Other details at this step's grill._

### 02.3 Real dashboard shell

_Details at this step's grill._

## User flow
1. Staff opens `/students`. A Server Component calls `listStudents` and renders the existing table.
2. Staff searches/filters (URL params → server query) and paginates.
3. Staff opens `/students/[id]` where `id` is `users.id`. The detail shows profile, onboarding answers, journey stage, current action, next check, owner.
4. Staff sets the next action (`setNextAction` Server Action) — existing dialog, real write to `student_journeys`.
5. Students without a journey row show "onboarding only" state and no stage progress.

## Data
| Mock field (`Student`) | Real source |
| --- | --- |
| `id` (`MM-2026-0150`, `STU-…`) | `users.id` (Int), role `student` |
| `name`, `initials` | `users.name` (initials derived) |
| `phone` | latest `onboarding_submissions.phone` |
| `nrc`, `school`, `start` | `student_journeys.nrc`, `school_label`, `start_date` |
| `journeyStep` 1–6 | `student_journeys.current_stage` (`consultation`…`study`, same order) |
| `now`, `customAction` | `current_action_key`, `custom_action` |
| `turn` | `next_actor` (`meetta | student | office | noOne`) |
| `nextCheck` | `next_check` |
| `owner` (`H`/`N`) | `owner_id` → `users` (staff) |
| `contact` (`viber`, `recent2h`, …) | derived from `contact_channel`, `contact_link_status`, `last_contact_at` |
| `intake.*` | no table (see Open) |

- Onboarding detail: `goal`, `timing`, `contact_by`, `edu_code`, `korean_level`, `english_level`, `passport`, `field_submissions`, `university_submissions` (+ `route_id` from mobile 14.3, joined to `universities` and `routes`).
- Active journey: one `status = 'active'` journey per student (partial unique index per old schema notes).

## API contract
Staff-only server functions (each calls `requireStaff()` from feature 01):

| Function | Kind | Input | Output |
| --- | --- | --- | --- |
| `listStudents` | Server read | `query?`, `turn?`, `cursor?` | rows for the table + `nextCursor` |
| `getStudent` | Server read | `studentId: number` | profile, latest onboarding, active journey summary, owner |
| `setNextAction` | Server Action | `studentId`, `journeyId`, `customAction`, `nextCheck`, `turn`, `ownerId?`, `expectedRevision` | updated journey or `{ code: "STALE" }` |

## Rules and edge cases
- Only `role = 'student'` users are listed; staff never appear.
- Invalid or non-numeric `[studentId]` → `notFound()`.
- `setNextAction` validates with zod; `turn = meetta` requires an owner (current store rule); bumps `student_journeys.revision` and rejects a stale revision.
- Owner choices come from staff users, not `intakeOwners`.
- Staff free text stored as typed.
- **Open:** staff-created intake (`AddStudentDialog`) — keep as "lead" records (needs new tables in `meetta-v3`), create a placeholder `users` row, or remove until a student signs up in the app? No table holds intake channel, referral, guardian contact, or pre-signup consultation status today.
- **Open:** who creates the `student_journeys` row — mobile onboarding completion (feature 03 mobile) or admin on first view?
- **Open:** documents, reviews, messages, and history panels on detail stay keyed by mock string IDs until features 07+/13. Hide them, or show an empty "not connected" state, during 02–06?
- Scope: all staff see all students (decided in 01; "counselor" is a label for `admin`). Assignment and the "Mine" filter come in [15](15-staff-management.md).

## Mocks to delete
- `students` fixtures and `createWorkspace` student seeding in `src/features/students/mocks/students-data.ts` (keep only what later features still need, then delete there)
- `students`, `addStudent`, `createIntakeStudent`, `setNextAction` slices of `students-store.ts` and their tests in `students-store.test.mjs` / `students-data.test.mjs`
- `generateStaticParams` in `students/[studentId]/page.tsx`
- `intakeOwners` in `lib/student-intake.ts`
- Hard-coded sidebar counts in `AppSidebar.tsx` that read the store

## Acceptance checks
- [ ] `listStudents` / `getStudent` / `setNextAction` tested first with `node --test` (permission denial, bad ID, stale revision).
- [ ] `/students` lists real student users; search and turn filter work server-side.
- [ ] `/students/42` shows real onboarding and journey data; `/students/MM-2026-0150` is 404.
- [ ] Setting a next action persists across reload and another browser.
- [ ] Student without a journey renders without errors.
- [ ] en and my copy unchanged; lint, typecheck, build pass.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [01 Admin foundation](01-admin-foundation.md)
- [Mobile onboarding (source of onboarding rows)](../../../meetta-v3/docs/features/00-onboarding.md) · [Mobile 14 Recommendations (saved universities)](../../../meetta-v3/docs/features/14-recommendations.md)
- [Mobile profile](../../../meetta-v3/docs/features/00-profile.md)
- Code: [students-store.ts](../../src/features/students/stores/students-store.ts) · [students-data.ts](../../src/features/students/mocks/students-data.ts) · [student.ts](../../src/features/students/types/student.ts)
