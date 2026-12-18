# 38 Stage steps (admin)

## Goal

On a student's page, the Visa, Arrival, Study & career and staff-added stages show every step the student has to do, the way University application does: one numbered steps card at the top of the stage, each step with its detail lines and its buttons on the right, including **Remind** on the student's open step (user's ask 2026-12-17: "show all the steps that student have to do and let admin upload like documents steps and also have remind button"; "make it work like its former stages"). Mobile side: [meetta-v3 38](../../../meetta-v3/docs/features/38-stage-steps.md) (no app code).

## Current state (2026-12-17, telent-os `8f96553`)

- `StudentDetailView.tsx` stage slot, in order: `ApplicationSteps` (application only), `StageTasksCard` (task rows), `LongTermGoalsCard`, `VisaCard` (visa), `ArrivalCard` (arrival and study).
- University application (10.2): `ApplicationSteps` + `ApplicationRow`: an `<ol>` of numbered steps (green check done, blue number current, grey later), title, detail lines, small outline buttons on the right (`ActionButton`), at the top of the stage.
- Visa (11.2, 36.2–36.4): `VisaCard` + `visa-card-rows.ts`: rows Visa notice and Embassy date, TB test, Visa papers, Hand in at the Embassy, Visa result; a badge on the right; full-width buttons (View, View receipt, Add or Change embassy details, Send for student, Finish papers for student, Choose hospital for student, Record or Change result). Sits under Long-term goals, unnumbered.
- Arrival (12.1, 36.2, 36.4): `ArrivalCard` + `arrival-card-rows.ts`: Flight ticket, Flight details, Before you fly, Arrived, Dorm + school, ARC; same row style and place. Shown on the arrival and study stages.
- Study & career and staff-added stages (35.5): no steps card; only `StageTasksCard` rows. Staff-added items' actions live in the checklist page (`ItemRowActions`: Set appointment, Mark done, Mark done for student, Undo done, Open review).
- Remind (27.2): one pill per task on `StageTasksCard` rows, only on a To do task with no attempt (`canRemind`); the reminder names the task; `target.stepKey` = the first open step.

## Steps

| Step | Repos | What |
|---|---|---|
| 38.1 | telent-os (docs in both) | Every stage but Consultation gets a checklist-driven numbered steps card at the top (Visa and Arrival cards restyled and moved; University application driven by the checklist; new card for Documents, Study & career and staff stages); Remind per open student step, the task-row Remind removed |

Reserved test student: **UAT Student 4** (1868), temporary seed (user's call, Q6): the lead opens its Visa task, then its Arrival task, for the build and UAT, notes every row, and restores them after UAT. Its area 35 `uat35-seed-*` items stay untouched. Read-only looks at the done states: UAT Student (13).

### 38.1 Stage steps cards and Remind per step

**Status:** grill done 2026-12-17 (7 questions). Docs review 2026-12-17: security 2 blocking + 4, edge-cases 4 blocking + 9, all folded in. Base commits: telent-os `8f96553`, meetta-v3 `704b166`. No SQL.

#### Decisions

- Q1–Q5 (user): the steps show on the Overview, in a steps card above the task card (Q4's "expand open tasks" fell away with Q5).
- Q2 (user): **Remind on each open step that is the student's turn**; the message names the step; on these stages the task-row Remind moves to the step rows. Documents and University application keep the task-row Remind (unchanged).
- Q3 (user): each step row reuses the dialogs staff already have for that step (36.1–36.4, 11.2, 12.1); nothing is taken away.
- Q6 (user): temporary seed on UAT Student 4, restored after UAT. Its step reminders stay (notifications can't be deleted; 1868 is permanent area 19 notification test data).
- Q7 (user, after seeing the screens): the existing Visa and Arrival cards are **restyled** in the University application style and **moved to the top** (no second card; no step shown twice). Study & career and staff-added stages get a new card in the same style.
- User (build go, 2026-12-17): "visa only shows one visa, it should show multiple steps of that visa, and also based on its types in the task template". So every steps card is **driven by the student's checklist** (copied from the task template): it lists every top-level step of the stage's tasks in checklist order, whatever the visa type's template holds. A step with a known built-in key keeps its rich row (Visa: `visa-number`, `tb-test`, `visa-papers`, `embassy-submit`, `visa-result`; Arrival: `book-flight`, `before-flight`, `confirm-arrival`, `school-check-in`, `alien-registration`) with its detail lines and buttons; **any other step gets a row by its template kind**: status line and due date; `upload` → Open review (attempt, or `uploadable` open step, as `ItemRowActions`) and, on a staff-added step, the ⋯ menu; `confirmation`, `appointment`, `external_milestone` staff-added → the ⋯ menu; `information` → no buttons; plus Remind where `canRemindStep` allows. A known key missing from a student's checklist is simply not shown.
- User (during the build, 2026-12-17): "there are five steps in the visa but it only has one in the student details; based on the routes and program and university, student's steps can be different … show all the steps of visa and others like documents and university application". So the area widens to **Documents** and **University application**: every stage except Consultation shows a checklist-driven steps card at the top (Consultation keeps `ConsultationSteps`). Documents gets `StageStepsCard` (each task's steps under its title, rows by kind; known review steps keep their Open review / Upload for student per 36.1). University application keeps `ApplicationSteps` and its rich rows for the known steps, now driven by the checklist: any other step gets the generic kind row. Lead: Remind moves to the step rows in **every** stage; the task-row Remind pill goes away everywhere (one place to remind, same rule).
- **Q8 (user, after seeing the first build, 2026-12-17): one numbered card per stage, one level deep.** It replaces both the flattened Documents steps card and the second task card. Rule: count the stage's **built-in** tasks (not staff-added items).
  - **One built-in task** (University application, Visa, Arrival, Study & career): the card lists that task's top-level steps, rich rows for known keys and kind rows for the rest. The stage's staff-added items follow, numbering on.
  - **Several built-in tasks** (Documents, any stage with more than one), or **none** (a staff stage): the card lists the **tasks**, numbered in checklist order, in the same `StepRow` look.
    - A task with one top-level step (Passport copy, Photo, Application form, a staff item) is one row with its buttons: today's `actionsFor` pills (Open review, View, Skip, Undo skip), the staff item ⋯ menu, Remind on that step.
    - A task with several steps (Legalized papers, TOPIK, Bank balance) shows "{done} of {total} done" and links to its sub-steps on the checklist page (`/students/{id}/checklist?stage=…&task=…`, today's row link). Remind targets its first remindable step, and the dialog names that step.
  - `StageTasksCard` is no longer shown on any stage. The To do, Checking, Long-term and Done group headings go; each row's badge shows its state.
  - `LongTermGoalsCard` stays below the card on Documents, as today. Consultation is unchanged.
- **Columns (user, before the commit, 2026-12-17): every stage card keeps the old task card's columns and lines.** Each row reads: the number circle, title and lines, then **App shows** (the status badge, plus the skip badge), **Whose turn** (Meetta or Student), **Due** (Yangon day or "—"), and the buttons. The column header names the first column "Document" on a task list (Documents, staff stages) and "Step" on a step list.
  - The Documents rows (and other task rows) keep the old line under the title: sent / sent back on a date with the attempt number, "v{n} · approved by {name}", "Not sent yet", or "{done} of {total} done", plus opens on, needs changes and the skip line. Their whose-turn follows the old rule (`staffTurn`).
  - The rich Visa, Arrival and University application rows keep their own badge and lines; their whose-turn and due come from the checklist step with the same id. Whose turn on a step: submitted → Meetta; current or changes requested → Student when the student acts, else Meetta; information steps, done and locked → "—".
  - Long-term rows (TOPIK, Bank balance while open) look as before: the violet progress bar with step names under the row, and the whole row opens the long-term page (`/students/{id}/long-term/{taskKey}`).
  - Below the card's container width of 32rem the columns stack: status, whose turn and due on one line under the title, buttons below.
- **Arrival before the visa is issued (user, 2026-12-17: "arrival does not show its tasks"):** the Visa and Arrival cards, when their case read returns nothing yet, show the stage's checklist steps (all locked) in the same card, not only the staff-added items.
- **Long-term goals on Documents only (user, 2026-12-17):** `LongTermGoalsCard` shows on the Documents stage only, no longer under every stage.
- Lead (existing screens are the design): density, spacing, circles, lines and buttons exactly as `ApplicationRow`; no screenshot needed.
- Lead: Visa papers stays one step ("7 of 11 approved · 2 reused"); its View opens the visa papers review page as today (per-paper upload lives there, 36.3).
- Lead: Study & career steps are information: numbered, no buttons, no Remind.
- Lead: staff-added items in any of these stages (Visa, Arrival, Study, staff stages) are listed after the built-in steps, numbered on, with the same `ItemRowActions` menu as on the checklist page plus Remind. Staff items at any depth are listed, also staff sub-steps inside a built-in task (35 allows them; the app opens them at any depth).
- Lead: on the study stage the Arrival card still shows (as today, as the record of the arrival), in its new numbered style, below the Study & career steps card and the task card.
- **Review fixes (user and lead, 2026-12-18):** no Remind on a step of a long-term task staff skipped for now (TOPIK, Bank balance: `task.skip.skipped`), in `canRemindStep`, so the server refuses it as `NOT_TODO` too. Q2's task-row Remind on University application was dropped with the task-row Remind removal (Q8 / lead): the user accepted it on 2026-12-18 ("now is ok"); application steps keep their step-row Remind. The unused `StageTasksCard` and its grouping (`groupStageTasks`, `detailLayout.stage.groups`) were removed; the long-term bar is `Progress.tsx`.

#### Screens (telent-os)

Stage slot order on the Overview for **documents**, **application**, **visa**, **arrival**, **study** and any **staff stage** (as built, after Q8): stage banner → **one stage card** (documents, study and staff stages: `StageStepsCard`; application: `ApplicationSteps`; visa: `VisaCard`; arrival: `ArrivalCard`) → (documents only) `LongTermGoalsCard` → (study only) `ArrivalCard`. Consultation is unchanged. The shared columns (`StepList`, `TurnBadge`, `useStepColumns`) live in `step-columns.tsx`.

**Shared step row** (new `src/features/students/components/detail/StepRow.tsx`, ui): the presentational part of `ApplicationRow` (circle, title, lines, right-hand buttons, the 375 px stacking `max-sm:w-full max-sm:flex-col max-sm:pl-9`), taking `{ n, state: "done" | "current" | "later", title, lines: ReactNode[], buttons: ReactNode[] }`. `ApplicationRow` renders through it (look unchanged; ui checks the Application card before and after).

Circle state from the step status: `completed` → done (check); `current`, `submitted`, `changes_requested` → current (blue number, blue lines); `locked` → later (grey).

**Visa steps card** (`VisaCard.tsx`, `visa-card-rows.ts`): title "Visa" with the card badge on the right as on University application (Done when every step is completed, else none). Rows follow the checklist's visa steps in order (see the build-go decision); the five known steps render from today's rows as numbered `StepRow`s (Visa notice and Embassy date, TB test, Visa papers, Hand in at the Embassy, Visa result), any other step through the generic kind row shared with `StageStepsCard`. The row's badge text (To do, Checking, Fix needed, Done, Issued, More documents, Refused, Waiting) becomes the first detail line's leading badge (the same `Badge` variants, size `text-xs`); today's detail text follows. Every current button stays, as a small outline `ActionButton` on the right (View, View receipt, Add / Change embassy details, Choose hospital for student, Send for student, Finish papers for student, Record / Change result), with **Remind** added last where the rule below allows.

**Arrival steps card** (`ArrivalCard.tsx`, `arrival-card-rows.ts`): same treatment, checklist-driven; the known steps Flight ticket, Before you fly, Arrived, Dorm + school, ARC keep their rows, any other step gets the generic kind row. Flight details is not a step: its line ("Leaves … · Lands …", or "No flight details yet") and its Add / Change button sit under step 1 as a second line with its button inline (as Application's line buttons).

**Steps card for Study & career and staff stages** (new `src/features/students/components/detail/StageStepsCard.tsx`, ux): reads the active checklist the page already loads (`useStudentChecklist`); title = the stage name (`useStageName`); lists the stage's tasks in checklist order and, inside each, its top-level steps, numbered across the card. A task with one step shows that step only; a task with several shows the task title as a small muted heading line above its steps. Lines: the step's status text (same words as the task card's pills) and its due date when set. Buttons: on a staff-added step, `ItemRowActions` (the existing ⋯ menu); Remind per the rule. Empty stage: the card is hidden (the task card already says so). Also mounted under the Visa and Arrival cards' last step for **staff-added items in those stages** (same rows, numbering continues). When the Visa or Arrival card shows nothing (its case is null: task locked or missing) or errors, those staff items show in a standalone `StageStepsCard` instead, so they never lose their Remind and menu (edge-cases N7). Titles: on study and staff stages both the steps card and the task card carry the stage name, as University application does today: accepted.

**Task card** (`StageTasksCard.tsx`): no Remind pill on any stage (`actionsFor` drops `remind`); Open review, View, Skip and Undo skip stay. Since Q8 the card is no longer shown; it was deleted in the review fixes (2026-12-18).

**University application** (`ApplicationSteps.tsx`, `application-rows.ts`): rich rows for its known steps as today; any other top-level step of the application task(s) in the checklist gets the generic kind row, in checklist order; Remind per step where `canRemindStep` allows.

**Loading and errors:** each card keeps its current skeleton and error line (`VisaCard`, `ArrivalCard` as today; `StageStepsCard` uses the task card's skeleton rows and "Couldn't load" + Retry).

**Deactivated student** (16.2): read-only as today: no Remind, no write buttons; View buttons stay. `StageStepsCard` gates the ⋯ menu as the checklist page does (`!readOnly && <ItemRowActions …/>`, `ChecklistTaskList.tsx`), so a deactivated student's staff-added rows show no menu.

#### Remind per step

**Rule (one source):** `canRemindStep(journey, task, step)` in `src/features/students/lib/stage-tasks.ts`, used by every card and by the server:

- the step is a top-level step of `task`, or a staff-added item step at any depth (`step.item`);
- the task's stage is at or before the journey's current stage, in the checklist's stage order (`stageState`; edge-cases B3: a later-stage staff item may be stored `current` while the app shows its stage as "Coming up · Nothing to do here yet");
- `task.status` is not `locked` or `completed`;
- the task is not skipped for now (`!task.skip?.skipped`, 28.1; review fix 2026-12-18);
- `step.actor === "student"`;
- `step.status` is `current` or `changes_requested` (`submitted` = with staff; `locked`, `completed` = no);
- `step.kind` is `upload`, `confirmation`, `choice`, `checklist` or `task` (not `information`, `appointment`, `goal_check_in`, `external_milestone`);
- no `opensOn` date still ahead (`!step.opensOn`);
- `step.stepKey.length <= 64` (edge-cases B2: the 27.2 `notifications_target` CHECK caps `target.stepKey` at 64; staff keys can reach 100; no SQL, no Remind on such a step).

Checked on real data 2026-12-17: TB test, Visa papers, Embassy receipt, Flight ticket, Before flight, Confirm arrival, Dorm contract, ARC qualify; Visa number (appointment), Visa result (embassy) and the five Study steps (information) don't; no live step key is over 32 characters.

**Where the cards get the step (edge-cases B4):** every card finds the step for Remind in the checklist the page already loads (`useStudentChecklist`): the Visa and Arrival rows by their `stepId` (from `VisaCase` / `ArrivalCase`, which 36.x already carries), `StageStepsCard` directly. The journey's current stage comes from the same checklist read. No checklist loaded (loading or error) → no Remind pill; the row's other buttons don't wait for it.

**Server** (`src/lib/server/task-reminders.ts`, `src/app/(workspace)/students/actions.ts`, backend):

- `remindTask({ studentId, taskId, stepId?, requestKey })` (zod `.strict()`, `stepId` a uuid, lowercased; a client `title` or `stepKey` field is refused as `INVALID`). Without `stepId`: today's task rule (`canRemind`), unchanged (documents and application).
- **Replay first (security B1, edge-cases B1):** `replayTaskId` becomes `replay(studentId, dedupeKey) → { taskId, stepKey } | null` (the stored row's `payload->>'taskId'` and `target->>'stepKey'`).
  - Without `stepId`: ok when the stored `taskId` equals this call's, as today (task-level rows already store the first open step's key, so it isn't compared).
  - With `stepId`: the call's step key is read by `SELECT s.step_key FROM task_steps s JOIN tasks t ON t.id = s.task_id JOIN student_journeys j ON j.id = t.journey_id WHERE s.id = stepId AND t.id = taskId AND j.student_id = studentId` (no active-checklist filter, so a retry after the student finished the step or after a re-confirm still replays ok); ok only when both `taskId` and `stepKey` match, else `INVALID` (a key reused for another step of the same task). The ON CONFLICT path uses the same compare.
- **Step lookup (security B2):** after replay, the server finds `stepId` only by walking `found.task.steps` recursively, where `found.task` is `activeTask(studentId, taskId)` (the page's active-checklist read, which also gives the journey's current stage). No step data from the client. Not found in that task → `NOT_FOUND`; found but `!canRemindStep` → `NOT_TODO`.
- **Row with a step:** `payload { taskId, title }`, `target { kind: "task", id: taskId, stageKey, stepKey }`. `title` is the server-found step's `content.title` (placeholders already filled, the text the student sees in the app; en and mm cut at 200); no other step or item field (staff note, appointment place, `doneOn`, attempt) goes in the row. The 27.2 CHECK already allows this shape: **no SQL**.
- **Task-level row (27.2, same latent bug as B2):** `reminderRow` leaves `stepKey` out when the first open step's key is over 64 characters (the tap then opens the stage).
- `taskReminderInfo({ studentId, taskId, stepKey? })` (`stepKey: z.string().trim().min(1).max(64).optional()`, `.strict()`; the query keeps its `student_id` filter): the latest reminder of that task, filtered on `target->>'stepKey'` when `stepKey` is given (any reminder of the task otherwise, as today). The query hook's key (`remindInfoKey`) includes the stepKey. Old task-level rows (3 live: visa, a test stage, application) show as their first open step's "Last reminded": accepted, that row's tap opened that step and the two kinds can't be told apart. A `stepKey` not in the task returns no last reminder.
- The server doesn't limit step Remind to these four kinds of stage (a `stepId` on a Documents step works too): accepted (security N4, edge-cases N4: staff-only, student-visible title); the screens limit where the pill shows.
- Errors, logging and push unchanged (27.2).

**After a refusal** (`NOT_TODO`, `NOT_FOUND`, `STUDENT_DEACTIVATED`): `useRemindTask` also invalidates `studentKeys.visa`, `studentKeys.arrival` and `studentKeys.application` for the student (edge-cases B4; application added in the review fixes), besides the checklist and detail keys it refreshes today.

**Dialog** (`RemindTaskDialog.tsx`, ux): optional `step: { id, key, title }`; mounted per open and keyed per step, so each open makes a fresh `requestKey`. The step is frozen when Remind is clicked (`useRemindStep` in `KindStepRow.tsx`, as Skip's dialog), so a refetch while it is open neither unmounts it nor swaps its step or `requestKey`. Title "Send a reminder?"; description "{student} gets a notification: “Reminder: {step title} is waiting for you”." (the existing copy with the step title); last-reminder line from the step's info. `en.json` / `my.json`: no new keys (reuse `detailLayout.stage.remindDialog.*`, `detailLayout.stage.remind`).

**Mobile:** no change. The notification text fills `notifications.events.task_reminder` with `payload.title` (an empty Myanmar title shows the English one); `notification-target.ts` opens the step from `stepKey`: staff-added steps at any depth (`findItemStep`), the 5 visa keys (`visaStepKeys`), the 5 arrival keys (`ArrivalTaskId`).

#### Status table (Remind on a step)

| Step state | Staff sees | On Send | Student |
|---|---|---|---|
| student step current, stage reached, active student | Remind | row + push (Task updates on, phone signed in) | "Reminder: Flight ticket is waiting for you"; tap opens Flight ticket |
| changes_requested | Remind | same | same; opens the step showing what to fix |
| submitted (Checking) | no Remind | – | – |
| Visa papers with any paper Checking, even with papers not sent | no Remind (the step is `submitted`; the app refuses a new send while one waits) | – | – |
| locked / completed step, or locked / completed task | no Remind | – | – |
| staff item in a stage the student hasn't reached (stored `current`, app shows "Coming up") | no Remind | – | – |
| information, appointment, external milestone, actor not student, `opensOn` ahead, step key over 64 | no Remind | – | – |
| reminded before | Remind; dialog shows "Last reminded …" for this step | another row | another notification |
| the student sent the step after the page loaded, or another staff member sent / confirmed / finished it (36.x) while the dialog was open | Remind (stale) | `NOT_TODO`: the existing toast "{task} isn't waiting on {name} any more.", cards refetch (checklist, visa, arrival) | nothing |
| step left the checklist (plan re-confirmed), or a step id not in that task / not this student's | Remind (stale) | `NOT_FOUND`, refetch | nothing |
| student deactivated meanwhile | Remind (stale) | `STUDENT_DEACTIVATED` | nothing |
| network failure or timeout | – | dialog stays open, "Couldn't send the reminder"; Send again reuses the same `requestKey` (one row) | at most one notification |
| double click / retry | – | one row (replay) | one notification |
| two staff at once | both | two rows (no limit, 27.2 Q2) | two notifications |

#### Files and owners

| Files | Owner |
|---|---|
| `src/lib/server/task-reminders.ts`, `task-reminders.test.ts`, `task-reminders.db.test.ts` (opt-in `REVIEW_DB_TEST=1`, rolled back), `src/app/(workspace)/students/actions.ts` (remind actions only), `canRemindStep` in `src/features/students/lib/stage-tasks.ts` and `stage-tasks.test.ts` | backend |
| `StageStepsCard.tsx` (new), `ApplicationSteps.tsx`, `application-rows.ts` (+ test), `VisaCard.tsx`, `visa-card-rows.ts` (+ test), `ArrivalCard.tsx`, `arrival-card-rows.ts` (+ test), `StageTasksCard.tsx`, `RemindTaskDialog.tsx`, `StudentDetailView.tsx` (stage slot order), the reminder hooks in `src/features/students/queries.ts`, `actionsFor` in `stage-tasks.ts` | ux |
| `StepRow.tsx` (new), `ApplicationRow.tsx` (render through `StepRow`), the look of every card above | ui |

The generic kind row (`src/features/students/components/detail/KindStepRow.tsx`, new) is ux's; `StageStepsCard`, `VisaCard` and `ArrivalCard` all use it for steps without a rich row.

`stage-tasks.ts`: backend writes `canRemindStep` first; ux then edits `actionsFor`.

#### Acceptance checks

- [ ] Visa stage on UAT Student 4 (seeded): the Visa steps card is first under the banner, steps numbered 1–5 with the Application look; every button from before is there; Remind on the open student step only.
- [ ] Arrival stage (seeded): steps 1–5, flight details line and button under step 1; Confirm for student, Send for student and Remind where allowed.
- [ ] Study & career on UAT Student (13): five numbered information steps, no buttons; the Arrival card still shows below.
- [ ] A staff stage with items (UAT Student 4's area 35 stage or a staff stage on the seed): numbered items with the ⋯ menu and Remind.
- [ ] University application card looks the same before and after (`StepRow` refactor).
- [ ] Remind on a step: dialog names the step; Send writes one `task_reminder` row with `target.stepKey` = that step and the step title; a double click writes one row; the last-reminder line shows for that step only.
- [ ] Stale: the student sends the step while the dialog is open → `NOT_TODO`, refetch, no row.
- [ ] Unit tests (backend): a task-level double click is one row and ok; a requestKey reused for another step of the same task → `INVALID`; a `stepId` from another task of the student, another student's checklist or the student's previous checklist → `NOT_FOUND`; a nested built-in sub-step → `NOT_TODO`; none of these writes a row. The same cases in the rolled-back `REVIEW_DB_TEST=1` db test.
- [ ] Task-row Remind gone on every stage; Remind on the step rows instead.
- [ ] Documents stage on UAT Student 2 (1286, read-only look; reserved by area 36, no writes) or UAT Student 4: every Documents task's steps listed under its title; review steps keep Open review / Upload for student.
- [ ] University application on UAT Student 4: rich rows unchanged; a step the card doesn't know (if the student's checklist has one) shows as a kind row.
- [ ] No Remind on a staff item in a stage the student hasn't reached (UAT Student 4's area 35 stage before the seed moves its current stage), on Visa papers while a paper is Checking, or on a step whose key is over 64 characters (unit test).
- [ ] After a stale `NOT_TODO` from a Visa or Arrival row, the row shows its new state without a reload.
- [ ] Deactivated student: no Remind, no write buttons and no ⋯ menu on the steps cards.
- [ ] 1280 px and 375 px, light and dark, English and Myanmar.
- [ ] Live loop: one step reminder sent to UAT Student 4 reaches its notifications list, and its tap opens the step in the app (Expo web on :3005 signed in as UAT Student 4 through `npm run uat:student-session -- --fourth`, `UAT_STUDENT_4_SESSION`; the lead confirms the flag maps to 1868 before UAT).

#### Test data

- Seed (lead, notes each row, restores after UAT): UAT Student 4's `visa` task and steps set open (then `arrival`), statuses only (`tasks.status`, `task_steps.status`, and the journey's `current_stage` / `current_stage_key` set to visa, then arrival, so Remind's reached-stage rule allows it); the restore puts every noted value back (user's Q6 OK covers it).
- No uploads, sends or confirms on the seed: the 36.x and 11.2/12.1 dialogs were tested in their own areas, so build and UAT only open each one from its new row and Cancel. A test that would write a `step_records` row or an attempt needs the lead's OK first.
- Reminders: `notifications` rows can't be deleted (area 19 trigger). UAT Student 4 is already area 19's permanent notification test student, so the step reminders sent here stay as permanent test data: at most 4 in all (build 2, UAT 2), each noted by id in the history entry.

## Links

- Mobile: [38](../../../meetta-v3/docs/features/38-stage-steps.md) · [27](27-direct-pushes-remind.md) · [36](36-staff-act-for-student.md) · [11](11-visa-review.md) · [12](12-arrival.md) · [35](35-template-stages.md)
