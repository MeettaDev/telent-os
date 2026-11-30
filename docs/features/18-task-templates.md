# 18 — Task templates (admin)

Platform: Admin (`telent-os`) · Other side: [mobile 00 master task template](../../../meetta-v3/docs/features/00-task-templates.md) (owns the tables and revision 1) · Feeds [05 plan confirmation](05-plan-confirmation.md), which copies the master into each student's tasks.

## Goal

Staff see and change the one master task template from the admin. Edits go into a draft; publishing makes the next revision. New students' tasks are copied from the newest revision; students who already have tasks keep their copy.

## Current state

- The master lives in Neon: `task_template_master` (one row, `revision`), `tasks_template`, `task_steps_template`, `task_papers_template`. Revision 1 is published from the mobile seed (11 tasks, 46 steps, 51 papers). Content is `{ title, description?, guidance? }` in `en` and `mm` (admin locale `my` maps to `mm`).
- The mobile seed can only create revision 1 or rerun it exactly; there is no publication path for a changed master yet.
- The admin has no task template screen.

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 18.1 | Admin | "Task templates" sidebar item and list (one row: the master); read-only detail: tasks → steps → papers, en/my |
| 18.2 | Admin | Edit a draft: wording (titles, descriptions, guidance en/my) and papers (add, remove, rename, reorder, required/optional) |
| 18.3 | Admin | Edit the draft's structure: add, remove, reorder tasks and steps, with validation |
| 18.4 | Admin | Publish the draft as the next revision; revision history |

### 18.1 List and read-only detail

_Details at this step's grill._

### 18.2 Edit wording and papers

_Details at this step's grill._

### 18.3 Edit structure

_Details at this step's grill._

### 18.4 Publish and history

_Details at this step's grill._

## Rules and edge cases

- One master only: the list always has one row (live revision, counts, last published, "Draft" badge when unpublished changes exist).
- All staff (`admin`, `super_admin`) view, edit, and publish; the server checks the staff session on every read and write.
- A draft never affects students until it is published. Published revisions are never changed afterwards.
- Students' existing tasks keep the revision they copied (`template_revision`); a new revision applies only to checklists copied after it.
- Publish refuses a draft the mobile app can't run (for example an unknown step type, a task with no steps); the exact checks are settled in 18.3/18.4's grills.
- Tasks and steps that app code or later areas reference by key (for example `passport-copy:upload` for 07, `university-application` for 10) can be edited but not removed or have their key, type, or completion changed; Publish refuses a draft that drops or changes one. The protected list is read from the mobile template code (`meetta-v3/server/task-templates/`) at 18.3's grill.
- **Open:** how a draft is stored (draft rows in the same tables with a `draft` revision, or separate draft tables) — a schema change in `meetta-v3`, decided at 18.2's grill.

## Decisions from grilling

Area grill 2026-11-30:

1. The admin page lists one row, the master template; clicking it opens its detail.
2. Staff can change the master.
3. Edits go into a draft; Publish makes the next revision. New students get the newest revision; existing students keep their copies.
4. All staff can view, edit, and publish.
5. Layout: the lead's layout, matching Staffs/Universities (list table; detail with tasks expanding to steps and papers, a right column for Publish and history, edits in dialogs), polished and checked in the browser before UAT.
6. Everything is editable in the draft, including adding, removing, and reordering tasks and steps; Publish validates that the app can run it.
7. Area 18 comes right after area 17, before 03.

## Links

- [Mobile 00 master task template](../../../meetta-v3/docs/features/00-task-templates.md) · [05 plan confirmation](05-plan-confirmation.md) · [06 checklist process view](06-checklist-process-view.md)
