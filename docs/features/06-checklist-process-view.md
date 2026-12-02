# 06 — Checklist Process view

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/06-shared-checklist.md)

## Goal
Staff see a student's real checklist — the active one and any previous one — as the task → step → paper hierarchy with stored statuses. Read-only in this feature; review actions arrive in 07+.

## Current state (from code)
- No checklist view exists. Student detail (`StudentDetailView.tsx`, real data via `useStudent`): header (links to Plan), `JourneyProgress` (stored `current_stage`), now/next card, onboarding answers, saved universities, case details.
- `mocks/students-data.ts` is still used by Inbox and document review (07–11), not by the detail page. The `studentTabs` dictionary block is unused.
- Task templates (area 18) have the stage nav (`MasterTemplateView`) and read-only rows (`StageItems` `readOnly`, `SamplePlanCard`, `kindIcon`).
- DB: checklist tables are filled only by 05's confirm; 0 rows today.

## Steps

The ordered step list lives in [06-shared-checklist.md](../../../meetta-v3/docs/features/06-shared-checklist.md#steps). This doc details steps 06.3.

### 06.3 Process view of active and previous checklists

**Route and label.** `/students/[studentId]/checklist`, label "Checklist", linked from the student header next to Plan (always shown; empty state "Plan not confirmed yet" before a confirm). Staff (`admin`, `super_admin`) can see it; nobody can change anything on it (read-only in 06). No search, filters or paging (one student's checklist: 11 tasks, ≤ 46 steps today).

**Look.** Like a published task template in Task templates (read-only): stage nav on top (`?stage=`, the `MasterTemplateView` pattern; scrolls sideways at phone width), then that stage's tasks → steps (sub-steps nested) → papers with requirement. Each task and step row adds its stored status and due date (none today). Header: plan version, template revision, confirmed date, school · program. An Active / Previous switch (`?view=previous`, shown only when a previous checklist exists) marks Previous as read-only history. Reuse the task-template row pieces (`kindIcon`, `TemplateText`-style text) where they fit; existing screens are the design.

**Server.** `GET /api/students/[id]/checklist?view=active|previous`, a route handler like `planPageResponse`: `getStaff()` → 401 JSON; student id via `studentIdParam`; the user must have `role = 'student'` (else 404 `NOT_FOUND`); the newest active journey (`ORDER BY created_at DESC LIMIT 1`; none → empty state "No active journey"). `view` is parsed with `z.enum(['active','previous']).default('active')` (anything else 400); the pointer is picked with a SQL `CASE` on the validated value, joined with `c.journey_id = j.id`, then the same three membership-scoped reads as the mobile doc (tasks via `student_checklist_tasks`, steps, papers). Named fields only, never the raw snapshot; placeholders filled the same way as mobile (literal replace, language fallbacks). Returns `{ checklist: null, hasPrevious }` before a confirm; `previous` requested with none set returns the active checklist with `hasPrevious: false` (never "Plan not confirmed yet"). A `?stage=` not in the checklist falls back to its first stage. A stage with no tasks shows "Nothing to do here". Content `my` → `mm`, empty `mm` shows `en`.

**As built (06.3).** Response `{ hasJourney, hasPrevious, checklist: null | { id, view, readOnly, planVersion, templateRevision, assignedAt, school, program, tasks } }`; task `{ id, taskKey, stage, status, dueAt, completedAt, content: { title }, steps }`, step adds `stepKey`, `kind`, `papers: { paperCode, requirement }[]` and nested `steps` (fields no screen uses were dropped). Errors 401 `unauthorized`, 404 `not_found`, 400 `invalid_view`. Types reuse `kindSchema`/`requirementSchema`/`textSchema` from task templates. The page: breadcrumb Students / name / Checklist, a one-line description, dashed empty-state boxes, opens the first stage with tasks, the Active/Previous switch whenever `hasPrevious`, a completed row shows its date. A task shared by both checklists (possible once 07 carries work over) shows its live status under Previous.

**Refresh.** Data the app writes (a student's confirm): TanStack refetch on page open and window focus for this query only.

**Files.** `src/app/api/students/[id]/checklist/route.ts`, `src/lib/server/student-checklist.ts` (+ test), `src/app/(workspace)/students/[studentId]/checklist/page.tsx`, `src/features/students/components/StudentChecklist*.tsx`, a header link in `StudentDetailHeader`, `queries.ts`, types, dictionaries (`checklist.*`). Delete the unused `studentTabs` dictionary block.

**Stale and simultaneous.** A student confirms a replacement while staff view Active: on focus the page refetches and shows the new active checklist; the old one is under Previous. The URL names the view (`active`/`previous`), never a checklist id, so a stale link can't show the wrong student's or a dropped checklist.

**Acceptance checks (06.3).** Server tests first: no session 401, a staff id or unknown id `NOT_FOUND`, bad `view` 400, null before confirm, previous null while active is set, tree order and nesting, placeholders filled. Live (after your 05 confirm and replacement): same tasks as the app; Previous read-only; empty state; en/my, dark mode, phone width.


## User flow
1. Staff opens a student. If no checklist is active, the Process section shows an empty state ("Plan not confirmed yet").
2. With an active checklist: header shows plan version, template revision, confirmed date, offering label.
3. Tasks are grouped by stage (`consultation` … `study`) in `sort_order`, each with status, actor, due date.
4. Staff expands a task to see steps (nested via parent), and an upload step to see its papers with requirement (`required | optional | not_required | pending_decision`).
5. If a previous checklist exists, staff can switch to it. It shows its own plan snapshot and statuses, clearly marked read-only.

Placement: own page `/students/[studentId]/checklist` (grill Q2).

## Data
| Table | Fields shown |
| --- | --- |
| `student_journeys` | `active_checklist_id`, `previous_checklist_id`, `current_stage` |
| `student_checklists` | `plan_version`, `template_revision`, `assigned_at`, `plan_snapshot`, `university_program_id`, `route_id`, `visa_id` |
| `student_checklist_tasks` → `tasks` | `task_key`, `stage`, `sort_order`, `actor`, `required`, `content` (localized titles), `status` (`locked | current | submitted | changes_requested | completed`), `due_at`, `completed_at` |
| `task_steps` | `step_key`, `parent_step_id`, `kind`, `actor`, `status`, `submitted_at`, `completed_at`, `recorded_by` |
| `task_papers` | `paper_code`, `requirement`, `requirement_reason` |

- `content` JSON is `{ title, description?, guidance? }`, each `{ en, mm }` (mobile revision 1 (`prisma/task-templates/revision-1.json`)). The admin locale is `my`, so map admin `my` → content `mm`. `en` is always set; an empty `mm` shows `en`.

## API contract
Mobile checklist read endpoint lives in the [mobile doc](../../../meetta-v3/docs/features/06-shared-checklist.md).

Staff server reads (all `requireStaff()`):

| Function | Input | Output |
| --- | --- | --- |
| `getChecklistSummaries` | `journeyId` | active + previous checklist headers |
| `getChecklistDetail` | `journeyId`, `checklistId` | tasks → steps (tree) → papers; `readOnly: true` unless active |

Errors: `NOT_FOUND` when the checklist does not belong to the journey.

## Rules and edge cases
- Always verify `checklist.journey_id = journeyId` before returning detail (composite FKs already enforce row ownership).
- Status comes only from stored rows; no derived or mock status.
- Previous checklist and its snapshot are read-only in UI and server.
- Replacement carry-over: done or submitted work carries over by task key and paper code; built in 07 (mobile doc).
- Large tree: one query per level or a single ordered query; no N+1 per task.
- Older checklists beyond `previous_checklist_id` stay in `student_checklists`; the page shows only active + previous.
- `JourneyProgress` keeps reading the stored `current_stage`; the confirm now sets it (06.2).

## Mocks to delete
- `documentRows`, `createPapers`, `initialDocumentStatuses`, `journeyStages` in `mocks/students-data.ts` once nothing else needs them (document review mocks go in 07–11)
- Unused `studentTabs` dictionary block in `en.json` and `my.json`
- `StudentGoals.tsx` no longer exists.

## Acceptance checks
- [ ] `getChecklistDetail` tested first: wrong journey → `NOT_FOUND`, no session → denied, tree order and parent nesting correct.
- [ ] After a mobile confirm (feature 05), the admin shows the same tasks the mobile Journey/Tasks tabs show.
- [ ] After a replacement confirm, active and previous both display; previous is read-only.
- [ ] Empty state before confirmation.
- [ ] Task titles render in en and my; lint, typecheck, build pass.

## Decisions from grilling
Area grill, 2026-12-02: see the mobile doc's list. Admin-specific: own page `/students/[studentId]/checklist` that looks like a read-only published template with status and due date per row, Active / Previous switch; active + previous only; refetch on open and focus.

## Links
- [Mobile shared checklist](../../../meetta-v3/docs/features/06-shared-checklist.md)
- [Mobile master template](../../../meetta-v3/docs/features/00-task-templates.md)
- [05 Plan confirmation](05-plan-confirmation.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Student detail → Process")
