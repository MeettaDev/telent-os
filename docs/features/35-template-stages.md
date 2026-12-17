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
| 35.3 | Admin | Add, rename, delete staff stages with an icon; drag stages into a new order (Consultation pinned); Publish guard until 35.5 |
| 35.4 | Mobile + admin | A task page in the app for every staff-added item, chosen by its kind (upload with papers and staff review, confirmation, information, appointment, milestone), in the existing stages; no SQL. Grill 2026-12-16. |
| 35.5 | Mobile + SQL | New stages and the stage order in the app; lifts the 35.3 guard. Own grill. Carry-ins from the 35.3 security review: mint staff stage keys that skip keys used in earlier revisions (as task keys skip `publishedKeys()`), and replace `stageSchema.parse` at the plan-confirmation copy (it throws instead of returning a code). |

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

**What this changes on real data today:** every built-in stage holds protected items, and Publish already requires protected items to apply to all students (`NOT_ALL_STUDENTS`). So built-in stages always read "All students" and are never hidden; the line and the hiding matter for staff-added stages (35.3/35.5). The rules are proven by unit tests.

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

**Icons (`StageIcon`, `STAGE_ICONS` in both `shared/checklist/status.ts`):** Iconly light drawings in both apps (user, 2026-12-17; the app's SVGs from `meetta-v3/scripts/export-tab-icons.mjs`, the same paths in the admin's `stage-icons.tsx`). The picker offers twelve: `chat` (Chat), `file-text` (Document), `edit-square` (Form), `briefcase` (Work), `house` (Home), `calendar`, `heart-handshake` (Heart), `wallet`, `image` (Photo), `location`, `two-users` (People), `plane` (Ticket). `book-open` (Bookmark) and `graduation-cap` (Star) stay valid for stored stages but aren't offered. Keys never change, so stored drafts, revisions and checklist snapshots stay valid. Built-in stages keep their own icons (Consultation and Documents Iconly; the other four the app's symbols, look-alikes in the admin).

**Screens:**
- Stage list: **Add stage** button under the list (draft starts first, like the pencil). Dialog reuses `AddNodeDialog`'s layout: Title (English required, Myanmar optional), Icon (a row of the twelve pickable icons as a radio group). New stage goes last.
- Staff stages show their icon, a pencil (rename and icon, same dialog) and Delete in a menu. Delete only when empty (button disabled with "Move its items out first").
- Drag stages by a grip handle to reorder; Consultation shows a lock, has no handle, and nothing drops above it. Up/down in the stage menu as the keyboard fallback.
- Read-only revisions show the order and names without handles.

**Server:** `addStage`, `updateStage`, `deleteStage`, `moveStage({ toIndex })`, all versioned like the other edits. Consultation stays index 0 (`CONSULTATION_FIRST`); delete of a non-empty or built-in stage → `STAGE_NOT_EMPTY` / `PROTECTED`; a title that repeats an existing key gets a suffixed key (`stage-language-course-2`), never refused; 13th stage → `TOO_MANY_STAGES`.

**Publish guard (`publish.ts`, one function for dialog and server):** until 35.5, a problem for each staff stage that holds items ("{stage}: new stages need the app update") and one if the built-in stages aren't in enum order ("Stage order: the app doesn't support a new order yet"). Empty staff stages publish (they hold no rows) and don't block urgent fixes. Publish stays disabled while any problem remains. `changeSummary` lists stage changes (added, renamed, deleted, moved).

**Copy:** `…stages.add` "Add stage", dialog "Add stage" / "Edit stage", "Title", "Icon", `…stages.delete` "Delete stage", `…stages.deleteBlocked` "Move its items out first", `…stages.locked` "Consultation is always first", errors above.

**Acceptance:**
- [ ] On the draft: add a "UAT 35" stage with an icon, rename it, add an item to it, drag the stage between Documents and Application, try to drag above Consultation (refused), delete the item and then the empty stage; Publish lists the guard problems while the stage holds items or the order differs; everything removed after.
- [ ] An existing revision (no `stages`) loads and publishes as before.
- [ ] Tests: each stage action, the guard, stale version, role check.

### 35.4 Task pages for staff-added items

Team: backend (meetta-v3), backend (telent-os), security, edge-cases, ux, ui.

**Scope:** every staff-added item (a task or step key outside `PROTECTED_KEYS`) opens a task page in the app, chosen by its kind, in whichever stage it sits (and in staff stages once 35.5 ships). The hand-built pages (Passport, Photo, Legalized papers, Application form, TOPIK, Bank balance, the stage screens) stay as they are. Today a staff-added row shows its title and tapping it does nothing (`checklistTaskHref` knows only built-in keys).

**What exists (checked 2026-12-16):** the student's send path is already generic: `server/evidence` accepts a submission for any step on the active checklist, and `SingleDocumentStepScreen` reads title, description and guidance from the step's content. Fixed lists that 35.4 opens to staff-added steps: the app's document page whitelist (`stepDocuments`), the student `confirm` action (four built-in steps), the admin review registry (`reviewDocuments`, `readableStepKeys`, the waiting counts' key lists), staff outcome recording (`recordStepOutcome`, three kinds) and the SQL `step_records_writer` trigger with its kind lists (`src/shared/steps/record-kinds.ts`, byte copy in meetta-v3).

**App page (meetta-v3), one route for any staff-added step:** a staff-added row opens it (a Documents item opens its task's step; an item with sub-items lists them and each opens its own page). Same frame as the single document page: title, status badge, description and guidance, then by kind:
- **Information:** the text only; no status, nothing to do. Information items are never required: Add and edit force Required off for them, and Publish refuses a required staff-added step with completion `none` (`REQUIRED_INFORMATION`; built-in required information steps such as `semester-check-in` have their own screens and stay as they are), so one can't hold a stage open.
- **Confirmation** (student): **Mark done**; the step completes. No undo by the student (staff can undo, below).
- **Upload:** the step's papers as a "What to send" list (titles from the template, required or optional; Publish refuses a staff-added upload step with no papers, `NO_PAPERS`; built-in uploads like `passport-copy:upload` keep their own screens), one shared set of files for the step (the attempt scope ties no file to a paper), **Send for review**; then Waiting for review / Changes requested (with the staff comment, send again) / Done. Reuses the evidence API and upload helpers; reviewed as one attempt (`reviewScope: "attempt"`, the config new upload items already get).
- **Appointment:** "Waiting for Meetta" until staff set it; then its date, time and place; Done once staff mark it.
- **Milestone:** "Waiting for {Meetta | the university | the embassy}" until staff mark it Done (with its date).
- Locked steps show the existing locked state; skipped tasks as today.

**App data (built, meetta-v3 GET checklist, additive):** each paper gains `title: { en, mm }`; a staff-added step gains `item: { completion, actor, appointment: { date, time, place } | null, doneOn: date | null }` (records read journey-wide by step key, in the same run scope as the admin and its stale check, so an appointment and a staff Done date survive a re-confirm; `doneOn` only while completed; never staff_note or the writer); `item` present means the generic page. Rows: Documents lists staff-added tasks in its row list (a single-step task takes its step's status for badge and group); Application, Visa, Arrival and Study list their staff-added steps under the stage's fixed content. Mark done is the existing step action `{ requestId, action: "confirm" }`, allowed on a staff-added confirmation step whose actor is the student.

**Admin (telent-os):**
- Student checklist page, on a staff-added step's row: **Set appointment** (date, time, place; appointment kind), **Mark done** (date, not after today in Yangon; appointment and milestone only: new items can have a non-student actor only as a milestone) and **Undo done** for any Done on a staff-added step (staff's or the student's Mark done); undo reopens the step and leaves items it already unlocked open (as the existing application-result reopen).
- Review: a sent staff-added upload opens in the existing review page (`/students/<id>/review/item-<stepKey>`, valid only for a staff-added upload step on the student's active checklist) (Approve / Ask to fix with a comment), and counts in the student's and the list's waiting-for-review numbers.
- Notifications and pushes follow the existing upload ones (staff bell on a send, student push on a decision).

**Server and SQL:** student Mark done writes `step_confirmed` on a staff-added confirmation step; staff write two new kinds, `item_appointment` (details: date, time, place) on staff-added appointment steps, and `item_done` on staff-added appointment and milestone steps (and, outcome `undone` only, on staff-added confirmation steps); Undo done is `item_done` with outcome `undone` and writes a newer record that reopens the step (records stay append-only); Done is `item_done` with outcome `done` and `{ doneOn }`; `item_appointment` changes no status. "Staff-added" in SQL means the step key is not in the protected list: a SQL copy of `PROTECTED_KEYS`' task and step keys, with a shared `protected-keys.ts` (byte copy in both repos) and a DB test that compares the SQL list with it. The `step_records_writer` trigger and `KIND_STEPS` allow these only on steps outside the protected list and of the matching kind. The exact SQL is drafted by backend, reviewed by security and approved by the user before building (one transaction: the `step_records_kind` CHECK widened to the 17 live kinds plus `item_appointment` and `item_done`, a superset every existing row passes; and the trigger function updated, with `item_appointment` refusing any outcome). Completion and roll-up use the existing status rules: `done` completes the step and settles with unlock; `undone` (only while the step is completed) reopens it, its `children` parent and its task (settle without unlock); nothing re-locks (no prerequisite can name a staff-added step) and `current_stage` never moves back (28.1). Set appointment only while the step isn't Done (Undo first), else `STEP_NOT_OPEN`; staff can't act on a locked step (`STEP_NOT_OPEN`). The app may show a later-stage row as locked while it is stored current; staff acting on it is intended.

**Stale and simultaneous:** every staff write on a staff-added step sends `expectedLatestId` taken over all kinds on that step (not per kind), else `STALE`; the student's Mark done keeps the existing `confirm` rule (`from: current` plus requestId replay), so a second tap or device gets `STEP_NOT_OPEN` and the page refetches and shows Done without an error toast. Uploads reuse the evidence rules (one waiting attempt, a send while submitted is refused, a review names its attempt). The app page reads records on the active checklist's step and shows Done only when the step's status is completed, so a record from an earlier checklist never shows as current. An appointment change is silent (no new push event; the upload events are reused as they are). Carry-over on re-confirm follows the step key (35.2); an appointment record carries, while a non-completed status starts fresh (05.1).

**Screens:** lead decides (decision 9): the app page reuses the single document page and the shared `DetailHeader` (`src/components/ui/detail-header.tsx`, meetta-v3 `13eeb06`); the admin actions are a row menu and small dialogs like the existing step dialogs.

**Test data:** records, reviews and uploads are append-only, so rows a run touches can't be deleted. The trigger, record and review rules are proven in rolled-back DB tests. The signed-in run uses an area 35 test student of its own (user): a spare UAT student with a confirmed plan that no active area reserves, or a new UAT Student 6 taken through the real plan flow; named 2026-12-16: UAT Student 4 (1868, `UAT_STUDENT_4_SESSION`), released by area 28. 1868 also carries area 28's permanent test data (stage Application, University application current, TOPIK and Bank balance completed with staff uploads and replaced sends, 14 skip events): leave it all as it is. Five "UAT 35" items (one per kind, `required: false`, keys `uat35-seed-<kind>`) are seeded straight into its checklist (Documents tasks, and steps in one open stage), no publish (user); they and their records stay as permanent, labelled test data. No re-confirm of that student until 35.4's UAT ends. Seeded 2026-12-16 on 1868's active checklist (revision 7), all `required: false`, status current: Documents tasks `uat35-seed-upload-item` (step `uat35-seed-upload`, papers `bank-letter` required and `id-copy` optional), `uat35-seed-confirm-item` (step `uat35-seed-confirm`), `uat35-seed-info-item` (step `uat35-seed-info`), with their `student_checklist_tasks` rows; steps `uat35-seed-appointment` (actor student) and `uat35-seed-milestone` (actor university) in `university-application`. Keys are unique across the checklist. UAT Student (13) and 1286 stay read-only.

**Acceptance:**
- [ ] App: each kind's page on student 13, English/Myanmar, light/dark, 375 and the iOS simulator; Mark done; upload, Ask to fix, send again, Approve; appointment shown after staff set it; Done and Undo done reflect.
- [ ] Admin: Set appointment, Mark done, Undo done on the student page; the upload in the review page and the waiting counts.
- [ ] After a re-confirm, a Done, an appointment and an approved upload on a staff-added step reappear.
- [ ] Publish refuses a required Information step and an upload with no papers.
- [ ] Refusals: a protected step can't take the new records (server and trigger); `done` on a confirmation step and any other outcome are refused; a student can't write staff kinds or touch another student's step; stale actions refused as today.
- [ ] Tests: the new actions with permission denial and wrong-account access; the trigger and both new kinds in a rolled-back DB test (allowed on a staff-added step, refused on a protected key, another task's step, a wrong kind or outcome); the SQL protected list equals `PROTECTED_KEYS` (DB test); the student `confirm` action refuses staff-added appointment and milestone steps and protected steps; the shared kinds and protected-keys files byte-identical.

### 35.5 Staff stages and the stage order in the app

Team: backend (meetta-v3), backend (telent-os), security, edge-cases, ux, ui. Lifts the 35.3 Publish guard.

**Scope (grill 2026-12-16):** staff reorder all stages (built-ins too; Consultation stays first) and add their own; a staff stage is a full stage (its required items hold the student there, like a built-in); a new order or stage reaches a student when their plan is confirmed again (as every template change); a staff stage's page in the app looks like the Documents stage.

**Data (SQL `meetta-v3/docs/sql/35.5-staff-stages.sql`, additive):**
- `tasks_template.stage_key`, `tasks.stage_key`, `student_journeys.current_stage_key`: text, NULL = built-in. A row's stage is `COALESCE(stage_key, stage::text)`. The enum `stage` / `current_stage` keeps the **host**, the nearest built-in at or before it in that checklist's order, so enum readers see a real stage.
- `student_checklists.stages` jsonb: the checklist's stage list `[{ key, title: {en, mm} | null, icon | null }]`, copied at confirm from the published revision's `tree.stages` (absent = the six in enum order, written as NULL). Every checklist today is NULL = unchanged.
- No other table, trigger or enum changes. Staff stage keys are `stage-<slug>`, at most 60 characters (the `staffStageKey` limit; notifications' `stageKey` allows 64); new keys skip every key used in earlier revisions (carry-in, as task keys skip `publishedKeys()`).

**Shared rules (`shared/checklist/status.ts`, byte copy):** stage keys become strings; `currentStageOf(tasks, skipped, order)`, `laterStage(a, b, order)` and `visibleStages(tasks, order)` take the checklist's order (default `JOURNEY_STAGES`). Every "never back" and "never before Visa" rule compares positions in that order. A new `hostOf(key, order)` gives the enum value to store.

**Admin (telent-os):**
- Publish: the 35.3 guard (`STAGE_ORDER`, "new stages need the app update") goes, with no order check in its place: stages move freely (user). Publish writes `tasks_template.stage` (host) and `stage_key`; the `stages` list and the copied `stage_key` come from the same locked revision (confirm and Publish share the template lock).
- Plan confirmation: copies `stage_key`, writes `student_checklists.stages`, sets `current_stage` / `current_stage_key` from the order (a confirm never moves it back, by position in the new order); `stageSchema.parse` at the copy returns a code instead of throwing (carry-in).
- Every `current_stage` writer goes through the order-aware rule, and every UPDATE sets `current_stage` and `current_stage_key` together (key NULL for a built-in): meetta-v3 `server/steps/unlock.ts` (`saveChecklist` / `updateStageSql`, used by `execute.ts`, `complete.ts`, `bank/reports.ts`; its loader `checklistTasksSql` also reads `stage_key` and the checklist's `stages`); telent-os `step-records.ts`, `evidence-review-actions.ts` (computes) / `evidence-review-tx.ts` (writes), `application-records.ts`, `long-term-skip.ts`, `long-term-entries.ts`, `long-term-uploads.ts` (`settleStep`), `topik-sessions.ts`, `plan-confirmation.ts` (both writes). A test fails on any `SET current_stage` without `current_stage_key`.
- Readers by enum or the fixed list become order-aware: `StudentsTable.tsx` (stage numbering), `ProgressSteps.tsx`, `JourneyStepper.tsx`, `student-detail.ts`, `students.ts` (stage column and filter: the six built-ins plus every staff stage key on active checklists, titled from the newest checklist that has it), `inbox-file-request-rules.ts` (compares effective keys). "Never before Visa" (`step-records.ts`) means the Visa stage's position in that checklist's order.
- Reads that sort by the enum (`ORDER BY t.stage`: meetta-v3 `unlock.ts:47`, `checklist/repository.ts:103`; telent-os `student-checklist.ts:179`, `inbox-file-request-sql.ts:111`) re-sort by the checklist's order in code.
- Student checklist and Sample plan follow the checklist's order and show staff stages with their title and icon; the students list's stage column and filter use the effective stage (staff stage title from that student's checklist).

**App (meetta-v3):**
- GET checklist adds `stages: [{ key, title | null, icon | null }]` (the snapshot or the default six), parsed with zod (only key, `title { en, mm }` and one of the `STAGE_ICONS` pass; never the raw jsonb; a bad snapshot falls back to the default six and logs, never a 500); `task.stage` and `currentStage` are the effective keys.
- Journey roadmap, stage overview, My route card and the active task card follow `stages` (35.1's hiding still applies). A staff stage shows its own title and its icon; its page is the Documents stage page (header card with icon and title, To do / Checking / Approved, Good to know), each item opening its 35.4 page.
- `stage` widens from `z.enum(stepIds)` to a string key with its order from `stages`: `build-checklist.ts` (:62, :134, :185), `types/checklist.ts` (:141), `utils/checklist.ts` (`stageState`, `rowStatus`), `journey-roadmap.tsx`, `checklist-stage-rows.tsx`, `visa-task-navigation.ts`, `application-task-screen.tsx`, `application-step-content.tsx`, `notification-target.ts` (`stageHref` for staff keys), `JourneyStepTaskView` (a staff stage branch). Built-in stage screens keep their content, in their new position.
- Rows show their own status in every stage: a stage after the current one doesn't lock its rows (with free order an open item can sit in a later stage).
- Notification targets store the effective stage key.
- Old app builds: the app isn't launched; dev builds update together, so no compatibility path.

**Rules:** Consultation is always first; every other stage, built-in or staff, moves freely (no order check: a student can sit in a stage whose items wait on a later stage, by the user's call). A required item in a staff stage holds the student there. The current stage is the first stage in the order with an open required task; with none, the last visible stage. A staff stage after Study is reached only once Study's required tasks are done (`study-career` is long-term), but its open items are actionable before that. A student never moves back at a confirm: compared by position in the new order, and a current stage the new order no longer has counts at its host's position. A staff stage inserted behind the student at a re-confirm doesn't pull them back; its rows stay actionable. Likewise a built-in stage moved earlier than the student's current stage shows as passed while its open items stay actionable. Study never completes (`study-career` is required with completion none), so once everything before it is done the student's current stage is Study, and any stage placed after Study (a staff stage, or Arrival moved after Study) never becomes current: its items are still actionable by their own status. Stage screens (Application, Visa, Study) lock by their tasks' own status, never by stage position. Hiding of empty stages (35.1) applies to staff stages too. Skips (28.1) cover only `topik` and `bank-balance`, which can't leave their stage, so no skipped task sits in a staff stage. Nothing changes for a student until their plan is confirmed again. Stage keys at confirm are validated with zod (unique, pattern, all six built-ins present, every task's stage in the list); a bad tree returns a code.

**Test data:** no publish to Neon (area 18.5 rule): Publish is tested on a throwaway local Postgres; confirm, the current-stage rules and "a required staff-stage item holds the student" in rolled-back DB tests (1868 sits in Application, so signed in the staff stage shows as passed). Signed in, after the 35.4 checks: UAT Student 4 (1868) gets the `stages` snapshot `[{"key":"consultation","title":null,"icon":null},{"key":"documents","title":null,"icon":null},{"key":"stage-uat-35","title":{"en":"UAT 35 stage","mm":""},"icon":"book-open"},{"key":"application","title":null,"icon":null},{"key":"visa","title":null,"icon":null},{"key":"study","title":null,"icon":null},{"key":"arrival","title":null,"icon":null}]` (Study and Arrival swapped, both locked), and `uat35-seed-confirm-item` and `uat35-seed-info-item` get `stage_key = 'stage-uat-35'` (their `stage` stays `documents`, the host). After UAT the snapshot goes back to NULL and the two `stage_key`s to NULL. 1868 keeps area 28's data; no re-confirm. Seeded 2026-12-16 (snapshot set on 1868's active checklist; `stage_key` set on those two tasks; the journey stays at Application, key NULL).

**Acceptance:**
- [ ] SQL applied; `\d` shows the four columns and checks; every existing row NULL.
- [ ] Publish: a reordered draft (built-ins moved) and a staff stage with items publish (local Postgres); new stage keys skip earlier revisions' keys.
- [ ] Students with a NULL snapshot (everyone today) look and act exactly as before.
- [ ] After every writer runs, `current_stage` and `current_stage_key` agree; a staff stage after Study behaves as the Rules say; a re-confirm that drops the student's current staff stage keeps them at its host's position.
- [ ] An empty staff stage is hidden in the app and on the admin student page.
- [ ] Confirm (rolled back): the checklist gets `stages`, tasks get `stage_key` and the host; current stage follows the order and never moves back.
- [ ] A required item in a staff stage holds the student there; completing it moves them to the next stage in the order (app and admin writers).
- [ ] App, signed in on 1868: the roadmap shows "UAT 35 stage" with its icon between Documents and Application; its page lists the two items like Documents; English and Myanmar, light and dark, 375.
- [ ] Admin: the student checklist, the student page stepper and the students list (column, numbering, filter) show the staff stage and the order; the master template no longer shows the guard problems.
- [ ] The student's own step action (meetta-v3 `unlock.ts`) moves the current stage by the checklist's order and writes both columns.
- [ ] Tests: the order-aware rules with a reordered list and a staff stage; a `stages` snapshot with an extra key is trimmed by the GET checklist parse; `hostOf`; key minting; a guard test for `SET current_stage` without the key; both shared files byte-identical.

## Rules

- 35.1–35.3 live in the draft's `tree` JSON; 35.5 adds the stage columns (`stage_key`, `current_stage_key`, `student_checklists.stages`). A task's stage is `COALESCE(stage_key, stage)`; the enum keeps the nearest built-in at or before it.
- Every edit is versioned (`STALE_VERSION`), role-checked from the session, and returns codes only (area 18 server rules).
- Built-in stage names stay the app's text; staff rename only their own stages.

## States and races

| Thing | State | Staff can |
|---|---|---|
| Built-in stage | Consultation | Nothing (pinned first, no rename, no delete) |
| Built-in stage | Other five | Drag to reorder (moves freely since 35.5) |
| Staff stage | Empty | Rename, change icon, drag, delete |
| Staff stage | Has items | Rename, change icon, drag; delete disabled |
| Item | Protected | Reorder within its stage, edit as today |
| Item | Staff-added | Reorder, drag or "Move to stage…" to any stage |

Example: staff add "Language course" with the book icon, drag it between Documents and Application, and move their own "Korean class" item into it. Since 35.5 it publishes as is, and a student gets the new stage at their next re-confirm.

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
7. 35.3 is template only, with a Publish guard; 35.5 does the mobile side and the SQL and lifts the guard (user; was 35.4 until the 2026-12-16 split).
8. Built-in HTML5 drag, no new library; "Move to stage…" and up/down arrows for keyboard and touch (user).
9. Screens: lead decides, matching the existing screens (user).
10. Edge-cases docs review (2026-12-15, 6 blocking + 9 non-blocking, all folded in): carry-over by step key; Applies-to kept across Documents; Consultation no move target; items with sub-items don't cross Documents; staff stages store each item as a task; `visibleStages(null)`; the guard covers only stages with items and the built-in order.
11. Lead's calls (user asked the lead to decide what it can): the "used in" text; Sample plan numbering as the student sees it and collapsed sub-items; moved items keep everything and go to the end; a staff stage deletes only when empty; staff stage keys from the English title; built-in names stay app text; eight icons; max 12 stages; no live publish by agents, mobile hiding tested with unit tests and a rolled-back DB test, students 13 and 1286 read-only.
12. 35.4 / 35.5 split (user, 2026-12-16): task pages for staff-added items first (35.4), new stages in the app with the stage SQL after (35.5, lifts the guard).
13. Staff-added items open a task page chosen by their kind, like the existing task pages: uploads with review, confirmation, and so on (user).
14. Appointment and Milestone items: staff set an appointment's date, time and place (the student sees them), then mark Done; a Milestone is marked Done with a date; staff can undo a Done they set (user).
15. 35.4 test data: seed UAT 35 items into one test student's checklist, no publish (user). Lead: student 13, the only one with a mobile web sign-in.
16. Lead's calls: uploads reviewed as one attempt (the config new uploads already get); student Mark done has no undo, staff can undo any Done on a staff-added step (also a student's); existing notifications reused, appointment changes silent; screens reuse the single document page; "staff-added" in SQL = key not in a SQL copy of `PROTECTED_KEYS` with a sync test.
17. Edge-cases docs review of 35.4 (2026-12-16, 4 blocking + 9 non-blocking, all folded in): information items never required (`REQUIRED_INFORMATION`); uploads need papers (`NO_PAPERS`); Done/Undo record model and stale check across kinds; test data permanent on the area's own test student (user's call); notification deep links and the kind-based student confirm rule named in the file lists.
18. Security SQL review (2026-12-16): the function logic holds; the `step_records_kind` CHECK must widen (blocking, folded in); `item_appointment` refuses any outcome; the optional trigger limit on student `step_confirmed` stays out (the server and its tests hold that rule).
19. 35.5 grill (user, 2026-12-16): staff reorder all stages, built-ins included (Consultation stays first), freely and with no order check, after being told the built-ins wait on each other (a student can sit in a stage whose items wait on a later one); a new order or stage reaches a student at re-confirm; a staff stage page looks like Documents.
20. Lead's calls for 35.5: a staff stage is a full stage (its required items hold the student); the stage list is copied onto each checklist (old plans keep their order; the test student is seeded without a Neon publish); additive columns with the enum kept as the host stage.
21. Security SQL review of 35.5 (2026-12-16): additive and safe on live rows, no database function, view or permission reads the stage columns; folded in: the meetta-v3 `unlock.ts` writer added (blocking), keys at most 60 characters, `stages` parsed with zod, enum-sorted reads re-sorted, a rollback block.
22. Edge-cases docs review of 35.5 (2026-12-16, 4 blocking + 8 non-blocking, all folded in): every `current_stage` writer and enum reader listed by file, both columns written together; free order asked again (user: free, no check); current stage with nothing open = last visible stage, removed stage counts at its host, rows show their own status in any stage; zod on `stages` at write and read; exact 1868 seed JSON; notification targets store the effective key; no compatibility path for old app builds (not launched).
23. Edge-cases code review of 35.5 (2026-12-16, 1 blocking + 6 non-blocking): the Application, Visa and Study screens locked by stage position (blocking; now by task status); doc lines for a stage after Study never becoming current and an earlier-moved stage showing as passed; small server fixes (unknown stages sort last, a required `currentStageKey`, the checklist id in the fail-closed log).

## Test data

No signed-in writes outside the draft. Each step's teammates edit the shared draft only on items and stages they add, named "UAT 35 …", and remove them before they finish; the lead discards nothing it didn't create (another session's draft may be open). Read-only: UAT Student (13), UAT Student 2 (1286).

## Base commits

telent-os `d186f5c`, meetta-v3 `af27f79` (dev, 2026-12-15).
