# 26 — Program hierarchy (Program → Route → University → Department)

> Grilled 2026-12-14 (ten questions, answers below). Docs approved by the user 2026-12-14, with validation points 1–4 as written and 24.2's columns moved into 26.2. Nothing built, no SQL applied; each step starts only on your yes.

Platform: Admin (`telent-os`) + schema in `meetta-v3/prisma` · Other side: none (mobile never reads the new table; `routes.program_type` stays)

## Goal

Staff manage the catalog as one drill-down: a **Program** has many **Routes**; a route has many **Universities**; each university is connected through its **Departments**. Programs and routes each have their own list, add form and save.

## Words (this area changes one)

| Word | Means from now on |
|---|---|
| **Program** | The program type: `caregiver`, `E-7-M`, `root`, `metro`, `GKS`, `general`. A real record in the new table `program_types`. |
| **Route** | Unchanged (`routes`). Belongs to at most one program. |
| **Offering** | One route + one university + degree + departments + visa, TOPIK, deadline… This is what 24 and 17.3 call a "program" (`university_programs`). Code and table names do not change; only the admin wording and these docs do. |
| **Program name** | Unchanged: `programs.name`, the department-style name on an offering. Not related to `program_types`. |

## Current state (from code and the data sheet, 2026-12-14)

- Sheet `12 Routes & money` lists nine routes, each with one `program_type`; the database has the same nine. `program_type` is a free-text column on `routes` (`NOT NULL`), checked only by a hard-coded list in `catalog-schemas.ts` (`routeProgramTypes`, `routeProgramTypeSchema`) and picked in the Add route dialog (`RouteIdentityFields.tsx`).
- `/programs` (24.1, 24.2) lists every offering across routes. `/routes` (17.1, 17.2, 25.1) lists routes and edits their settings.
- Offering ↔ department links are `university_program_departments`; `departments` is one global list (unique name). Students' assignments and employer links point at those links.
- Mobile reads `routes.program_type` nowhere except the one-time import plan; matching uses the route settings.

## Decisions (grilled 2026-12-14)

1. **Program = program type.** New table `program_types`. The old `programs` table keeps its name and meaning.
2. **One program per route** (`routes.program_type_id`, nullable). Not many-to-many.
3. **Offering rows are the route ↔ university link.** No `route_universities` table. A route has many universities, a university many routes, through offerings and their departments.
4. **Navigation.** Programs and Routes each stay a separate page with their own table, Add and save. A route is connected to a program only from the **program detail modal** (Routes section: list, Remove, and an Add picker of routes not yet connected; a route in another program shows "In <program>" and must be moved explicitly). The route form shows its program read-only.
5. **Program fields:** English name, Myanmar name (optional), code (typed once on Add, read-only after; letters, digits, `-`, `_`, at most 30), active, sort order. Same name rules as route names (25.1). New programs start active.
6. **Departments** are picked from the global list in the route's university section; typing a new name offers "Create <name>" (no separate Departments page).
7. **Seed.** Six rows, English names mine, Myanmar empty:

| Program (code) | Routes |
|---|---|
| Caregiver (`caregiver`) | `care`, `care_ba` |
| E-7-M job track (`E-7-M`) | `e7m` |
| Root industry (`root`) | `root` |
| Regional visa (`metro`) | `metro` |
| GKS scholarship (`GKS`) | `gks_g`, `gks_u` |
| General (`general`) | `d4`, `d2` |

8. **Delete rules.** Program: delete only with no routes, otherwise deactivate (deactivating keeps routes attached and hides it from the picker). Route: no delete, deactivate (25.1). University under a route: remove = retire that route's offerings (17.3). Department link: see the validation correction below.
9. **The all-offerings list moves** under the route: route detail gets a **Universities** section (the 24.1/24.2 table, dialog and actions, filtered to one route; Route column and filter dropped). The university page keeps its own table. Queries and filters may be changed as needed. Old `/routes` stays; `/programs` becomes the program table.
10. **Defaults.** `routes.program_type` text stays and is rewritten from the program's code whenever a route is connected or removed (mobile untouched). A route with no program is allowed ("No program"). Sidebar order: Programs, Routes, Universities. Design = the Routes list, the Add route dialog and the 24.x offerings table; no new patterns.

## Validation against code and data (2026-12-14) — what the check found

Holds: the nine routes and six types in the sheet match the database; mobile does not read `program_type` outside the one-time import; offerings already give the route ↔ university ↔ department many-to-many; no existing CHECK on `program_type`.

Needs a decision or change to the grilled answers:

1. **`routes.program_type` is `NOT NULL`**, but decision 10 allows a route with no program. Fix: `ALTER COLUMN program_type DROP NOT NULL` in the same SQL; the stored value is null when unconnected. Admin reads (`catalog.ts` `programType: z.string()`) must accept null. Needs your OK because it loosens an existing constraint (still additive in effect: nothing removed, no data touched).
2. **Hard-coded program types** (`routeProgramTypes` in `catalog-schemas.ts`, the select in `RouteIdentityFields.tsx`, `RouteAddDialog`, `RouteSettingsView`, `route-form.ts`) must go: the list comes from `program_types`. The Add route dialog loses its Program type field (decision 4); programType leaves the route save schema.
3. **Correction to Q8, history.** I said programs, routes and offerings each write a history row. Only `university_histories` exists, and it is university/offering-only. Routes keep only `version`, `updated_by`, `updated_at` (17.2). Program types follow the route model (same three columns, no history table). Offering history is unchanged.
4. **Correction to Q8, department links.** `university_program_departments` has no retire column, and I should not add one for this. Rule instead: removing a department from an offering is refused with a message when a student assignment or employer link uses it; otherwise the link row is deleted. (No history is lost: the offering's own save writes a `university_histories` row with before/after departments.)
5. **Words clash.** Docs 24, 25 and `meetta-v3/docs/reference/catalog-structure.md` call an offering a "program". This doc defines the new meaning; those docs get a one-line pointer, and the admin labels move from "Programs" (offerings) to "Offerings"/"Universities" while "Programs" becomes the type table.
6. **Sequencing (decided 2026-12-14).** 26 replaces `/programs` content, so 24.2's column order, Type column, program-name search and default sort are built in 26.2 inside the route Universities section, not on the page being replaced. 24.2's `listPrograms` sort and search changes in `catalog.ts` carry over to the route-filtered read; the Route filter and Type badge drop because the section is one route.

Points 1–4 approved as written (user, 2026-12-14).

## Steps

| Step | Platform | Scope |
|---|---|---|
| 26.1 | Schema + admin | SQL (below); Programs page: table, Add, edit, deactivate, delete-if-empty; detail modal with fields and the Routes section (connect, remove, move); `program_types` read helpers; route save schema loses `programType`; Add route without program; route form shows program read-only |
| 26.2 | Admin | Route detail: **Universities** section (24.1 offerings table filtered to the route, with the 24.2 column order, program-name search and sort); Add route dialog without program; `/programs` stops listing offerings; sidebar order; labels renamed |
| 26.3 | Admin | Department picker with inline create and the removal rule (decision 6 and validation 4) in the offering dialog |

Built one at a time, only after you say yes; one UAT at the end of the area.

**Base commits (26.1):** telent-os `d152472` (`dev`; 24.2 is already committed there as `878d6f9`, so 26.2 moves that built table under the route rather than building it fresh), meetta-v3 `651b307`. Dev servers already running: telent-os on 3000, meetta-v3 on 3005 (not started by this lead).

**26.1 decisions taken by the lead (low stakes):** program type ids equal their codes for the six seeds; new programs get `id = code`. The program detail modal lists connected routes by stored name; the Add picker lists every route not in this program, unconnected first. Delete is offered only when the program has no routes (checked again on the server).

**Edge-cases doc review (2026-12-14), folded in:**

- **Writes and versions.** Program rename, sort, deactivate, reactivate, delete check and bump `program_types.version` (delete: `WHERE id AND version AND NOT EXISTS routes`). Connect, remove, move (`setRouteProgram`) check no version: compare-and-set on the route's current program (`WHERE program_type_id IS NOT DISTINCT FROM $expectedFrom`, target must exist and be active); 0 rows → `ROUTE_CHANGED` with the route's current program, modal refetches. `routes.version` is not bumped (program and settings columns no longer overlap); log `catalog.route_program_set`.
- **FK races** map 23503: delete → `HAS_ROUTES`, connect → `NOT_FOUND`.
- **Moved from 26.2 into 26.1:** the route save stops writing `program_type` (`saveRouteSettings`, `createRoute` insert null/null); Add route loses the Program type field; the route form shows the program read-only. `routeProgramTypes` goes. Readers at `catalog.ts:147`, `:597` and `catalog-schemas.ts:439` accept null.
- **`/programs` split:** in 26.1 the page renders the new program table; `ProgramsView.tsx`, `ProgramDialog.tsx` and `/api/universities/programs` stay untouched and unmounted for 26.2. Offerings stay editable from each university page until 26.2. New strings under `programTypes.*`.
- **Uniqueness:** code and English name unique case-insensitively (`lower()` indexes); violations map to `DUPLICATE_CODE` / `DUPLICATE_NAME`. New program sort order defaults to max + 1.
- **Sync CHECK** `routes_program_type_sync` (`program_type IS NOT DISTINCT FROM program_type_id`, since id = code and code never changes) so a writer that forgets one column fails loudly. Applied right before the 26.1 code lands, because the old `createRoute` would fail it. Needs your go with the SQL.
- meetta-v3 `Route.programType` becomes `String?` and the client is regenerated; mobile has no runtime reader.

**Security SQL review (2026-12-14), folded in:** final SQL `meetta-v3/docs/sql/26.1-program-types.sql` (adds `id = code`, sort order ≥ 0, version ≥ 1, `updated_by`/`updated_at` together, tab and line-break trim like 25.1, a guard that rolls back unless 6 programs and 9/9 routes). Dry run on Neon 2026-12-14: **39/39 passed, rolled back**, schema unchanged after. **Applied 2026-12-14** with the user's go: 6 programs, 9/9 routes connected, sync CHECK in place; `catalog-snapshot.json` re-dumped. Case S1 proved the sync CHECK refuses the seed's text-only `ON CONFLICT DO NOTHING` insert, so 26.1 also fixes the meetta-v3 writers: `prisma/seed.ts`, `server/catalog/catalog-import-plan.ts` (+ fixtures, test) set both columns; `prisma/catalog-snapshot.ts` lists `program_types` before `routes`; `server/staff-only-intake.test.ts` guards `program_types`. Lead's call on the security/edge-cases split: `setRouteProgram` sets the route's `updated_by`/`updated_at` (who moved it) but does not bump `routes.version`. No `created_by` on programs (route model). API handlers use `getStaff`, actions `requireStaff`, with 401/403 tests; responses carry the editor's name, never ids or emails.

**Response shapes (backend keeps these names; reports any change):**

- `GET /api/universities/program-types` → `{ rows: [{ id, code, nameEn, nameMm, active, sortOrder, version, routeCount, updatedAt, updatedByName }] }`, ordered by sort order then English name. No paging (a handful of rows, like `/routes`).
- `GET /api/universities/program-types/[id]` → `{ program: <row>, routes: [{ id, code, nameEn, nameMm, active }], candidates: [{ id, code, nameEn, nameMm, active, programTypeId, programName }] }`; candidates = every route not in this program, unconnected first.
- Actions (`{ ok: true, ... } | { ok: false, code }`): `createProgramType({ code, nameEn, nameMm, sortOrder })` → `DUPLICATE_CODE | DUPLICATE_NAME | INVALID`; `saveProgramType({ id, version, nameEn, nameMm, sortOrder, active })` → `STALE_VERSION | NOT_FOUND | DUPLICATE_NAME | INVALID`; `deleteProgramType({ id, version })` → `HAS_ROUTES | STALE_VERSION | NOT_FOUND`; `setRouteProgram({ routeId, expectedFrom, to })` (`null` = no program) → `ROUTE_CHANGED` (with `current: { id, nameEn } | null`) `| PROGRAM_INACTIVE | NOT_FOUND`.
- Route list and route detail rows gain `program: { id, nameEn, nameMm } | null`; `programType` becomes nullable.

**Test data (26.1):** programs `uat_prog_1`, `uat_prog_2` and route `uat_route_26` (created through the app, removed by the lead after UAT). The nine real routes are never moved; they are only read. Login `UAT_ADMIN_*` (telent-os `.env.local`), one teammate at a time.

**Added acceptance checks:** two tabs connect the same unconnected route to A and B: one wins, the other shows "In <A>", `routes.program_type` = A's code. Delete from a stale modal after another tab connected a route is refused with the reason. Move a route in one tab while its settings are open in another, then save the settings: saved, no stale error, program unchanged. Remove a route from its program, then `/routes` and its detail show "No program". Connect to an inactive program from a stale modal is refused. Remove from a stale modal after another tab moved the route leaves it in the new program. Rename in two tabs: the second is refused as stale.

### 26.2 Universities under the route (decided by the lead 2026-12-14, no user decision needed)

**Base commits:** telent-os `cde2409`, meetta-v3 `1556778` (untouched). Screens only: `GET /api/universities/programs?routeId=` already filters by route (24.1), so no server or schema change. Team: ux, ui, edge-cases, short security check.

**Scope.**
- Route detail (`/routes/[routeId]`) gets a **Universities** section below the settings: the 24.1/24.2 offerings table (`ProgramsView`) fixed to that route. Search, Visa dropdown, status chips (All, Needs check, No fields, Retired), paging and their URL params stay; the Route dropdown and the Type column go (one route, one program). Columns: Program (name, degree), Departments, Visa, TOPIK, Deadline, Status, University (name, link to its page), Last checked, row menu (Edit, Retire or Restore). Counts follow the route.
- **Add** in the section opens `ProgramDialog` with the route preset and locked; staff pick the university, then the 17.3 fields. Edit, retire and restore unchanged.
- Labels in the section say **Universities** / **Add university** (new keys under `universityWorkspace.routeUniversities.*`); the university page's own table keeps its labels.
- `/programs` stays the program table (26.1). No cross-route offerings list (Q9).

**Files (ux only):** `ProgramsView.tsx` (a required `routeId` prop; drop the route filter and Type column), `ProgramDialog.tsx` (optional locked route), `RouteSettingsView.tsx` (mount the section), `queries.ts` if keys need the route, `en.json` + `my.json`. Retire/restore and save invalidate the section's list.

**Acceptance checks:** a route's section lists only its offerings and its counts match the database; a university on two routes shows on both; add from the section creates an offering on that route (route not editable) and it shows on the university page; edit, retire, restore as in 24.1; search by program or university name, Visa dropdown and chips work; the route settings above still save; 1280 px fits its card, 375 px scrolls like Routes; both languages and themes.

**Test data:** add one offering `UAT 26.2` on route `d4` (5 live offerings; the sheet said 0) at an existing university, retire and restore it, then the lead deletes it with its department and field links. Login `UAT_ADMIN_*`.

### 26.3 Departments: picker and the removal rule (decided by the lead 2026-12-14 from approved point 4)

**Base commits:** telent-os `44ae514`, meetta-v3 `1556778` (untouched). No schema change.

**Found in code:** the picker with inline create already exists (17.3: `DepartmentCombobox` suggests every department and offers "Add <name>" for a new one; the save links by name, any case, creating missing ones). What differs from decision 6 / validation 4: `saveProgramRow` silently **keeps** a department link that a student assignment or an employer link uses when staff remove it (`catalog.ts` ~1353–1362), so staff think it is gone.

**Scope.**
- Reads: every offering row the dialog opens from (university page, route Universities section) gains `departmentsInUse: string[]` (names whose link has a `university_assignments` or `employer_departments` row).
- Save: removing an in-use department refuses the whole save with `DEPARTMENT_IN_USE` and `departments: [names]`; nothing is written. Other removals still delete the link. The silent keep goes. A concurrent assignment made between read and save is caught by the same check in the save statement (the FK stays the backstop).
- Dialog: in-use departments show as locked (name, a lock icon, no remove button, a short reason "Used by a student plan or employer"); the refusal shows the names if it still happens (stale dialog) and refetches.
- Departments stay one global list; no Departments page (decision 6). No delete of unused `departments` rows.

**Response shapes:** offering rows add `departmentsInUse: string[]` (subset of `departments`). `saveProgram` keeps its existing result style and adds the code `DEPARTMENT_IN_USE` with `departments: string[]`.

**Files.** backend: `src/lib/server/catalog.ts` + test, `catalog-schemas.ts` + test, `actions.ts` tests if the result type changes. ux: `ProgramDialog.tsx`, `DepartmentCombobox.tsx` (locked state), `en.json` + `my.json` (keys under `universityWorkspace.programDialog.*` or the dialog's existing prefix). ui: look only.

**Acceptance checks:** an in-use department shows locked and cannot be removed in the dialog; a stale dialog that removes it is refused with its name and nothing changes; removing an unused department deletes only that link; a new department typed in the picker is created and linked; two departments differing only in case link to one row; the university page and the route section show the same departments after a save.

**Test data:** offering `UAT 26.3` on route `d4` at one university, one new department `UAT Dept 26.3`, one temporary `employer_departments` link only if needed to make a department in use (the lead names it and deletes it). Login `UAT_ADMIN_*`.

### Added 2026-12-14 (user, grilled mid-area): 26.4 and 26.5

**Decisions (user):**

1. **Departments page: full CRUD (A).** Sidebar item **Departments** after Universities. Table with search: name, universities, routes and in-use link counts; Add; rename (changes the name everywhere it is linked, mobile included); delete only when no offering links it (otherwise the reason); a row opens a "where it's used" modal listing universities and routes, each linking to that route's Universities section. No merge (later, if duplicates become a problem). This replaces decision 6's "no Departments page"; inline create in the offering dialog stays.
2. **No offering "program name" for staff (Q2 = A).** Program types (Caregiver…) are the real programs. The offering's own name (`programs.name` via `university_programs.program_id`) leaves the route Universities table and the offering dialog; the dialog shows the **program type** read-only, from the chosen route. The server fills the hidden name itself on save (route name + degree), so `program_id` stays NOT NULL and nothing is dropped. New plan labels read "University · Department" when the plan picks one, else "University · Route"; plans already sent keep their stored labels.
3. **One row per department, grouped (Q3 = A).** In the route Universities table each department is its own row; the University cell spans the offering's department rows; Visa, TOPIK, deadline, status, last checked and the row menu show once per offering, spanning the group; Edit and Retire act on the whole offering; an offering with no departments is one row with "—".

**26.4 build notes (lead, 2026-12-14, base `c4a706b`):** plans pick an offering, not a department (`student-plan.ts` label = `programs.name · track`), so the "University · Department" plan label rule is dropped. Instead the server fills the hidden name **on create only** (route English name, then " · " and the degree label when set); an edit keeps the stored name, so existing offerings, plans and task-template labels read as before. Offering rows gain `programType: { id, nameEn, nameMm } | null` (the route's); the save input no longer takes `name` (an old client's `name` is ignored). Search in the route section matches university English/Korean names and department names. Escape inside the department picker closes only the picker, not the dialog. User 2026-12-14: in the offering dialog, Program is an editable select placed before Route; Route lists only that program's routes (routes with none under "No program"); changing Program clears a route outside it; Add from a route page shows both read-only, Edit from a route page keeps both editable (26.2: an offering can move to another route). The hierarchy holds because the program still comes from the route.

**26.5 added scope (user, 2026-12-14):** link a department to universities from the Departments page. In the "Where it's used" modal, "Link to a university" picks a university and one of its live offerings (Route · Degree); a link no plan or employer uses can be unlinked. Each link or unlink bumps the offering version and writes offering history, like the offering dialog. Actions `linkDepartment` and `unlinkDepartment`; refusals STALE, NOT_FOUND, IN_USE, ALREADY_LINKED, LIMIT (20 per offering), INVALID. Kept from the user's other 26.5 asks: the compact offering dialog with full names (opt-in `wrap` on the shared picker) and university-page offering cards with always-visible details.

**Area review pass (user, 2026-12-15):** the department modal is named **Linked universities** (was "Where it's used") and lists links as a table: University, Route, Degree, Visa, Program (type), Status (Retired, In use), Unlink; links carry `visaId`. A small "Link to a university" button sits on the right of the header; search (university or route) and filters (Program, Route, Status) filter the loaded links client-side; Program and Route are connected (a program limits the routes, a route sets its program); the dialog has a fixed size (width up to `max-w-5xl`, height `min(40rem, 90dvh)`) so loading, empty, filtered and full states never resize it; skeleton rows while loading; compact table density; the table scrolls inside. Departments stays in the sidebar after Universities.

**26.4 review calls (lead, 2026-12-14):** the built name is capped at 120 characters (`programs.name` is varchar(120)) and uses English degree words (Language, Associate, Bachelor, Master, PhD), e.g. "D-4 Language Program · Bachelor"; an edit that changes the route or degree rebuilds the name, other edits keep it; create (or an edit moving onto it) refuses a second live offering with the same university, route and degree (`DUPLICATE_OFFERING`); degrees sort by level. The university page titles an offering "Route · Degree" so offerings on one route stay distinct. Restore does not check for a duplicate live offering, and existing live duplicates stay editable (only a move is checked); accepted.

**26.5 build notes (lead, 2026-12-14; base = the 26.4 commit).** No schema change: `departments` is `(id, name UNIQUE)` with no version column, so rename uses a compare-on-name check (`UPDATE … WHERE id = $id AND name = $expectedName`) instead of a version; zero rows → `STALE` with the current name. Unique case-insensitive is enforced in the action (`lower(name)` match on another id → `DUPLICATE_NAME`), like university names (17.3). Delete is one statement `DELETE … WHERE id AND name = $expectedName AND NOT EXISTS (links)`; a link created in between → `IN_USE` (FK 23503 backstop). Names trimmed, 1–160 characters (the column is `varchar(160)`), no line breaks or control characters. History: none for departments (no table; the server logs `catalog.department_* actor=`), offering history keeps names as they were.

- Page `/departments`, sidebar item after Universities (lucide `Shapes` or similar). Table, server-paged (5/10/25/100, default 10 here is fine — follow `data-fetching.md`), search by name, sort A–Z; columns: Department, Universities (count), Routes (count), In use (links used by a plan or employer), menu (Rename, Delete when no links).
- **Add department:** name only. **Rename:** dialog with the name; changes it everywhere (mobile reads department names in recommendations and plans — that is the intent). **Delete:** only with 0 offering links; otherwise the menu item shows the reason.
- **Where it's used:** clicking a row opens a modal: each linked offering as university → route (program type), each with a link to `/routes/<routeId>` Universities section and to the university page; in-use links marked.
- API: `GET /api/universities/departments?q&page&pageSize` keeps answering the picker's plain list when called without paging params (the dialog's `DepartmentCombobox` uses it), and returns `{ rows: [{ id, name, universityCount, routeCount, inUseCount, linkCount }], total, page, pageSize }` with paging params; `GET /api/universities/departments/[id]` → `{ department: { id, name }, links: [{ offeringId, universityId, universityName, routeId, routeName, programType: { id, nameEn, nameMm } | null, inUse }] }`. Actions: `createDepartment({ name })`, `renameDepartment({ id, expectedName, name })`, `deleteDepartment({ id, expectedName })` → `{ ok: true } | { ok: false, code: "DUPLICATE_NAME" | "STALE" | "IN_USE" | "NOT_FOUND" | "INVALID" }`.

**Lead's calls (low stakes):** the university page's own offerings table also drops the program name and shows route and program type (no grouping there). Search in the route section matches university and department names (no longer program names). Departments page pages and searches on the server like other catalog tables.

| Step | Platform | Scope |
|---|---|---|
| 26.4 | Admin | Route Universities table: grouped department rows, program type, no program name; dialog without the name field, program type read-only; server auto-fills the name; plan label rule; university page drops the name |
| 26.5 | Admin | Departments page: list, search, add, rename, delete-if-unused, where-used modal; sidebar item |

### SQL (draft, applied by hand after security reviews it; dry run rolled back first)

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE program_types (
  id          text PRIMARY KEY,
  code        text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{1,30}$'),
  name_en     text NOT NULL CHECK (name_en = btrim(name_en) AND length(name_en) BETWEEN 1 AND 120 AND name_en !~ '[\r\n]'),
  name_mm     text CHECK (name_mm IS NULL OR (name_mm = btrim(name_mm) AND length(name_mm) BETWEEN 1 AND 120 AND name_mm !~ '[\r\n]')),
  active      boolean NOT NULL DEFAULT true,
  sort_order  integer,
  version     integer NOT NULL DEFAULT 1,
  updated_by  integer REFERENCES users(id) ON DELETE NO ACTION,
  updated_at  timestamptz,
  CONSTRAINT program_types_name_en_first CHECK (name_mm IS NULL OR name_en IS NOT NULL)
);

INSERT INTO program_types (id, code, name_en, sort_order) VALUES
  ('caregiver','caregiver','Caregiver',1),
  ('E-7-M','E-7-M','E-7-M job track',2),
  ('root','root','Root industry',3),
  ('metro','metro','Regional visa',4),
  ('GKS','GKS','GKS scholarship',5),
  ('general','general','General',6);

ALTER TABLE routes
  ADD COLUMN program_type_id text REFERENCES program_types(id) ON DELETE NO ACTION,
  ALTER COLUMN program_type DROP NOT NULL;

UPDATE routes SET program_type_id = program_type;   -- ids equal the codes
-- check: every route got a program (9 of 9), none null
COMMIT;
```

The dry run compares the nine routes' `program_type` text to the joined code, and to the sheet.

### Files (one editor each; the lead writes them into the shared notes and checks for overlap before building)

| Owner | Files |
|---|---|
| backend (telent-os) | `prisma/schema.prisma` (`db pull`), `src/lib/server/catalog.ts` + test (`listProgramTypes`, `getProgramType`, `saveProgramType`, `createProgramType`, `deleteProgramType`, `setRouteProgram`; route reads accept null program), `catalog-schemas.ts` + test (program type schemas; drop `routeProgramTypes`), `catalog-routes.ts` + test, `actions.ts` + tests, new `src/app/api/universities/program-types/route.ts` and `[programTypeId]/route.ts`; later `listPrograms` filtered by route (26.2), department create and removal rule (26.3) |
| backend (meetta-v3) | `prisma/catalog.prisma` (new model, `Route.programTypeId`, `programType` optional), `docs/sql/26.1-program-types.sql`, `docs/database.md`; import plan keeps writing `program_type` text |
| ux | `src/app/(workspace)/programs/` (page for the type table), new `ProgramTypesView.tsx` and detail modal, `RouteSettingsView.tsx`, `RouteIdentityFields.tsx`, `RouteAddDialog.tsx`, `route-form.ts`, route detail Universities section (reusing `ProgramsView.tsx` parts and `ProgramDialog.tsx`), `AppSidebar.tsx`, `en.json` + `my.json` |
| ui | look only: screenshots of `/programs`, the detail modal and a route's Universities section at 1280 and 375 px, both languages, light and dark |

**Access:** every staff member (`admin`, `super_admin`), `requireStaff()`, zod validation, unique `code`, optimistic `version`, as in 25.1. Staff-only data stays out of mobile; mobile does not read `program_types`.

**Acceptance checks (draft):**

- [ ] The sheet's nine routes sit under the six programs exactly as in decision 7; counts match.
- [ ] Add, edit and deactivate a program; delete works only with no routes and is hidden otherwise with the reason.
- [ ] Connect a route from the program modal; it shows "In <program>" elsewhere; moving removes it from the old one; `routes.program_type` text matches the code after each change.
- [ ] A route with no program shows "No program", still matches on mobile, and saves without a program type.
- [ ] Add route has no Program type field; a duplicate route code and a stale version are refused.
- [ ] Route detail Universities lists only that route's offerings; add, edit, retire, restore as in 24.1; a university on two routes shows on both.
- [ ] Department picker creates a new department inline; removing a used link is refused with a message.
- [ ] Old `/programs` content is gone; sidebar order is Programs, Routes, Universities; English and Myanmar, light and dark, 1280 and 375 px.
