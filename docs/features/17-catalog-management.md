# 17 — Catalog management

> Area direction set in the 2026-11-30 area 14 grill; each step still gets its own /grill-me before building.

Platform: Admin (`telent-os`), plus the catalog import script in `meetta-v3` · Other side: [mobile university catalog](../../../meetta-v3/docs/features/00-university-catalog.md)

## Goal

Staff maintain the university catalog (universities, programs, departments, fields, visa mapping) and the route matching settings in the shared database, so recommendations (14) and plans (04) use staff-maintained data. The one-time sheet import (mobile 14.1) seeds it; after that the admin owns it.

> 2026-12-14: an all-programs page is planned as area [24](24-programs.md), and add/edit of routes as area [25](25-route-management.md). Program add, edit and retire already exist per university (17.3).

## Current state (from code)

- Routes `universities/` and `universities/[universityId]` → `UniversitiesView.tsx`, `UniversityDetail.tsx`, `UniversityDialogs.tsx` (create/edit university, add program; no delete).
- Store `src/features/universities/stores/universities-store.ts`, localStorage key `meetta-universities-v1`, seeded from `mocks/university-data.ts` (e.g. `kunjang`). Schema in `university-record.ts`: name, city, summary, intake, application window, TOPIK, bank proof, `checkedOn`/`source`/`guidelineUrl`, milestones, requirements, contacts, programs (track, visa, length, seats, career), student `assignments`, version `history`. Optimistic version check (`stale`) and duplicate-name check. Status `draft | verified | recheck` (6 months after `checkedOn`).
- Mobile reads the catalog from `universities` (`catalog_key`, `catalog_details` jsonb) joined to `routes` (`meetta-v3/server/catalog/universities.ts`, `GET /api/universities`). The 12 listings were published from mobile fixtures by `meetta-v3/prisma/import-university-catalog.ts`, a repeatable import that removes or retires non-fixture rows.
- `catalog_details` fields (location, ownership, region, majors, program, tuition, financialProof) differ from the admin record fields.
- Offerings live in `university_programs`, `departments`, `university_assignments`. The live Hanyang D-2 offering has no visa; the import links a visa only for D-4.
- The consultation plan fixture names schools outside the catalog (for example Kunjang University College).

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here. Area [14](../../../meetta-v3/docs/features/14-recommendations.md) comes first: it fixes the catalog schema, imports the data sheet once (the old 17.2 "one-time seed"), and makes mobile read the real catalog.

| Step | Platform | Scope |
|---|---|---|
| 17.1 | Admin | Universities, programs and routes from the real catalog (read-only) |
| 17.2 | Admin | Route matching settings editor with preview and zero-routes warning; MMK rate |
| 17.3 | Admin | Edit universities and programs (fields, departments, confirmed / needs check) with optimistic versions |
| 17.4 | Admin | University page data: intake dates, documents and legalization, internal contacts, guideline PDF link, version history (schema + editing) |
| 17.5 | Admin | Bulk upload of new universities and their programs from a CSV, Excel or JSON file (column mapping, preview, duplicate checks, all or nothing), and export of the whole catalog in the same three formats |

### 17.1 Catalog read-only

- Universities list and detail, each university's programs (route, degree, departments, fields, TOPIK, bank proof, deadline, confirmed / needs check, last checked), and a Routes list. Same rows mobile reads.
- Programs needing a check, and programs with no fields, are highlighted.

**Access:** every staff member (`admin`, `super_admin`) can view; nobody edits in 17.1. Each page calls `requireStaff()`; students and signed-out users never reach it.

**Screens** (sidebar entry stays "Universities"; two tabs at the top: Universities | Routes):

- `/universities` (Universities tab): search by English name, Korean name or city; filter chips with counts: All, Needs check (has an unconfirmed program), No fields (has a program with no fields). Columns: University (name link, Korean name, city), Region (Capital / Regional, plus a "Regional visa" badge), Routes (one badge per route it offers), Programs (count), Needs check (count). The Needs check count shows as a warning badge. Server paging with the shared `Pagination` (5 / 10 / 25 / 100 rows, default 10). 80 rows today.
- `/universities/[universityId]`: facts card (Korean name, city, region, ownership, regional visa university) and a Programs table: route, degree, departments, fields ("All fields" badge when none), TOPIK (requirement text, else the minimum), bank proof (the program's KRW amount, else the route's regional amount marked "route, regional"), deadline and rounds, Confirmed / Needs check badge, last checked, with source and note under the row. Rows use the shared table styles; the Needs check and "All fields" badges carry the highlight. A non-numeric or unknown id shows the not-found page. (Superseded in the area 17 UAT: the page now follows the user's layout with Programs, Intake, Requirements, Students, Contacts and History; see the decisions.)
- `/universities/routes` (Routes tab; moved to its own sidebar page `/routes` in the area 17 UAT): one row per route in `sort_order`: route name, active, shown for (education levels), min TOPIK, bank proof (regional / capital), programs, universities, needs check. A route with no programs shows a "No programs, hidden on mobile" badge, an inactive route "Inactive, hidden on mobile". Server paging as on the Universities tab.
- Empty values show "—". Dates are plain dates shown as stored (no timezone shift). Amounts are KRW with thousands separators. Route, degree, region, ownership and education labels are keys in `en.json` and `my.json`; catalog names and staff-entered text show as stored.

**Files (telent-os only; one editor each):**

| Owner | Files |
|---|---|
| backend | `prisma/schema.prisma` + `src/lib/server/generated/` (`prisma db pull` + generate, no schema change), new `src/lib/server/catalog.ts` + `catalog.test.ts` (`listUniversities`, `getUniversity`, `listRoutes`, all read-only) |
| ux | `src/app/(workspace)/universities/**` (pages, layout, loading, new `routes/`), `src/features/universities/**` (views, tabs, types; deletes the mock data, the localStorage store, `university-record.ts`, `UniversityDialogs.tsx`, `UniversityStatus.tsx`), `src/common/i18n/dictionaries/en.json` + `my.json` |
| ui | shared components only if a tab strip is missing (`src/common/components/`); screenshot review of the three screens |

**Acceptance checks:**

- [ ] The Universities tab lists 80 universities, none twice, and the same university and program rows mobile reads (`meetta-v3/server/recommendations/repository.ts`).
- [ ] The Needs check chip shows 41 universities (49 programs across the Routes tab); No fields shows the 2 universities with GKS-U programs that have no fields; both kinds of program are highlighted on the detail page.
- [ ] Routes tab shows the 9 routes with program counts matching the database; D-4 shows "No programs".
- [ ] A signed-out visit to any of the three pages redirects to sign-in; a staff `admin` and a `super_admin` both see them; no edit control exists.
- [ ] `/universities/abc` and `/universities/999999` show not-found.
- [ ] A last-checked date stored as 2026-09-25 shows as 25 Sep 2026 in both languages.
- [ ] The mock data, localStorage store and dialogs are deleted; nothing imports them.
- [ ] typecheck, lint, test, build pass.

### 17.2 Route matching settings

- Per route: active, education levels (checkboxes), min TOPIK, boost goals, boost fields, min grades (HS and university), sort order, fixed tags (`route_tags`, EN + MM, tone).
- **Preview**: staff pick sample answers and see the routes and universities a student would get, from the same server function mobile uses (`meetta-v3`, area 14).
- **Coverage warning** on save: if any education × Korean combination would get zero routes, warn; staff can still save.
- Currency rate (`currency_rates`, MMK per 1 KRW), editable with author and date.
- Answer option codes come from the shared fixed list (UI answer options); they are not edited here.

**Access:** every staff member (`admin`, `super_admin`) can view and save route settings, tags and the MMK rate. Every save records the author and time. Server Actions check `requireStaff()` and validate with zod.

**Schema (additive, `meetta-v3/prisma`, applied by hand after security reviews it):**

```sql
ALTER TABLE routes
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN updated_by integer REFERENCES users(id),
  ADD COLUMN updated_at timestamptz;
```

`currency_rates` already has `updated_at` and `updated_by`. Tags are saved with their route in one transaction and bump the route's version.

**Matching change (both repos, decided 2026-11-30):** Results become dynamic. Every route that fits the student shows, ranked, with no top-4 cap. A route with no programs at all is no longer hidden; its school list says "Schools coming soon, ask your counselor". D-4 therefore shows for every student it fits (today: everyone). A route that has programs, none of which fit the student's fields, stays hidden.

**Shared matching code:** the pure matching code (`matching.ts` plus the grade list, answer codes and result types it needs) lives in one self-contained folder, byte-identical in both repos: `meetta-v3/shared/matching/` and `telent-os/src/shared/matching/`. A test in each repo compares the two folders and fails when they differ (it skips when the sibling repo is not checked out next to it; `shortcut: only enforced in this workspace, move to a shared package if the repos split`). The mobile handler and the admin preview both call it.

**Screens:**

- Routes tab: each row links to `/universities/routes/[routeId]`. Above the table, an MMK rate card: "1 KRW = 3.0 MMK, updated by … on …" with an Edit dialog (`saveCurrencyRate`, positive number).
- `/universities/routes/[routeId]`: one form: active, education levels (checkboxes), min TOPIK, boost goals, boost fields (checkboxes from the shared codes and `fields`), min grade HS and university (selects, empty = none), sort order, tags (label EN, label MM, tone; add, remove, reorder). A Preview panel beside it: staff pick sample answers (education, goal, fields, grade, Korean level) and see the routes and universities a student would get **with the unsaved form applied**, plus any coverage warning. Save shows the warnings again; staff can still save. A stale save shows "This route changed. Reload to see the latest" and keeps the form.
- Mobile Results and the schools screen handle any number of routes and a route with no schools (the empty line above).

**Coverage check:** for every education level the app offers, with field "any" and grade "Not sure", run matching with the draft settings; an education level that gets zero routes is listed as a warning. (Korean level never filters routes, it only changes pills, so it is not part of the check.)

**Files (one editor each):**

| Owner | Files |
|---|---|
| backend (meetta-v3) | the SQL above (applied after security review) + `prisma/catalog.prisma` `Route` model, `shared/matching/**` (moved from `server/recommendations/matching.ts` and what it imports; old imports updated), the sync test, `server/recommendations/*` (handler, repository, tests), `docs/database.md` |
| backend (telent-os) | `npm run db:pull`, `src/shared/matching/**` copy + sync test, `src/lib/server/catalog.ts` (route detail read, catalog loader for the preview in the mobile `Catalog` shape), `src/features/universities/actions.ts` + tests (`saveRouteSettings`, `previewRecommendations`, `saveCurrencyRate`), route handler for one route, schemas |
| ux | admin: route detail page and form, preview panel, rate card and dialog, Routes tab links, `queries.ts` keys, dictionaries. Mobile: Results and schools screen for many routes and no schools, `src/i18n/locales/en.json` + `mm.json` |
| ui | screenshot review where a signed-in screen can be reached; otherwise at UAT |

**Acceptance checks:**

- [ ] The SQL is applied in one transaction; existing route rows get `version = 1`; both Prisma schemas match the live table.
- [ ] Both repos' sync tests pass, and editing one copy makes them fail.
- [ ] Mobile matching returns every fitting route (more than 4 when more fit) and keeps D-4 with no universities; mobile tests cover both.
- [ ] Changing a route's education levels changes the preview before saving, and the student's next result after saving.
- [ ] A draft that leaves some education level with zero routes shows the warning in the preview and after save; the save still goes through.
- [ ] Two staff saving the same route version: the second gets `STALE_VERSION`, and nothing is overwritten.
- [ ] Invalid input (unknown education or field code, TOPIK outside 0–6, empty tag label, rate ≤ 0) is rejected with `INVALID`; a signed-out or student caller is rejected.
- [ ] Saving the MMK rate changes the bank-proof pill amount on the next mobile result, and the card shows the author and date.

### 17.4 University page data

- Intake dates (application window, interview, result, tuition deadline, certificate of admission, orientation and start), documents and legalization, internal contacts, the guideline PDF link and a before/after history for each university, shown as in the user's layout (`meetta/image.png`).

**Access:** every staff member can view and edit, as in 17.3. Nothing here is sent to students or the mobile app (contacts are internal).

**Schema (additive, `meetta-v3/prisma`, applied by hand after security reviews it):**

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE universities
  ADD COLUMN intake_label text,
  ADD COLUMN application_opens date,
  ADD COLUMN application_closes date,
  ADD COLUMN interview_note text,
  ADD COLUMN result_note text,
  ADD COLUMN tuition_deadline_note text,
  ADD COLUMN admission_certificate_note text,
  ADD COLUMN orientation_note text,
  ADD COLUMN documents text,
  ADD COLUMN legalization text,
  ADD COLUMN contact_office text,
  ADD COLUMN contact_channel text,
  ADD COLUMN contact_last text,
  ADD COLUMN guideline_url text,
  ADD CONSTRAINT universities_guideline_url_https CHECK (guideline_url IS NULL OR guideline_url ~ '^https://'),
  ADD CONSTRAINT universities_application_window CHECK (application_closes IS NULL OR application_opens IS NULL OR application_closes >= application_opens);
CREATE TABLE university_histories (
  id bigserial PRIMARY KEY,
  university_id bigint NOT NULL REFERENCES universities(id),
  university_program_id text REFERENCES university_programs(id),
  before jsonb,
  after jsonb NOT NULL,
  changed_by integer NOT NULL REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX university_histories_university_idx
  ON university_histories (university_id, changed_at DESC, id DESC);
COMMIT;
```

**History (user's call):** every successful save writes one `university_histories` row in the same statement as the change: `before` is the record as it was, `after` is the record as saved. A created record has `before = NULL` and `after` = the new record. University saves store the university's columns; program saves, retire and restore store the program (with its department names and field codes) and set `university_program_id`. Nothing else goes in the row. `changed_by` comes from the session. Changes before 17.4 have no rows (no backfill). `before`/`after` are built from an explicit column list (never `row.*`), and `university_id` on program rows comes from the program row in the same statement. History is permanent, so Contacts hold office-level contacts, not a named person's phone or email (the dialog says so).

**Screens:**

- University page header: "Open guideline PDF" (opens the link in a new tab) when a link is set; Edit opens the university dialog.
- One compact university dialog (also used by Add university) with sections: University (names, city, region, ownership, regional visa), Intake (label, application opens and closes as dates, interview, result, tuition deadline, certificate of admission, orientation and start as short notes), Requirements (documents, legalization), Contacts (office, channel, last contact; marked internal), Guideline (an https link). Same stale, duplicate-name and error handling as 17.3.
- Intake card: "<label> intake" with the six rows from the image; dates in the app's format ("1 Nov 2026 – 15 Jan 2027"); a chip "by <closing date>" on the application row (the other rows are text notes, so they get no date chip). The circled checklist-step chips wait for area 06. Empty values show "—"; no intake at all keeps the empty state.
- Requirements card: Documents and Legalization from the new columns.
- Contacts card (Internal badge): office, channel, last contact.
- History card: newest first, 10 at a time with "Show more": "Created" for a row with no `before`; otherwise the changed fields as "<label>: <before> → <after>" (amounts in KRW, dates as elsewhere), with the program name for program rows, the editor and the Myanmar-time date.

**Files (one editor each, fresh team):**

| Owner | Files |
|---|---|
| backend (meetta-v3) | the SQL above (after security review) + Prisma models, `docs/database.md` |
| backend (telent-os) | `npm run db:pull`; `catalog.ts` (new university columns in the detail and `saveUniversity`; history rows written inside every save, retire and restore statement; a paged history reader), `catalog-schemas.ts`, `catalog-routes.ts` + `GET /api/universities/[id]/history?page=`, tests, a local Postgres run |
| ux | `UniversityDialog.tsx` (all sections, compact), `queries.ts` (history query, invalidation), dictionaries |
| ui | `UniversityDetail.tsx` (header link, Intake, Requirements, Contacts and History cards), and the visual review of the dialog |

**Acceptance checks:**

- [ ] The SQL is applied in one transaction; both Prisma schemas match.
- [ ] Editing a university's intake, requirements, contacts or link saves with version + 1 and shows on the page; the guideline button opens the link.
- [ ] Each save, retire and restore writes exactly one history row with the right `before` and `after`; a new university or program has `before = NULL`; a failed or stale save writes none.
- [ ] The History card shows the changed fields as before → after, "Created" for new records, and pages with "Show more".
- [ ] Invalid input (a non-https link, closes before opens, over-long text) is rejected; signed-out and student callers are rejected; nothing new reaches the mobile app.
- [ ] ui and ux test the page and the dialog with agent-browser in both languages and themes before review.

### 17.3 University and program editing

- Edit university facts (names, city, region, public/private, regional visa university), programs (route, visa, degree, departments, fields, TOPIK, bank proof, tuition, deadline, rounds, source, confirmed, checked date, note). Add a program; retire rather than delete a program that a plan or saved university references.
- Image upload is not part of this step (decided 2026-11-30: placeholder for now, upload later).

**Access:** every staff member (`admin`, `super_admin`) can add and edit universities and programs, and retire or restore programs. Every save records the editor and time and logs one line (`shortcut:` until feature 15's audit table). Server Actions check `requireStaff()` and validate with zod.

**Schema (additive, `meetta-v3/prisma`, applied by hand after security reviews it):**

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE universities
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN updated_by integer REFERENCES users(id),
  ADD COLUMN updated_at timestamptz;
ALTER TABLE university_programs
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN updated_by integer REFERENCES users(id),
  ADD COLUMN updated_at timestamptz,
  ADD COLUMN retired_at timestamptz,
  ADD COLUMN retired_by integer REFERENCES users(id);
COMMIT;
```

**Retiring (user's call):** there is no delete. Retiring sets `retired_at` and `retired_by`; restoring clears them. A retired program is hidden from mobile Results, school lists, saving and new plans (every catalog read in both repos filters `retired_at IS NULL`, including the shared matching loader). The admin still shows it on the university page with a "Retired" badge and leaves it out of the list and route counts.

**Screens:**

- Universities tab: an "Add university" button opens a dialog (English name, Korean name, city, region, ownership, regional visa university). A name that already exists (case-insensitive) is rejected with `DUPLICATE_NAME`. Saving opens the new university's page.
- University page: an "Edit" button on the facts card (same fields, version-checked), an "Add program" button, and per program row "Edit", plus "Retire" (with a confirm dialog) or "Restore".
- Program dialog: program name, route, visa (from `visas`, or none), degree, departments (free text list; each name links to an existing `departments` row case-insensitively or creates one), fields (checkboxes from the shared field codes; none = all fields), TOPIK requirement text and minimum, bank proof, tuition, application fee (KRW), deadline (date), rounds, selection, source, note, confirmed, checked date. Ticking "confirmed" fills the checked date with today's Myanmar date when it is empty; staff can change it.
- A stale save shows "This record changed. Reload to see the latest" and keeps the dialog open.
- Changing a program's route keeps its id, but a student's earlier save of that university under the old route no longer matches and is trimmed on their next Finish (the same accepted shortcut as deactivating a route). A department link used by a plan's assignment stays linked when removed in the dialog (`shortcut:` until 04 decides how staff see that).

**Files (one editor each):**

| Owner | Files |
|---|---|
| backend (meetta-v3) | the SQL above (after security review) + `prisma/` models, `retired_at IS NULL` in every mobile catalog read (`server/recommendations/repository.ts`, the save-university check, `GET /api/universities`), tests, `docs/database.md` |
| backend (telent-os) | `npm run db:pull`, `src/lib/server/catalog.ts` (reads exclude retired programs from counts and the matching loader; the detail includes them with `retiredAt`; edit reads), `actions.ts` + tests (`saveUniversity`, `saveProgram`, `retireProgram`, `restoreProgram`), schemas, `program_id` generation (a stable slug, never reused) |
| ux | the Add university dialog, the university Edit dialog, the program dialog, retire/restore, the detail page buttons and badges, `queries.ts` invalidation, dictionaries |

**Acceptance checks:**

- [ ] The SQL is applied in one transaction; existing rows get `version = 1`; both Prisma schemas match the live tables.
- [ ] Adding a university with a new name works and opens its page; an existing name (any case) gets `DUPLICATE_NAME`.
- [ ] Editing a university or program saves with version + 1 and the editor; two staff saving the same version: the second gets `STALE_VERSION`, and nothing is overwritten.
- [ ] Adding a D-4 program to Yonsei makes D-4 show Yonsei on mobile after the next Finish, and the D-4 "Schools coming soon" line goes away.
- [ ] Retiring a program hides it from mobile Results and the admin counts, and keeps it on the admin university page as Retired; restoring brings it back.
- [ ] Setting ownership on universities makes the mobile Public/Private tabs appear once a route's schools have it.
- [ ] Invalid input (empty name, unknown route, visa or field code, negative amounts, TOPIK outside 0–6) is rejected with `INVALID`; signed-out and student callers are rejected.
- [ ] Rerunning the import (`npm run db:catalog`) still refuses to write, so staff edits stay.

### 17.5 Bulk university upload and export

- Staff upload a CSV, Excel (`.xlsx`) or JSON file they prepare themselves to add **new** universities with their programs, departments and fields in one go. The upload never updates existing rows and never creates routes; a program points to an existing route by code.
- Staff export the whole catalog in the same three formats and the same column shape.
- No schema change; `telent-os` only.

**Formats (user's call): csv, xlsx, json, both ways.** A JSON file is an array of objects, one per program row, keyed by column name; Departments and Fields may be an array or a text cell. JSON keys go through the same mapping step as headers.

**Export (user's call: whole catalog, import shape):** an "Export" button next to "Upload universities" with a format choice (csv, xlsx, json). One row per live program with the university columns repeated; departments and fields joined with `; ` (arrays in JSON); a university with no live programs gets one row with blank program columns; retired programs are left out. Every staff member can export (`GET /api/universities/export?format=csv|xlsx|json`, staff guard, `Cache-Control: no-store`, `Content-Disposition: attachment; filename="meetta-universities-YYYY-MM-DD.<ext>"`). Text cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` in csv so a spreadsheet never runs them as formulas (xlsx string cells never run, so no prefix); the reader strips that one `'` again, so an export round-trips unchanged. Re-uploading an export fails by design (every name exists): upload only adds.

**Access:** every staff member (`admin`, `super_admin`) can upload, as with Add university in 17.3. Both Server Actions check `requireStaff()`. Each created university and program writes one `university_histories` row (`before = NULL`), as a single save does.

**File shape:** one row per program; the university columns repeat on each of its rows. A row whose program columns are all blank adds the university with no programs. Columns are the 17.3 dialog fields:

| Group | Columns (✱ = required) |
|---|---|
| University | University name ✱, Korean name, City, Region ✱ (`capital` / `regional`), Ownership (`public` / `private`), Regional visa (yes / no) |
| Program | Program, Route (route code: `care`, `care_ba`, `e7m`, `root`, `metro`, `d4`, `d2`, `gks_g`, `gks_u`), Visa (`visas.code`), Degree, Departments, Fields, TOPIK requirement, Min TOPIK, Bank proof (KRW), Tuition (KRW), Application fee (KRW), Deadline (`YYYY-MM-DD`), Rounds, Selection, Length, Seats, Source, Note |

**Reader rules:**

- **Column mapping (user's call):** staff's own headers map to these fields. The dialog pre-guesses from the header names (case, spaces and punctuation ignored, plus common aliases), and the last mapping is remembered in this browser (`localStorage`, convenience only). Any column can be set to Ignore. Departments and Fields can each map to one or more columns (for example `Dept 1`, `Dept 2`).
- **Lists:** a Departments or Fields cell splits on new line or `;` only (department names may hold `,` or `/`, e.g. "Department of Smart CAD/CAM"); a JSON array item is never split.
- **Merging:** rows with the same university + route + program merge their departments and fields, so a file with one department per row works too (every row stays complete, so sorting the sheet is safe).
- **Fields:** by code or English label, any case (`nurse`, `Nursing`). An unknown value is an error with a "did you mean" hint.
- **Departments:** linked by name case-insensitively to `departments`, created when new (as in the 17.3 dialog). A new department is a warning ("new" badge), not an error, so typos are visible before upload.
- Values pass the same zod rules as the 17.3 dialogs. Uploaded programs start `confirmed = false` (Needs check).

**Errors that block the upload** (all or nothing: one error left means nothing is written):

- The university name already exists in the database (case-insensitive), user's call: no duplicate university rows.
- The same university + route + program + department appears twice in the file.
- The same university has different university facts on two rows.
- An unknown route, visa or field; a missing required value; anything the 17.3 checks reject.
- More than 1,000 non-blank rows, a file over 2 MB, a file that is not `.csv`, `.xlsx` or `.json` (or JSON that is not an array of objects), or a required field left unmapped.

**Screens:**

- Universities tab: an "Upload universities" button next to "Add university".
- One wide dialog in the `UniversityDialog` style with three stages:
  1. **File:** a drop zone or file picker (`.csv`, `.xlsx`, `.json`), plus "example.csv", "example.xlsx" and "example.json" download links, each with the two example rows below.
  2. **Map:** one line per column in the file: its header, a sample value, and a dropdown of our fields (or Ignore). Next stays disabled until University name and Region are mapped.
  3. **Preview:** counts (universities, programs, errors, warnings), then one line per program with its merged departments and fields as chips. Error lines come first, in red, with the reason; new departments carry a "new" badge. Upload stays disabled while any error remains. Back returns to Map without losing the file.
- After upload: a toast with the counts, the dialog closes, and the list refreshes.
- Phone width (lead's call): the dialog fills the screen; the mapping lines stack (header and sample above the dropdown); the preview table scrolls sideways inside the dialog.

**Server:**

- `readUniversityImportColumns(formData)`: file → `{ rowCount, columns: { header, sample, guess }[] }` for the Map stage (the browser never parses the file).
- `previewUniversityImport(formData)`: file + mapping → `{ counts, lines }`; reads only. Reason codes live in `src/features/universities/import/types.ts`.
- `importUniversities(formData)`: parses and checks the same file and mapping again, then writes everything in one transaction through the 17.3 writer (`programIdBase` / `freeProgramId`, department linking, history rows). The name check runs again inside the transaction; the `university_name` unique key backs it.
- `GET /api/universities/import-template?format=csv|xlsx|json`: builds the example files from the same column list as the reader and the export. The CSV starts with a UTF-8 BOM so Excel shows Korean correctly (export too).
- ExcelJS from npm (user's call, 2026-12-01) reads and writes csv and xlsx, wrapped in `src/features/universities/import/sheet-io.ts`; JSON uses `JSON.parse`/`JSON.stringify`. Not the npm `xlsx` package (stuck on 0.18.5 with known parsing vulnerabilities); the SheetJS tarball was dropped because npm `allow-remote` is off. Files are parsed on the server; the client sends the file, never trusted rows.
- **One rule source:** the column list (header, aliases, kind) lives once in `src/features/universities/import/columns.ts` and drives the template, the reader, the mapping guess and the export; value rules are the 17.3 zod schemas in `catalog-schemas.ts`.

**Example (made-up universities; also the shape of `example.csv`):**

```csv
University name,Korean name,City,Region,Ownership,Regional visa,Program,Route,Visa,Degree,Departments,Fields,TOPIK requirement,Min TOPIK,Bank proof (KRW),Tuition (KRW),Application fee (KRW),Deadline,Rounds,Selection,Length,Seats,Source,Note
Hanbit University,한빛대학교,Gwangju,regional,private,yes,Caregiver Associate Degree,care,D-2-1,Associate,Elderly Care; Social Welfare,care; nurse,TOPIK 2 or school test,2,10000000,3200000,100000,2027-01-15,"1st, 2nd",Document + interview,2 yrs,30,2027 guideline p.4,Dorm required 1st year
Daeyang Polytechnic College,대양폴리텍대학,Ulsan,regional,public,no,Industrial Technology Track,e7m,D-2-1,Associate,Automotive Engineering; Electrical Engineering; Shipbuilding,auto; elec; ship,TOPIK 3,3,12000000,2800000,80000,2027-02-10,1st,Document + interview,2 yrs,45,2027 guideline p.7,
```

The template's visa code is checked against the live `visas` table when building.

**Files (one editor each):**

| Owner | Files |
|---|---|
| backend (telent-os) | ExcelJS dependency (`package.json`, lockfile); new `src/features/universities/import/` (column list, header guessing, list splitting, merging, checks, export rows) + tests; `actions.ts` (`previewUniversityImport`, `importUniversities`); `src/lib/server/catalog-import.ts` + test (bulk create inside one transaction, reusing the 17.3 writer; export read); route handlers `src/app/api/universities/import-template/route.ts` and `src/app/api/universities/export/route.ts` + tests |
| ux | `UploadUniversitiesDialog.tsx` (File, Map, Preview stages, mapping memory), `ExportUniversitiesMenu.tsx`, the buttons on `UniversitiesView.tsx`, `queries.ts` invalidation, dictionaries (`en.json`, `my.json`, keys under `universityWorkspace.import.*` and `universityWorkspace.export.*` only) |
| ui | visual review of the dialog in both languages and themes |

**Acceptance checks:**

- [ ] All three example files download, open (csv and xlsx in Excel with Korean intact), and upload without errors (after renaming the made-up universities if they already exist).
- [ ] Export in each format holds every university once or more and every live program exactly once (row count = live programs + universities with none), no retired program, Korean intact; a name starting with `=` exports as text.
- [ ] A JSON file with arrays for Departments and Fields and one with text cells give the same preview.
- [ ] A file with its own headers maps by guess or by hand; the same headers next time need no clicks.
- [ ] One-row-per-program and one-department-per-row files give the same preview and the same rows.
- [ ] Each blocking error shows on its row and keeps Upload disabled: existing university name (any case), duplicate university + route + program + department, conflicting university facts, unknown route, visa or field, missing required value, over 1,000 rows.
- [ ] A new department shows a "new" badge but does not block.
- [ ] A failure during the write leaves nothing behind (no university, program, department or history row).
- [ ] Uploaded programs show as Needs check; each created record has one "Created" history row.
- [ ] Signed-out and student callers are rejected by both actions and the template route.
- [ ] typecheck, lint, test, build pass.

## User flow

1. Staff open Universities and see the real catalog, the same rows mobile shows.
2. Staff open Routes, change who a route is for, check the preview, and save.
3. Staff edit a university or program, or mark it confirmed after reading the new guideline; the change saves with a new version and author.
4. Mobile shows the change on the student's next Finish; the plan form (04) offers only confirmed programs.

## Data

Schema comes from [mobile 14](../../../meetta-v3/docs/features/14-recommendations.md#data) (owned by `meetta-v3/prisma`; this repo reads it with `prisma db pull`): `universities`, `university_programs` (+ new columns), `university_program_fields`, `university_program_departments`, `departments`, `routes` (+ matching settings), `route_tags`, `currency_rates`, `visas`, `fields`.

- Admin-only university fields from the old mock store (milestones, requirements, contacts, `guidelineUrl`) are not carried over unless a step grill asks for them.
- **Proposed additive** (17.3 grill): `version int`, `updated_by`, `updated_at` on `universities`, `university_programs` and `routes` for optimistic edits.

## API contract

Server Actions in `telent-os`, each behind `requireStaff()`:

| Action | Step | Input | Result / errors |
|---|---|---|---|
| `saveRouteSettings` | 17.2 | `{ routeId, expectedVersion, settings, tags }` | `{ version, warnings }` · `STALE_VERSION`, `INVALID` |
| `previewRecommendations` | 17.2 | `answers` | routes + universities, as mobile gets them |
| `saveCurrencyRate` | 17.2 | `{ perKrw }` (MMK only) | `{ updatedAt }` · `INVALID` |
| `saveUniversity` | 17.3 | `{ id?, expectedVersion?, fields }` | `{ id, version }` · `STALE_VERSION`, `DUPLICATE_NAME`, `INVALID` |
| `saveProgram` | 17.3 | `{ id?, universityId, expectedVersion?, program }` | `{ id, version }` · `STALE_VERSION`, `INVALID` |

Decided (17.2 grill): the preview runs a byte-identical copy of the mobile matching code kept in sync by tests (see 17.2). `previewRecommendations` takes `{ answers, draft? }` (draft = the unsaved route settings) and returns `{ routes, warnings }`.

## Rules and edge cases

- Edits use `expectedVersion`; a stale save is rejected, not merged.
- Stable keys (`program_id`, route code, `catalog_key`) are never repurposed; referenced programs are retired, not deleted.
- Rerunning the mobile import never overwrites staff edits.
- Only confirmed programs can be plan targets; the confirmed flag is never shown to students.
- Every program a plan can use has a route and a matching visa.

## Data gaps from the 14.1 import (to fill here)

- **D-4 Korean language has no programs**, so mobile Results hide it. Staff add real, checked language institutes (for example Yonsei KLI, Sogang KLEC, Ewha Language Center) as D-4 offerings; D-4 then appears with no code change (decided in the area 14 retro, 2026-11-30).
- **Ownership** (public/private) is empty for every university, so the Public/Private tabs stay hidden.
- **GKS-G and GKS-U minimum grades** start empty; set them from the current GKS guideline.
- **Masan University and Sahmyook Health University** have no bank proof (they show the route amount); **Mokpo Science University**'s fee is a range kept in its note.

## Mocks to delete

- `src/features/universities/mocks/university-data.ts` and the localStorage store `universities-store.ts`.

## Acceptance checks

- [ ] 17.1: Universities show the same rows as mobile; no university appears twice.
- [ ] 17.2: changing a route's education levels changes the preview and the student's next result; a save that leaves some combination with zero routes shows the warning.
- [ ] 17.2: two staff saving the same route version → the second gets `STALE_VERSION`.
- [ ] 17.3: editing a program shows on mobile after the next Finish; rerunning the import leaves the edit in place.

## Decisions from grilling

- 2026-11-30 (area 14 grill): staff control matching through per-route settings, not free-form rules; the admin owns catalog data after a one-time sheet import; program confirmation is staff-only; amounts stay in KRW with an editable MMK rate; no images yet; scholarships come with 09. Each step still gets its own grill.
- 2026-11-30 (17.1 grill): Routes is a tab on Universities (`/universities/routes`), not its own sidebar entry (user's call). Lead's calls: all staff view, nobody edits in 17.1; the mock Add/Edit dialogs and the students panel go away until 17.3 and 04; the list drops the mock intake, window and students columns; pages load data in the Server Component (as `/staffs` does) and filter client-side, since 80 rows need no server paging. Data preview: 80 universities, 144 programs, 9 routes, 49 programs need a check, 2 have no fields; ownership, visa, tags are empty and most fees, tuition and deadlines are blank (shown as "—").
- 2026-11-30 (17.1 build): `AGENTS.md` changed mid-step to require TanStack Query for server data, so the three screens read from guarded GET handlers (`/api/universities`, `/api/universities/[universityId]`, `/api/universities/routes`), pages run the guard only and the cache is kept across page switches (`staleTime: Infinity`), like `/staffs`. A program without its own bank proof shows the route's regional amount, marked "route, regional" (the only amount mobile uses). Catalog rows are parsed strictly, so one malformed row errors the page (as on mobile); revisit in 17.3 once staff can write. Dates print from the stored string with English month names in both languages. Signed-in browser checks and ui's screenshot review move to the area UAT (the user won't sign agents in).
- 2026-11-30 (17.1 follow-up, user's request via the other lead session and the new `AGENTS.md` table rules): the Universities and Routes tables page on the server (`?page&pageSize`, 5/10/25/100, default 10; Universities also takes `q` and `filter` and returns the chip counts), sit flush in their card, and use the shared row styles. Highlights move from row tints into badges. The detail programs table stays unpaged (at most 3 rows).
- 2026-11-30 (17.2 grill, user's calls): add `version`, `updated_by`, `updated_at` to `routes` for stale-save checks; the preview runs a byte-identical copy of the mobile matching code kept in sync by tests; all staff edit route settings, tags and the MMK rate; Results become dynamic: every fitting route shows (no top-4 cap) and a route with no programs (D-4 today) is no longer hidden. Lead's calls: the preview applies the unsaved form; the coverage check runs every education level with neutral field and grade (changed in review: Korean level never filters routes); the MMK rate card sits on the Routes tab; a route with no schools shows "Schools coming soon, ask your counselor" on mobile.
- 2026-11-30 (17.3 grill, user's calls): add `version`, `updated_by`, `updated_at` to `universities` and `university_programs`, plus `retired_at` and `retired_by` on programs; no delete, only retire and restore; staff can add new universities (Sogang for its language center). Lead's calls: all staff edit (as in 17.2); dialogs on the university page; departments are a free-text list linked to `departments` by name; ticking confirmed fills today's Myanmar date; retired programs are left out of every mobile read and the admin counts.
- 2026-11-30 (area 17 UAT, user's call): the university page follows the user's layout (`meetta/image.png`): header with name, a verified badge and Edit; main column Programs (name, route · visa, length, seats, student count, Add program), Intake, Requirements; side column Students, Contacts (internal), History. Sections with real data show it now (programs, requirements from the programs, students who saved the university, last change); Intake, Contacts, History and the guideline PDF wait for step 17.4, which adds their schema and editing. Until then those sections show an empty state and the PDF button is hidden.
- 2026-11-30 (area 17 UAT, user's call): Routes moves out of the Universities tabs into its own sidebar item at `/routes` (route settings at `/routes/[routeId]`); this replaces the 17.1 tab decision. API paths stay under `/api/universities/routes`.
- 2026-11-30 (17.4 grill, user's calls): one Edit button opens one compact dialog with every section; a `university_histories` table stores `before` and `after` JSON per change (`before` NULL on create). Lead's calls: typed columns for the page data; one upcoming intake per university; window dates as dates and the other intake rows as short notes; the guideline is an https link (uploads come with 07); circled checklist-step chips wait for 06; no history backfill; history covers university and program saves, retire and restore. Security review (user's OK): `changed_by` NOT NULL, plus CHECKs for an https guideline link and closes ≥ opens.
- 2026-12-01 (17.5 grill, user's calls): bulk upload adds new universities and their programs; one row per program with the dialog fields; a university name already in the database (any case) or a duplicate row blocks the whole upload; staff prepare their own file, so the dialog has a column-mapping step; the dialog copies the `UniversityDialog` style. Lead's calls: all staff upload; at most 500 rows; lists split on new line or `;` (changed in edge-cases review), and rows of the same program merge; fields by code or label; new departments are a warning; programs start as Needs check; one Created history row per record; the mapping is remembered per browser; the upload never creates routes or updates existing rows.
- 2026-12-01 (17.5 backend build, lead's calls): a third action `readUniversityImportColumns` feeds the Map stage; `CONFLICTING_PROGRAM` blocks two rows of one program with different program values; Length and Seats are saved after the 17.3 writer and are not in the history snapshot; reading is lenient (any case for region, ownership and degree; yes/y/true/1 for regional visa, blank = no; commas in amounts); a university-only row is dropped when the same university has program rows; the Server Action body limit is raised to 3 MB (`next.config.ts`) so 2 MB files arrive. `shortcut:` 500-row writes on Neon are untimed until UAT.
- 2026-12-01 (17.5 edge-cases review, lead's calls): only non-blank rows count toward 500 and a parser cap never returns a short file; the write is set-based (8 statements) so 500 programs commit in about 1–2 s, inside the 60 s transaction timeout; the csv formula prefix is stripped on read; lists split on new line and `;` only, JSON array items never; names have internal spaces collapsed; program names merge case-insensitively, university case differences stay CONFLICTING_FACTS; a repeated program row is `DUPLICATE_PROGRAM`; the client checks size and type before sending; the task-template picker refreshes after upload. `shortcut:` a department or program id created by another save during an upload fails the whole upload (WRITE_FAILED, retry by hand). Not done: tying preview and upload to a file hash (Chrome refuses a changed file; Safari risk accepted).
- 2026-12-01 (17.5 security review): blocking B1 (fix: caps before parsing (100 columns, 500 rows, ~5,000 characters per cell, first xlsx sheet only, no "did you mean" for long items) and csv/xlsx parsing in a child process (`node --max-old-space-size=128`, 10 s kill, env without secrets; a worker thread's heap limit crashed the whole server), since a small file could exhaust server memory). Accepted: the 3 MB Server Action body limit applies to every action (Next reads the body before `requireStaff()`); `shortcut:` the parse child loads `exceljs` from the app's `node_modules`, so a standalone or serverless deploy must ship it; exceljs's `uuid@8.3.2` advisory is not reachable (v4 only).
- 2026-12-01 (17.5 after review, user's call): the row limit is 1,000 non-blank rows per file (was 500); the 2 MB, 100-column and 5,000-line caps stay, and the set-based write takes the same 8 statements.
- 2026-12-01 (17.5 build start, user's calls): ExcelJS from npm (SheetJS tarball blocked by npm `allow-remote`); formats are csv, xlsx and json for both upload and export; export downloads the whole catalog in the import shape. Lead's calls: built in parallel with 18.5 in the same checkout (own files only, dictionary keys under `universityWorkspace.import.*` / `universityWorkspace.export.*`); all staff export; formula-like cells prefixed with `'`; 2 MB file cap; full-screen dialog on phones; tested with `UAT_SUPER_ADMIN_*` only (`UAT_ADMIN_*` not set).

## Links

- [Mobile 14 Recommendations](../../../meetta-v3/docs/features/14-recommendations.md) · [Mobile 00 catalog](../../../meetta-v3/docs/features/00-university-catalog.md) · [04 Send plan](04-send-plan.md)
- `meetta-v3/prisma/import-university-catalog.ts`
