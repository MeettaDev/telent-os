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
| 18.2 | Admin | New master layout (stage list → items → sub-items → dialog), the draft (one `task_template_revisions` table), editing text (titles, descriptions, guidance en/my) in pencil dialogs |
| 18.3 | Admin | Add, delete and reorder items, sub-items and papers; papers' requirement and slots; sub-items expand inline |
| 18.4 | Admin | "Applies to" on items and papers: routes and visas, universities and programs for exceptions |
| 18.5 | Admin | Publish with validation (the app can run it), revision history |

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


### Aligned plan for 18.2–18.5 (2026-12-01)

**Four levels, as staff think of them:** Master → **Stage** (Consultation, Documents, Application, Visa, Arrival, Study) → **Item** (Consultation call, Plan sent, Plan confirmed; Passport copy, Photo, TOPIK…) → **Sub-item** (TOPIK → Study, Register for the test, Take the test; Legalized papers → Originals, Notary, MOFA, Embassy) → its **papers** in the sub-item's dialog.

How that maps onto the database (unchanged): in Documents each item is a task (`tasks_template`) and its sub-items are that task's steps; in the other stages, the stage holds one task and its items are that task's top-level steps, with sub-items as child steps. Papers stay on upload steps. The admin hides the difference: "Add item" creates a task with its first step in Documents, and a step elsewhere; an item's dialog shows the fields of what it is.

**Master page layout (replaces 18.1's drill-down pages):**
- A **Stage list** inside the content area (left), with item counts. Clicking a stage shows its items in the middle table; the selection is in the URL (`?stage=documents&item=topik`), so Back works.
- **Items table:** clicking an item with sub-items shows the **sub-items table**; clicking an item without sub-items (for example Passport copy, a single upload) opens its **dialog** directly.
- **Sub-item row:** opens its dialog: text (en/my title, description, guidance), kind, who, completion, required, "applies to", and the **papers** table.
- **Pencil** beside every stage, item and sub-item title opens its edit dialog: shown on hover and keyboard focus, always shown on touch widths. Clicking a row opens; the pencil edits.
- Items reorder within a stage; only Documents items (whole tasks) can move to another stage. Single-upload items (task and step share a title) are edited together in one dialog.

**Stages:** fixed. Their names and order are the journey's fixed list and the app's own text, not database rows, so they aren't edited here. Everything stored in the template rows is editable (tasks, steps, papers, and which stage a Documents item belongs to).

**Applies to (connections), shaped by the real application flow:**
- Set on **items**; **papers can narrow** it; sub-items follow their item. Stored in the existing `applicability` field: an item's setting is written onto its top-level steps on publish.
- Used mainly with **routes and visas**, where students' lists truly differ (GKS has no bank proof, D-4 needs no TOPIK, degree routes need transcripts and apostille, caregiver/E-7-M/root have their own steps; visa types change visa papers).
- **Universities and programs for exceptions only** (for example a design portfolio). A new `universityId` filter option covers all of a university's programs, including future ones; the admin's copy (area 05) understands it.
- **University details** (deadline, fee, guideline PDF, documents list from 17.4) are not template items: the generic step ("Submit the application form") shows the student's own university details from the catalog, in the student checklist (areas 05/06).
- The student's own situation (sponsor, existing TOPIK, passport type) is handled with optional papers or choice steps, not "applies to".

**Draft:** one `task_template_revisions` table (approved): the draft is the row with no revision; published rows are the history. Its SQL goes to security before 18.2's docs are approved (the earlier review was interrupted).

### Schema for area 18 (applied once, before 18.2's build; security-reviewed)

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE task_template_revisions (
  id bigserial PRIMARY KEY,
  revision integer,                 -- NULL = the draft; set on publish
  tree jsonb NOT NULL,              -- the whole master: tasks, steps, papers
  version integer NOT NULL DEFAULT 1,
  updated_by integer NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_by integer REFERENCES users(id),
  published_at timestamptz,
  CONSTRAINT task_template_revisions_published_together CHECK (
    (revision IS NULL AND published_by IS NULL AND published_at IS NULL)
    OR (revision IS NOT NULL AND published_at IS NOT NULL AND (published_by IS NOT NULL OR revision = 1))),
  CONSTRAINT task_template_revisions_revision_positive CHECK (revision >= 1),
  CONSTRAINT task_template_revisions_version_positive CHECK (version >= 1),
  CONSTRAINT task_template_revisions_tree_object CHECK (jsonb_typeof(tree) = 'object'),
  CONSTRAINT task_template_revisions_tree_size CHECK (octet_length(tree::text) <= 1048576)
);
CREATE UNIQUE INDEX task_template_revisions_one_draft ON task_template_revisions ((true)) WHERE revision IS NULL;
CREATE UNIQUE INDEX task_template_revisions_revision ON task_template_revisions (revision) WHERE revision IS NOT NULL;
CREATE FUNCTION task_template_revisions_published_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revision IS NOT NULL THEN
    RAISE EXCEPTION 'published template revision % is immutable', OLD.revision;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER task_template_revisions_published_immutable
  BEFORE UPDATE OR DELETE ON task_template_revisions
  FOR EACH ROW EXECUTE FUNCTION task_template_revisions_published_immutable();
COMMIT;
```

- Revision 1 is backfilled into the table right after (a separate reviewed INSERT built from the live tables: `revision = 1`, `published_at` = the master's `updated_at`, `published_by` NULL, shown as "Revision 1 · seeded"); `updated_by` is the applying super admin. Only revision 1 may have no publisher.
- Tested on local Postgres first (second draft fails; editing or deleting a published row fails; a mixed published state fails; a normal publish passes). The CHECKs and the trigger go into `meetta-v3/docs/database.md`'s SQL-only constraints.
- Server rules (all steps): every read and write checks the staff role from the session; `updated_by`/`published_by` come from the session; draft saves use `WHERE revision IS NULL AND version = $v` and bump `version` (`STALE_VERSION` otherwise); errors return codes, never Postgres messages; the server's zod schema for `tree` is strict (unknown keys rejected at every level, text lengths capped, `https://` URLs only, template fields only).

### 18.2 New layout, draft and text editing

- The master page becomes the aligned layout: Stage list → Items table → Sub-items table → dialog, selection in the URL (`?stage=&item=`), shown from the draft when one exists, otherwise from the live revision. 18.1's task and step pages are replaced (their URLs redirect to the matching `?stage=&item=`).
- **Start a draft:** "Edit" creates the draft from the live revision (if none exists). A "Draft · v<version> · edited by <name> on <date>" banner and **Discard draft** (confirm) show while it exists; the list's row gets a "Draft" badge.
- **Text editing:** pencils beside stage-less titles (items, sub-items) open a compact dialog: English and Myanmar side by side for title, description and guidance points (add, remove, reorder lines). Items without sub-items open their dialog on row click too. Single-upload items edit task and step text together.
- **Read-only when no draft:** the pencils show as "Edit" prompts that start the draft first.
- Server: draft read/create/discard, `saveText({ version, target, text })` (target = task or step key), the strict tree schema, `STALE_VERSION`.
- Acceptance: the layout shows real data (Documents → 6 items; TOPIK → its sub-items; Consultation → 3 items; Passport copy opens its dialog directly); starting, editing text and discarding a draft work; two staff saving the same version → the second gets `STALE_VERSION`; nothing in the live tables changes; ui and ux test signed in, both languages and themes, on the draft only (discard it afterwards).

### 18.3 Add, delete, reorder

- **Add item** in a stage (Documents: a new task with its first step; other stages: a new top-level step) with the five kinds, title en/my, who, required, and "Where is it used" (Applies to, 18.4's picker). Starts as a single step. **Add sub-item** under an item. Papers: add, rename, reorder, requirement, slots, minimum files, the two flags.
- **Delete** item, sub-item or paper (confirm; removes children). **Reorder** within a stage, item or step with up/down controls. No moving between stages.
- Protected items (`PROTECTED_KEYS` in `tree-schema.ts`, taken from revision 1) show a lock: key, kind and completion fixed; can't be deleted.
- Keys come from the English title (unique, never edited).
- Acceptance: add, delete and reorder at each level on the draft; protected items refuse deletion; a stale save is rejected; tested signed in.

### 18.4 Applies to

- A picker on items (and the Add dialog) and papers: conditions of route, visa, university and program (search with suggestions from the live catalog; picks existing entries only); empty = All students. The rule: all parts of a condition must match; any condition is enough; papers only narrow their item; a university covers all its programs. An item's conditions are written onto its top-level steps on publish; `universityId` is a new key inside `applicability`.
- Warnings in the draft: a paper narrowed to students its item excludes (it would never show); a retired program or inactive route.
- Acceptance: the worked example (Aung GKS / Su D-4 / Min D-2 Hongik Visual Design) gives the agreed result in a draft preview ("Show for a sample plan" on the master page, using the same selection function area 05 will use); tested signed in.

### 18.5 Publish and history

- **Publish** (side column): validates (every task has a step, no cycles, completion = children needs required children, upload papers need `minimumFiles ≥ max(1, slots)`, protected items intact, every Applies-to id exists and is active), lists problems linked to their item, shows a change summary, then in one transaction under the advisory lock `hashtext('meetta-task-template')`: writes the four live tables, bumps `task_template_master.revision` (`WHERE revision = $expected`), and turns the draft row into the new revision (`WHERE revision IS NULL AND version = $v`); either matching 0 rows rolls back as a conflict.
- **History card:** every revision (number, who or "seeded", when, change summary); open one read-only in the same layout; "Start a draft from this revision" (asks first if a draft exists).
- **Mobile (meetta-v3):** the seed script creates revision 1 only if missing and never compares or overwrites later revisions; the old "exact rerun or refuse" rule and the "refuse applicability" rule move to the admin publish.
- Acceptance: publishing a changed draft makes revision 2 in the live tables and the history; a draft that breaks a rule can't be published and lists why; two concurrent publishes → one conflicts; starting a draft from revision 1 and publishing it restores revision 1's content as revision 3; the mobile seed is a no-op after an admin publish; tested signed in (publish only a reviewed test change, then roll it back by starting from the previous revision).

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

Plan alignment 2026-12-01 (user's calls):

1. The admin shows the user's four levels: Stage → Item → Sub-item → dialog with papers; items without sub-items open their dialog directly; a hover/focus pencil beside every title opens its edit dialog; this layout replaces 18.1's drill-down pages from 18.2.
2. Stages are fixed (names and order are the journey's list and the app's text); everything in the template rows is editable; only Documents items move between stages.
3. "Applies to" lives on items (papers narrow it), mainly routes and visas, universities and programs for exceptions; university details come from the catalog into the student's steps.
4. The draft is one `task_template_revisions` table holding the draft and published revisions as JSON.
5. Area 18 is re-cut into 18.2 layout + draft + text, 18.3 structure, 18.4 applies to, 18.5 publish and history.
6. Database (checked live): steps link to tasks (`task_key`), papers link to steps (`step_key`), and `parent_step_key` makes a step a sub-step of another step in the same task (composite key; only University application uses it today). The master is the single row (`id = 1`) holding the live revision; tasks have no `master_id`, and none is added (user's call): one master, so the link carries no information. The only schema change in area 18 is the new `task_template_revisions` table (draft + history); the four live tables stay unchanged.

Area 18 grill (18.2–18.5) 2026-12-01:

1. New items and sub-items use five kinds: Information, Confirmation, Upload (with papers), Appointment, Milestone (user's call). The Add dialog asks where the item is used (Applies to: routes, universities, programs, with visas; empty = all students). A new item starts as a single step; sub-items are added only when an item needs several steps (user's call).
2. No moving items between stages; to move one, delete it and add it in the other stage (user's call).
3. History lists every published revision (number, who, when, change summary), opens any one read-only in the same layout, and offers "Start a draft from this revision" (asks first if a draft exists), so a bad publish can be rolled back by publishing again (user's call).
4. Applies-to rule (user confirmed with a worked example): all parts of one condition must match (route and visa and university/program, whichever are set); any one condition is enough; empty = all students; papers only narrow their item; a university covers all its programs, including future ones.
5. Lead's calls: one shared draft that any staff member can edit or discard (with a confirm); keys generated from the English title and never edited; protected items (keys used by app code or later areas, read from `meetta-v3/server/task-templates/` at build time) keep key, kind and completion and can't be deleted; deleting an item removes its sub-items and papers after a confirm; paper fields: title en/my, group, requirement, slots, minimum files, fresh-issue-date and reuse-earlier-evidence flags; publish validates (every task has a step, no cycles, completion = children needs required children, upload papers need enough files, protected items intact, every Applies-to id exists and is active), lists problems with links, and shows a change summary; the mobile seed becomes "create revision 1 only if missing" in 18.5 so it never fights an admin publish.
6. Students see template changes only after area 05 copies them and area 06 draws checklists from the copies; the mobile app shows built-in mock tasks until then.
7. 18.3 (user's calls): every current task and step (11 tasks, 46 steps) and the 5 visa papers the app branches on are protected (`PROTECTED_KEYS`): they can be renamed, reordered and have papers edited, but not deleted, and their key, kind and completion are fixed; staff delete only items they added. Sub-items expand inline under their item row instead of a separate table; the page gets a UX pass; the pencil icon bug is fixed. Lead's calls: new nodes start with no prerequisites and no applicability; new uploads get the standard upload config; adding a sub-item doesn't change the parent's completion (publish checks it); a node still referenced by another is refused for deletion; tree limits 40 tasks, 400 steps, 1000 papers, 800 KB.
8. 18.4: Applies-to as built (see history); Publish (18.5) refuses a draft where a locked item, a locked paper or a step another step depends on does not apply to all students (user's call).
9. 18.5 (user's calls): screens as the lead proposed: Publish on the Draft card opens a dialog with problems first (linked to their items; Publish disabled until none), then a change summary, then a confirm; the History card lists revisions (v1 "seeded"), opens one read-only in the same layout with "Start a draft from this revision". Agents test publish only on a throwaway local Postgres; on Neon they stop at the confirm, and the user's UAT does the first real publish. Built ponytail-small: the read-only view reuses the master page, the summary is a plain added/removed/changed list, and one validation function serves the dialog and the server.
10. 18.5 build (lead's calls): the "parent completes when sub-items are done" check is dropped (revision 1 breaks it and the app doesn't need it); the app's rule stays: a parent that completes from its sub-items needs a required sub-item. New keys never reuse a key from any published revision (`KEY_REUSED` is the backstop). Problem codes: `NO_STEPS`, `CYCLE`, `NO_REQUIRED_CHILDREN`, `TOO_FEW_FILES` (minimum files ≥ max(1, slots)), `PROTECTED_MISSING`, `PROTECTED_CHANGED`, `NOT_ALL_STUDENTS`, `MISSING_REFERENCE`, `BAD_APPLIES`, `KEY_REUSED`.
11. Area 18 UAT (user's call): English is required for every title, description and guidance line, and Myanmar is optional. An empty Myanmar shows the English text, in the admin and in the app. Publish no longer reports missing Myanmar (`MISSING_MYANMAR` removed).

## Links

- [Mobile 00 master task template](../../../meetta-v3/docs/features/00-task-templates.md) · [05 plan confirmation](05-plan-confirmation.md) · [06 checklist process view](06-checklist-process-view.md)
