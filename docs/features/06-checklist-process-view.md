# 06 — Checklist Process view

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/06-shared-checklist.md)

## Goal
Staff see a student's real checklist — the active one and any previous one — as the task → step → paper hierarchy with stored statuses. Read-only in this feature; review actions arrive in 07+.

## Current state (from code)
- No Process view exists. Student detail (`StudentDetailView.tsx`) has no tabs; it shows `JourneyProgress` (6 stages from mock `journeyStages`), a "now" card, `StudentDocuments` (6 mock document groups from `documentRows` in `mocks/students-data.ts`), `StudentGoals` (hard-coded TOPIK/bank copy), and `StudentDetailSidebar` (mock timeline).
- Leftover `studentTabs` dictionary block in `en.json`/`my.json` (old "Milestones", "Activity timeline", "Files" mock copy) is not used by any component.
- Document status/review data are mock (`reviews`, `documents` in `students-store.ts`), keyed `"<studentId>:<documentId>"`.
- DB: checklist tables are filled only by feature 05's confirmation transaction.

## Steps

The ordered step list lives in [06-shared-checklist.md](../../../meetta-v3/docs/features/06-shared-checklist.md#steps). This doc details steps 06.3.

### 06.3 Process view of active and previous checklists

_Details at this step's grill._

## User flow
1. Staff opens a student. If no checklist is active, the Process section shows an empty state ("Plan not confirmed yet").
2. With an active checklist: header shows plan version, template revision, confirmed date, offering label.
3. Tasks are grouped by stage (`consultation` … `study`) in `sort_order`, each with status, actor, due date.
4. Staff expands a task to see steps (nested via parent), and an upload step to see its papers with requirement (`required | optional | not_required | pending_decision`).
5. If a previous checklist exists, staff can switch to it. It shows its own plan snapshot and statuses, clearly marked read-only.

**Open:** placement — a new section/tab on `students/[studentId]` vs. a route `students/[studentId]/process`. Follow the existing detail layout either way.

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
- **Open:** when a replacement plan is confirmed, does finished work carry over to the new checklist, or does it start fresh? Area 05 creates a fresh checklist and keeps the old one read-only; decided with the mobile 06 doc.
- Large tree: one query per level or a single ordered query; no N+1 per task.
- Older checklists beyond `previous_checklist_id` are still in `student_checklists`. **Open:** show full history list or only active + previous?
- **Open:** does `JourneyProgress` switch to `current_stage` from the journey (feature 02) or derive from task statuses?

## Mocks to delete
- `documentRows`, `createPapers`, `initialDocumentStatuses`, `journeyStages` in `mocks/students-data.ts` once nothing else needs them (document review mocks go in 07–11)
- Unused `studentTabs` dictionary block in `en.json` and `my.json`
- Hard-coded `StudentGoals.tsx` content if replaced by real TOPIK/bank tasks — **Open:** now or in feature 09

## Acceptance checks
- [ ] `getChecklistDetail` tested first: wrong journey → `NOT_FOUND`, no session → denied, tree order and parent nesting correct.
- [ ] After a mobile confirm (feature 05), the admin shows the same tasks the mobile Journey/Tasks tabs show.
- [ ] After a replacement confirm, active and previous both display; previous is read-only.
- [ ] Empty state before confirmation.
- [ ] Task titles render in en and my; lint, typecheck, build pass.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile shared checklist](../../../meetta-v3/docs/features/06-shared-checklist.md)
- [Mobile master template](../../../meetta-v3/docs/features/00-task-templates.md)
- [05 Plan confirmation](05-plan-confirmation.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Student detail → Process")
