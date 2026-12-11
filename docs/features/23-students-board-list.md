# 23 — Students Board and List

> Grilled and approved 2026-12-09 (area 23). 23.1 built; UAT next.

Platform: Admin (`telent-os`) · Other side: none (reads only; no schema change)

## Goal
The Students page gets two views of the same students: a **Board** (one column per journey stage) and a redesigned **List**. Title, Board/List toggle, search, Add student and the filters stay on screen when the toggle flips; only the student-data area switches. Design: the user's two screenshots (Board, List; kept in the lead's session, not in the repo). Real data only; no mock, demo or preview path.

## Current state (from code, 2026-12-09)
`/students` (`StudentJourneys.tsx`) shows a table (`StudentsTable.tsx`) with `StudentsToolbar.tsx` (search, whose-turn tabs, Owner pills, clearable Needs action / Change requests / Plans / Review chips, Deactivated). The server read is `src/lib/server/students.ts` behind `GET /api/students` (`studentListRowSchema`: name, email, sign-up state, stage, customAction, turn, nextCheck, owner, flags). The list URL state is in `useStudentsUrlState.ts`. The list loads no school, route or start date. No Board exists.

## Steps

| Step | Platform | Scope |
|---|---|---|
| 23.1 | Admin | Board view, redesigned List view, shared header and filters, the added read fields |

### 23.1 Board and List

**Base commits:** telent-os `14e7c6a` (`dev`, 2026-12-09). meetta-v3: none (not touched).

**Shared files with other sessions' uncommitted hunks:** `en.json`, `my.json` (and `AppSidebar.tsx`, `Pagination.tsx`) already hold other sessions' edits. Add only our keys; never revert or restyle theirs; the lead stages our hunks only. `StudentsTable.tsx` and `StudentsToolbar.tsx` are at their committed state.

#### Decisions (user, 2026-12-09)
1. **School and route** come from the student's **plan** (route label from `student_plans.route_id`, school from the plan's university). No plan yet: the route shows "Route not set" and the school is left out. Reads only.
2. **Chips and tiles as designed, with real counts.** Chips: All, E-7-M, Root Industry, Caregiver (routes `care` and `care_ba`), Other routes (every other route and students with no route), My students. Tiles on the Board: E-7-M, Root Industry, Caregiver counts, **Plans to confirm** (active plan with status `sent`, waiting on the student), **Deadline this week** (next check from today through today + 6 days, Yangon). Each tile is a filter: tapping it applies the matching filter and its number equals the number of students that filter then lists.
3. **One filter set, both views.** The chip row shows the route chips and the status chips (All, Meetta's turn, Student's turn, Waiting on an office, No next action, each with a count) in two compact groups, plus a **Filters** menu holding the existing Change requests, Plans to write, Review waiting, Mine / Unassigned and Deactivated. Flipping the toggle keeps every filter and the search.
   **Changed 2026-12-11 (user, from the two screenshots):** the chip row differs by view. Board shows the route chips (All, E-7-M, Root Industry, Caregiver, Other routes, My students; no counts, the tiles carry them) and the tiles; List shows the status chips with counts and no tiles. Search and the Filters menu stay in both. Switching view clears the hidden group's filter (route, Plans to confirm and Deadline this week going to List; the status chip going to Board), so nothing filters out of sight.
4. **Board loads everyone in one request.** Cards are small; each column shows 3 cards, then **+ N more** expands that column in place (**Show fewer** collapses). Counts always match the active filters. A student with no active journey is not on the Board (they show in the List, and the Board header notes "N without a journey" when filters leave any).
5. **Sub-lines only from data we have.** Under the name: "Not signed in" / "Signed up Oct 3" and the contact channel when set (e.g. "Viber linked"). Under the next step: "N days overdue" (red) when the next check has passed, else nothing. No last-app-activity, no checklist step name.
6. **Phone width: stages stacked and collapsible** (title and count, tap to open or close; the first non-empty stage starts open). Tablet wraps 2–3 columns; desktop (≥1280 px) shows all six side by side. No sideways page scroll.
7. **Lead decides (low stakes):** density matches the screenshots (not compact); the default view is **Board**, kept in the URL as `?view=list` (Board leaves it out); Board and List share every other URL param; the View toggle is a two-button segmented control with `aria-pressed`.

#### Screens

**Header (shared, both views).** Title "Students". Right side: Board / List toggle, search ("Search a student, phone or NRC" in the design; built as "Search a student or email" unless the server search is extended, see Data), **+ Add student** (opens the existing Add student dialog). The existing reload button stays beside them (it is the stale-data control). Below: the chip row and Filters menu (decision 3). Dropdown menus reuse `MenuSelect` (`src/components/ui/menu-select.tsx`).

**Board.** Tile row (decision 2), then six columns Consultation, Documents, Application, Visa, Arrival, Study & career, each headed "Name · count". Card: student name (bold, link to `/students/<id>`), line "Route · School" (or "Route not set"), next-step chip (see below). A column with no students shows a muted "No students".

Next-step chip text is the journey's custom action; with none, the chip reads "No next action" (red tint, same wording as the existing No next action state). Chip tint follows whose turn: Meetta = primary tint, Student = warning, Office = neutral, none = destructive tint. (Badge variants from `badge.tsx` only.)

**List.** Table card as in the design. Columns: Student (name; sub-line, decision 5) · School / route (university; "Route · start month" below, "Mar 2027" from the journey start date when set) · Progress (6 segments: stages before the current one filled green, the current one blue, the rest grey; caption "Step n of 6") · Next step (custom action; overdue sub-line) · Turn (badge Meetta / Student / Office / No one) · Date (next check: "Today", "Oct 3", with the year only when not the current year; "No date" in red when none) · Owner (avatar with initial and `title` = full name; "—" when unassigned). Row opens the student. Server paging stays as today (sizes 5/10/25/100). A student with no active journey shows "—" in Progress, Next step, Turn, Date, and "No journey yet" under the name.

**Phone width.** Header wraps (toggle and Add student on the first row, search full width). List rows become stacked cards (name and turn badge first, then next step, school and date). Board as decision 6.

**States.** Loading (no route-level `loading.tsx`, per `docs/data-fetching.md`): a Board skeleton (6 column headers with 2 card skeletons each) and the existing table skeleton for the List; the toggle, search and chips render at once. Empty (no match): Board shows "No students match." across the columns area; List shows the existing empty text. Error: the existing error block with Try again (both views). Dark mode on every part.

#### Status table (turn, against what staff see)
Status chips are **one single-select group** with five values: All, Meetta's turn (`filter=meetta`), Student's turn (`filter=student`), Waiting on an office (`filter=office`), No next action (`attention=1`). Picking one clears the others; a URL holding both `filter=` and `attention=1` (an old link) shows No next action selected and drops `filter` from the URL. "No next action" keeps today's meaning (`attention`: blank custom action or a past next check). There is no chip for turn "No one"; those students are in All, and show the "No one" badge in the List.

| Row state | Card chip (Board) | Turn badge (List) |
|---|---|---|
| custom action set, turn meetta / student / office | the action text; tint primary / warning / neutral | Meetta / Student / Office |
| custom action set, turn noOne | the action text; neutral | No one |
| custom action blank (any turn) | "No next action", destructive tint | the turn's badge as above |
| past next check | chip as above; List adds "N days overdue" (red) under the next step | as above |

Example: a Meetta-turn student with a blank action is under Meetta's turn and under No next action; the card chip says "No next action" (destructive), the List badge says Meetta.

#### Stale and simultaneous actions
- The Board and List read the same query family (`studentKeys`); the reload button refetches whichever view is showing, and Add student, plan, outcome and owner changes already invalidate `studentKeys.all`, so both views refresh. Queries use `staleTime: Infinity` and no refetch on focus (as `useStudentsList` today), so changes made in the student app show after the reload button or the next staff write; the Board query uses the same options and its key leaves out `page` and `pageSize`. A toggle flip uses the cache.
- Counts and cards come from the same request, so they never disagree on screen. A student who changes stage between two loads simply moves on the next refetch.
- Search and filters change the URL and reset the List page to 1; the Board ignores `page`.
- **Counts rule (one for both views).** Every chip and tile number is computed with all the other active filters and search applied but not its own group (route chips and the E-7-M/Root/Caregiver tiles are one group; status chips one group; Plans to confirm and Deadline this week each their own). Counts include students with no active journey (they sit in All and Other routes), so a chip shows the same number in Board and List. Board column headers use `counts.stage` (per stage, over active-journey students, uncapped), never the number of cards loaded. "N without a journey" = matching students without one.
- Board cap: newest first (`created_at` DESC); over 500 `truncated: true`.
- "My students" chip and Filters > Mine are the same param (`owner=me`); the chip combines with a route chip (AND). Deactivated: the Board lists deactivated students too under that filter (their journeys stay active, 16.1).
- Dates: "Today", "N days overdue", "No date" and the Deadline-this-week range all use the Yangon date (`yangonToday()`), never the browser's; SQL `next_check BETWEEN yangon_today AND yangon_today + 6`.
- Search text (name, email, phone, NRC) sits in the URL `q=` as the list's does today (accepted). Matching is a case-insensitive substring on the stored text, so "09..." won't find "+959..." and Myanmar digits won't match Latin; acceptance check 5 tests the stored format.
- Copy keeps the two plan filters apart: Today's Plans tile (`plans=1`, "Plans to write") vs the Board tile "Plans to confirm" (`confirm=1`).
- Read only: no write action is added, so no version check is needed.

#### Data (reads only; no SQL, no schema change)
Extend `src/lib/server/students.ts` and `types/list.ts` (additive fields on `studentListRowSchema`; backend may only add fields to this contract):

```ts
// added to StudentListRow
route: { id: string; code: string } | null;   // from the active journey's plan; label resolved in the client dictionary
school: string | null;                          // plan university text
startDate: string | null;                       // journey start date, "2027-03-01"
contactChannel: string | null;                  // journey contact channel, as stored
planStatus: "draft" | "sent" | "confirmed" | "changeRequested" | null;
```

- `GET /api/students?view=board` (or a sibling `GET /api/students/board`; backend picks, same auth as the list) returns `{ rows: StudentListRow[], total, withoutJourney, counts }` for every active-journey student matching the filters (capped at 500 rows, newest first; over the cap the response says `truncated: true` and the Board shows "Showing the first 500. Narrow with search or filters."). `counts` = `{ all, stage: {consultation, documents, application, visa, arrival, study}, turn: { meetta, student, office, noOne, attention }, route: { e7m, root, caregiver, other }, plansToConfirm, deadlineThisWeek, all }`, computed with the same WHERE as the list **without** the chip being counted, so every chip and tile number equals the list it opens. The List response gets the same `counts`.
- New filters: `route=e7m|root|caregiver|other` (route chips), `confirm=1` (Plans to confirm), `deadline=week` (Deadline this week). Parsed in `studentsListQuerySchema` (the one rule source), shared by the list and board reads.
- Search: name or email today. The design says "phone or NRC": the server also matches the journey's `phone` and `nrc` (both staff-only columns already read by the detail page), so the placeholder is honest. Student responses never carry them (this API is staff-only).
- Route labels: the client maps `route.id` to the catalog label through the existing admin route label dictionary used on the plan page; an unknown id shows its code.

#### Files and editors
| Editor | Files |
|---|---|
| backend | `src/lib/server/students.ts` (+ test), `src/features/students/types/list.ts`, `src/app/api/students/route.ts` (or `board/route.ts`), `queries.ts` (query hook and keys for the board read) |
| ux | `StudentJourneys.tsx` (view switch, shared header), `hooks/useStudentsUrlState.ts` (`view`, `route`, `confirm`, `deadline`), `StudentsToolbar.tsx` (chip groups, Filters menu), expand/collapse and phone behavior, copy keys prefix `studentWorkspace.board.*` and `studentWorkspace.filters.*` (en, my) |
| ui | `StudentsTable.tsx` (List redesign), new `StudentsBoard.tsx`, `StudentCard.tsx`, `ProgressSteps.tsx`, `OwnerAvatar.tsx` under `src/features/students/components/`, copy keys prefix `students.list.*` (en, my) |

#### Acceptance checks
1. Toggle: Board ↔ List changes only the data area; title, search text, chips, filters and the URL's other params survive; reload keeps the view.
2. Board: six columns with counts equal to the number of matching active-journey students per stage; 3 cards then "+ N more" expands and collapses in place; card shows route and school from the plan, or "Route not set".
3. Tiles and chips: every number equals the count of the list its filter opens (check E-7-M, Root, Caregiver, Other routes, Plans to confirm, Deadline this week, each status chip) against the database.
4. List: progress segments and "Step n of 6" match `current_stage`; next step, overdue sub-line, turn badge, date and owner avatar match the row; paging, sorting order and Add student work as before.
5. Search by name, email, phone and NRC finds the student in the stored format (checked on a test student); no phone or NRC value appears in any student-facing response.
6. States: skeletons for both views, empty, error with Try again; dark mode; English and Myanmar (no clipped text); 375, 768, 1280 and 1440 px with no sideways page scroll; keyboard: toggle, chips, expand and cards reachable, focus visible.
7. Status chips are single-select (an old URL with both `filter` and `attention=1` shows No next action); existing filters still work and combine (Change requests, Plans, Review waiting, Mine/Unassigned, Deactivated); the Today tiles' links to `/students?...` open the right list in the Board's default view.
8. `npm run typecheck`, `npm run lint`, `npm test` pass; `npm run build` once before the commit.

#### Out of scope
Drag and drop between columns, saved views, column sorting, last app activity, checklist step name on cards, any schema change.
