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

**Access:** every staff member (`admin`, `super_admin`) can view; nothing is editable in 18.1. Pages run `requireStaff()`; data loads in the client from guarded GET handlers (401 first, `no-store`), as the catalog does. telent-os only; no schema change.

**Screens (drill-down tables, user's call):**

- Sidebar item "Task templates" after Routes, at `/task-templates`.
- `/task-templates`: a table like Staffs with one row: Master task template · live revision ("v1") · tasks · steps · papers · last published date. Clicking the row opens the master. (A "Draft" badge arrives with 18.2.)
- `/task-templates/master`: header "Master task template" with a "Revision 1 · published 27 Nov 2026" badge. Main column: a **Tasks table** grouped or sorted by stage then order: Stage, Task (title), Who (actor), Completion, Steps (count), Applies to. Clicking a task opens its page. Side column: Revision card (live revision, published date; Publish arrives in 18.4) and History (arrives in 18.4, empty state).
- `/task-templates/master/tasks/[taskKey]`: breadcrumbs Task templates › Master › <task>; a card with the task's description and guidance points; a **Steps table**: #, Step (sub-steps indented under their parent), Kind (icon + label), Who, Completion, Papers (count), Applies to. Upload steps with papers open their step page.
- `/task-templates/master/tasks/[taskKey]/steps/[stepKey]`: breadcrumbs down to the step; the step's description and guidance; a **Papers table**: Paper (title), Group, Requirement (required / optional / not required / pending decision), Slots (front, back), Minimum files, Applies to.
- **Applies to** shows each step's or paper's `applicability` in words: "All students" when empty; otherwise each filter as route label, visa code and "<university> · <program>" joined, resolved from the live catalog. An id that no longer resolves (or a retired program) shows the raw id with a "Not found" badge. A task's Applies to combines its top-level steps, as the mobile `selectTemplates` does: "All students" if any top-level step applies to everyone (an empty filter also means everyone), otherwise the union of their filters.
- Content (titles, descriptions, guidance, paper titles) shows in the admin language (`my` → `mm`), falling back to English; keys (task, step, paper codes) show small and muted for staff.
- The three nested tables have a fixed, small number of rows (at most 11), so they don't page (an exception to the table paging rule, noted here); they sit flush in cards with the shared row styles and skeletons per `AGENTS.md`.

**Data preview (Neon, read-only):** revision 1 published 27 Nov 2026; 11 tasks by stage (Consultation 1, Documents 6, Application 1, Visa 1, Arrival 1, Study 1); 46 steps (6 sub-steps under University application; kinds upload 19, confirmation 9, information 8, external milestone 6, appointment 3, goal check-in 1); 51 papers (grouped, some with front/back slots); every row has English and Myanmar titles; no step or paper has applicability yet; no student checklist exists.

**Files (one editor each, fresh team):**

| Owner | Files |
|---|---|
| backend (telent-os) | `src/lib/server/task-templates.ts` + test (read the master, tasks, steps, papers; resolve applicability labels from routes, visas, university_programs and universities), `src/features/task-templates/schemas.ts` (response schemas), `src/features/task-templates/routes.ts` + test and `src/app/api/task-templates/**` (GET list, master, task) |
| ux | `src/app/(workspace)/task-templates/**` (guard-only pages and layout), `src/features/task-templates/queries.ts`, `TaskTemplatesView.tsx` (list) and `MasterTemplateView.tsx` (tasks table, side column), the sidebar item in `AppSidebar.tsx`, dictionary keys `sidebar.taskTemplates` and `taskTemplates.list.*` / `taskTemplates.master.*` |
| ui | `TaskTemplateTaskView.tsx` (steps table) and `TaskTemplateStepView.tsx` (papers table), shared label helpers for kind/actor/completion/requirement icons in `src/features/task-templates/labels.ts`, dictionary keys `taskTemplates.task.*` / `taskTemplates.step.*` / `taskTemplates.labels.*`; visual review of all four pages |

**Acceptance checks:**

- [ ] `/task-templates` shows one row with v1, 11 tasks, 46 steps, 51 papers and 27 Nov 2026; signed out redirects to sign-in; both staff roles see it; nothing is editable.
- [ ] The master page lists the 11 tasks in stage order with "All students" in Applies to; each opens its task page.
- [ ] University application shows its 11 steps with the 6 sub-steps indented; Legalized papers' upload step shows its papers with groups and front/back slots.
- [ ] An applicability filter (tested with a fixture) shows as "Care route", "D-2" or "<university> · <program>"; an unknown id shows "Not found".
- [ ] Myanmar shows the Myanmar text; a missing Myanmar text falls back to English.
- [ ] Unknown task or step keys show not-found.
- [ ] ui and ux test all four pages with agent-browser, signed in, in both languages and themes, on real data, before review.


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

18.1 grill 2026-12-01:

1. Detail pages are drill-down tables: master → Tasks table → task page with a Steps table → upload step page with a Papers table (user's call).
2. Tasks connect to routes, visas and university programs (a university through its programs) with the existing `applicability` filters on steps and papers; 18.1 shows them read-only as "Applies to"; editing comes with 18.2/18.3, and 18.4's publish checks the ids against the live catalog (the mobile publish currently refuses filters) (user's call, using the existing schema).
3. The master holds every task, step and paper; a student gets a copy of only the matching parts when they confirm their plan; the copy runs in the admin backend, called by the Expo server with the server-only `ADMIN_CONFIRMATION_TOKEN`. That copy is built in area 05, not 18 (user's call; recorded in the 05 doc).
4. Lead's calls: `/task-templates` route and "Task templates" label after Routes; content in the admin language with English fallback; the nested tables don't page.

## Links

- [Mobile 00 master task template](../../../meetta-v3/docs/features/00-task-templates.md) · [05 plan confirmation](05-plan-confirmation.md) · [06 checklist process view](06-checklist-process-view.md)
