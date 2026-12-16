# 35 — Template stages (admin)

Platform: Admin (`telent-os`) and Mobile · Other side: [mobile 35](../../../meetta-v3/docs/features/35-template-stages.md) · Builds on [18 task templates](18-task-templates.md).

## Goal

Staff see where each stage of the master task template is used, move the items they added between stages, and add their own stages and set the stage order by dragging. A student never sees a stage that has nothing for their plan.

## Current state

- Stages are the `journey_stage` enum (consultation, documents, application, visa, arrival, study); their order is the enum's. The page lists all six from `TemplatePage.stages` (`src/features/task-templates/schemas.ts`).
- Live revision 7 (checked read-only 2026-12-15): 11 tasks, 46 steps, all in `PROTECTED_KEYS`, none with Applies-to. One draft is open. 9 students have checklists.
- Items reorder with up/down arrows (`moveNode`, `src/lib/server/task-template-edits.ts`); there is no move between stages (area 18, decision 2).
- The Sample plan sheet (`SamplePlanCard.tsx`) lists stages by name with items and sub-items flat.
- The student checklist page (`StudentChecklistView.tsx`) lists all six stages in its stage nav.
- Neither repo has a drag-and-drop library.

## Steps

| Step | Platform | Scope |
|---|---|---|
| 35.1 | Admin + mobile | Stage "used in" line; Sample plan numbered and expandable; empty stages hidden for the student (both apps) |
| 35.2 | Admin | Drag items: reorder within a stage, and staff-added items to another stage |
| 35.3 | Admin | Add, rename, delete staff stages with an icon; drag stages into a new order (Consultation pinned); Publish guard until 35.4 |
| 35.4 | Mobile + SQL | New stages and the stage order in the app; lifts the 35.3 guard. Own grill. Carry-ins from the 35.3 security review: mint staff stage keys that skip keys used in earlier revisions (as task keys skip `publishedKeys()`), and replace `stageSchema.parse` at the plan-confirmation copy (it throws instead of returning a code). |

### 35.1 Used in, Sample plan, hide empty stages

Team: ux, ui, edge-cases, short security check; backend (meetta-v3) for the shared helper.

**Admin, master page stage list (`MasterTemplateView.tsx`):** under each stage name, a one-line muted "used in" summary worked out from the stage's items (decision 1). Rule (in `select.ts`, beside `itemApplicability`): `stageApplicability(items)` = `itemApplicability` over every item's applies. Text:
- any item applies to everyone → "All students"
- otherwise the names, joined with " · ", routes first, then visas, universities, programs, the way `AppliesTo.tsx` already names them; more than two names → "Route A · D-4 +3"
- no items → "No items"

**Admin, Sample plan sheet (`SamplePlanCard.tsx`, `PreviewSheet`):** stages with nothing for the plan don't show; the rest are numbered 1, 2, 3… in order (the student's numbering). An item with sub-items shows a chevron and "{count} steps"; it starts collapsed and expands on click (button with `aria-expanded`).

**Admin, student checklist page (`StudentChecklistView.tsx`):** the stage nav lists only stages that have tasks in that checklist (the page already opens the first stage with tasks).

**Mobile:** see [mobile 35.1](../../../meetta-v3/docs/features/35-template-stages.md).

**Admin, student checklist page (more):** an explicit `?stage=` naming a hidden stage falls back to the first stage with tasks; the nav number uses the visible index.

**Shared rule:** `visibleStages(tasks | null)` in `shared/checklist/status.ts` (meetta-v3 owns it; the byte-identical copy in `src/shared/checklist/status.ts` follows, checked by `src/lib/server/shared-sync.test.ts`): `null` = no checklist yet (callers pass null when `checklistId == null`) → all stages; otherwise Consultation always, plus every stage with at least one task, in journey order. A skipped task (28.1) still counts.

**What this changes on real data today:** every built-in stage holds protected items, and Publish already requires protected items to apply to all students (`NOT_ALL_STUDENTS`). So built-in stages always read "All students" and are never hidden; the line and the hiding matter for staff-added stages (35.3/35.4). The rules are proven by unit tests.

**Copy (en; my by ux, flagged for the native review):** `taskTemplates.master.stages.usedAll` "All students", `…usedNone` "No items", `…usedMore` "+{count}"; `taskTemplates.applies.preview.steps` "{count} steps".

**Acceptance:**
- [ ] Each stage shows "All students" on live data today, and still does after narrowing one "UAT 35" item on the draft (removed after); the changing line is covered by unit tests.
- [ ] Sample plan: numbers run 1… with no gaps; TOPIK and the Application items with sub-items (application-introduction, application-submit, acceptance-tuition) expand and collapse; keyboard works; a stage with nothing for the plan is gone (unit test).
- [ ] Student 13 and 1286 (read-only): admin checklist page and mobile roadmap unchanged (every stage has tasks).
- [ ] Unit tests: `stageApplicability`, `visibleStages` (empty stage hidden, consultation kept, `null` → all, `[]` with a checklist → consultation only, skipped task counts).
- [ ] ui and ux signed in: both languages, both themes, desktop, 1280 and 375 px.

### 35.2 Drag items

Team: backend, security, edge-cases, ux, ui.

**Library:** none. Built-in HTML5 drag (decision 8). The up/down arrows stay, and the row menu gets **Move to stage…** (a submenu of the other stages) for keyboard and touch.

**Dragging (`StageItems.tsx`):** a grip handle on each item row (shown on hover and focus, always at touch widths, hidden read-only and when the row can't move). Drag within the stage → drop between rows to reorder. Drag a staff-added item onto another stage in the stage list → it goes to the end of that stage. Consultation is never a target (its rows are completed at copy, `plan-confirmation.ts` copyRows): no drop zone, not in the submenu. Protected items (`isProtected`) show no handle for stage moves and no "Move to stage…"; they still reorder within their stage. Sub-items reorder within their item by drag as well. While a drop saves, the row shows the busy state; a failed save puts it back and toasts.

**Server (`task-template-edits.ts`, `actions.ts`, `tree-schema.ts`):**
- `moveNode` gains `{ toIndex }` beside `direction` (drop position in the same parent).
- New `moveToStage({ version, target, stage })`. Protected is checked on the item itself (its key, its child steps and their papers, as `locked()`), never on the stage task that holds it (`visa-application` is protected; staff items in it are not). Refused for a sub-item and for Consultation (`CANT_MOVE`).
- Storage follows the stage (`taskPerItem(stage)`: Documents and staff stages store each item as its own task; the other built-ins hold one task with items as top-level steps):
  - **Between the two storage kinds (either direction):** only a single item (no sub-items) crosses; an item with sub-items moves only to a stage of the same kind (edge-cases code review 2026-12-15, N1).
  - **task-per-item → step stage:** only a single item (no sub-items) crosses; one with sub-items → `CANT_MOVE`. Its one step becomes a top-level step of the target task; the vanished task key is refused with `REFERENCED` if any prerequisite names it.
  - **step stage → task-per-item:** a new task key is minted from the step key; the step (and its child steps) become the task's steps; the item step is `sortOrder` 0, children 1…n.
  - **between two step stages or two task-per-item stages:** the step and its children change task, or the task changes stage; keys unchanged.
  - Applies-to never changes: into a task-per-item stage, the item's applicability is copied onto every step that becomes top-level; out of one, the item step gets `itemApplicability(topLevel(task))`.
  - The item goes to the end (`nextOrder`); its sub-items are renumbered 0…n−1 under it.
  - `moveToStage` returns `CANT_MOVE` itself and never relies on the tree schema's `INVALID`.
- **Student progress (area 05, `plan-confirmation.ts` copyRows):** carry-over on re-confirm matches a step by step key alone when its task key changed (step keys are unique across the master), so a moved item keeps its status, attempts and files.
- **Change summary (`publish.ts` changeSummary):** a moved item shows "Moved to {stage}", not removed + added.
- Errors: `STALE_VERSION`, `NO_DRAFT`, `NOT_FOUND`, `PROTECTED`, `CANT_MOVE`, `REFERENCED`, `UNKNOWN_STAGE`, `INVALID`, `LAST_ITEM`.

**Copy:** `…row.moveToStage` "Move to stage…", `…toast.movedToStage` "Moved to {stage}", `…errors.CANT_MOVE` "This item can't move to that stage.", `…errors.CANT_MOVE_SUBITEMS` hint under the menu item when disabled "Items with sub-items can't leave Documents", `…summary.moved` "Moved to {stage}", drag handle label "Drag {title}".

**Acceptance:**
- [ ] On the draft: reorder by drag at both levels; add a "UAT 35" item in Documents, drag it to Visa and back; one narrowed to a route with a sub-item moves Visa ↔ Arrival with its "used in" line unchanged and is refused across Documents; protected items can't leave their stage (UI and server); Consultation is no target; a stale move gets `STALE_VERSION`; remove the test items after.
- [ ] Publish of a moved item passes on a throwaway local Postgres (no Neon publish, area 18.5 rule).
- [ ] Tests: `moveToStage` both directions (applicability, sort order, keys), protected refusal on the item not the container, sub-items across Documents refused, Consultation refused, `REFERENCED`, stale version, role check; a `copyRows` test where a completed step moves between tasks and keeps its status and attempts; `changeSummary` shows "Moved to".

### 35.3 Staff stages and stage order

Team: backend, security, edge-cases, ux, ui.

**Tree (`tree-schema.ts`):** `templateTreeSchema` gains optional `stages: { key, custom: { title: Localized, icon: StageIcon } | null }[]`. Absent = the six built-ins in enum order (every existing draft and revision stays valid). `task.stage` becomes any key in that list. Keys of staff stages come from the English title (`stage-<slug>`, never edited). Max 12 stages. Refinements: the six built-ins always present with `custom: null`; every `stage-*` has `custom`; keys unique; Consultation at index 0; every `task.stage` in the list.

**Storage of a staff stage:** like Documents, each item is its own task; an empty stage has no tasks. Every `stage === "documents"` check becomes `taskPerItem(stage)` (`isSingleItem`, `findNode`, addItem, addSubItem, deleteNode, setApplies, the page builder's `buildStages`, `changeSummary`). `buildStages` follows the tree's stage list (not `stageSchema.options`), `addItemInputSchema.stage` and `TemplatePage.stages` accept tree keys, and `l.stage()` shows a staff stage's own title.

**Icons (`StageIcon`):** eight lucide names, shared with mobile in 35.4: `book-open`, `briefcase`, `graduation-cap`, `plane`, `house`, `file-text`, `calendar`, `heart-handshake`.

**Screens:**
- Stage list: **Add stage** button under the list (draft starts first, like the pencil). Dialog reuses `AddNodeDialog`'s layout: Title (English required, Myanmar optional), Icon (a row of the eight icons as a radio group). New stage goes last.
- Staff stages show their icon, a pencil (rename and icon, same dialog) and Delete in a menu. Delete only when empty (button disabled with "Move its items out first").
- Drag stages by a grip handle to reorder; Consultation shows a lock, has no handle, and nothing drops above it. Up/down in the stage menu as the keyboard fallback.
- Read-only revisions show the order and names without handles.

**Server:** `addStage`, `updateStage`, `deleteStage`, `moveStage({ toIndex })`, all versioned like the other edits. Consultation stays index 0 (`CONSULTATION_FIRST`); delete of a non-empty or built-in stage → `STAGE_NOT_EMPTY` / `PROTECTED`; a title that repeats an existing key gets a suffixed key (`stage-language-course-2`), never refused; 13th stage → `TOO_MANY_STAGES`.

**Publish guard (`publish.ts`, one function for dialog and server):** until 35.4, a problem for each staff stage that holds items ("{stage}: new stages need the app update") and one if the built-in stages aren't in enum order ("Stage order: the app doesn't support a new order yet"). Empty staff stages publish (they hold no rows) and don't block urgent fixes. Publish stays disabled while any problem remains. `changeSummary` lists stage changes (added, renamed, deleted, moved).

**Copy:** `…stages.add` "Add stage", dialog "Add stage" / "Edit stage", "Title", "Icon", `…stages.delete` "Delete stage", `…stages.deleteBlocked` "Move its items out first", `…stages.locked` "Consultation is always first", errors above.

**Acceptance:**
- [ ] On the draft: add a "UAT 35" stage with an icon, rename it, add an item to it, drag the stage between Documents and Application, try to drag above Consultation (refused), delete the item and then the empty stage; Publish lists the guard problems while the stage holds items or the order differs; everything removed after.
- [ ] An existing revision (no `stages`) loads and publishes as before.
- [ ] Tests: each stage action, the guard, stale version, role check.

## Rules

- Everything in 35.1–35.3 lives in the draft's `tree` JSON; no SQL. The live tables never hold a stage the app doesn't know (the 35.3 guard).
- Every edit is versioned (`STALE_VERSION`), role-checked from the session, and returns codes only (area 18 server rules).
- Built-in stage names stay the app's text; staff rename only their own stages.

## States and races

| Thing | State | Staff can |
|---|---|---|
| Built-in stage | Consultation | Nothing (pinned first, no rename, no delete) |
| Built-in stage | Other five | Drag to reorder (blocked at Publish until 35.4) |
| Staff stage | Empty | Rename, change icon, drag, delete |
| Staff stage | Has items | Rename, change icon, drag; delete disabled |
| Item | Protected | Reorder within its stage, edit as today |
| Item | Staff-added | Reorder, drag or "Move to stage…" to any stage |

Example: staff add "Language course" with the book icon, drag it between Documents and Application, and move their own "Korean class" item into it. Publish lists one problem ("Language course: new stages need the app update") until 35.4 ships or the item moves out; the built-ins' order is unchanged.

- **Stale page or two staff at once:** every drop sends the draft version, checked first; the second gets `STALE_VERSION`, the row snaps back, the toast says the draft changed, and the page refetches (as area 18). This covers a stage deleted while someone drops into it and an item moved into a stage someone deletes.
- **Discard or Publish during a drag:** `NO_DRAFT`; toast "The draft was discarded or published", refetch.
- **Row deleted on a stale page:** `NOT_FOUND` (after a version match), refetch.
- **Double drop from one tab:** one move in flight; handles are disabled while busy.
- **Undo:** move it back; a deleted stage is gone from the draft (Discard draft undoes everything).
- **Drop that fails:** the row returns to where it was; nothing half-saved (one tree write per action).

## Decisions from grilling (2026-12-15)

1. A stage's "used in" is worked out from its items' Applies-to; stages have no Applies-to of their own (user).
2. A stage with nothing for a student's plan is hidden everywhere: mobile roadmap and the admin student page; Consultation always shows; before the plan is confirmed all stages show (user).
3. Only staff-added items move between stages; protected items keep their stage (user). Overturns area 18 decision 2 for staff-added items.
4. Every stage can be dragged into any order (user), except 5.
5. Consultation is pinned first (user).
6. Staff stages get an icon picker; built for the template first (user).
7. 35.3 is template only, with a Publish guard; 35.4 does the mobile side and the SQL and lifts the guard (user).
8. Built-in HTML5 drag, no new library; "Move to stage…" and up/down arrows for keyboard and touch (user).
9. Screens: lead decides, matching the existing screens (user).
10. Edge-cases docs review (2026-12-15, 6 blocking + 9 non-blocking, all folded in): carry-over by step key; Applies-to kept across Documents; Consultation no move target; items with sub-items don't cross Documents; staff stages store each item as a task; `visibleStages(null)`; the guard covers only stages with items and the built-in order.
11. Lead's calls (user asked the lead to decide what it can): the "used in" text; Sample plan numbering as the student sees it and collapsed sub-items; moved items keep everything and go to the end; a staff stage deletes only when empty; staff stage keys from the English title; built-in names stay app text; eight icons; max 12 stages; no live publish by agents, mobile hiding tested with unit tests and a rolled-back DB test, students 13 and 1286 read-only.

## Test data

No signed-in writes outside the draft. Each step's teammates edit the shared draft only on items and stages they add, named "UAT 35 …", and remove them before they finish; the lead discards nothing it didn't create (another session's draft may be open). Read-only: UAT Student (13), UAT Student 2 (1286).

## Base commits

telent-os `d186f5c`, meetta-v3 `af27f79` (dev, 2026-12-15).
