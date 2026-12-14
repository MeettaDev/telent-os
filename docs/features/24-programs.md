# 24 — Programs

> Grilled 2026-12-14 (three questions, answers below). Docs await your approval; nothing built.

Platform: Admin (`telent-os`) · Other side: none (mobile already reads `university_programs`; no schema change)

## Goal

Staff see and manage every program in the catalog from one page, without opening each university first. Add, edit, retire and restore, with the same rules as 17.3.

## Current state (from code, 2026-12-14)

- Program add, edit, retire and restore exist, but only inside one university's page (`UniversityDetail.tsx`, `ProgramDialog.tsx`; actions `saveProgram`, `retireProgram`, `restoreProgram`; step 17.3). There is no page that lists all programs.
- No hard delete by decision (17.3, 2026-11-30): retiring is the delete.
- Read side: `src/lib/server/catalog.ts` has `listUniversities`, `getUniversity`, `listRoutes`; none lists programs across universities.

## Steps

| Step | Platform | Scope |
|---|---|---|
| 24.1 | Admin | Sidebar item **Programs** (`/programs`): all programs table with search, filters (route, university, Needs check, No fields, Retired), server paging; Add program (pick the university in the dialog); Edit, Retire, Restore from each row |

### 24.2 Programs list, program first

> Moved 2026-12-14 (user's call): the `/programs` page becomes the program type table in area 26, so this column work is built in 26.2 inside the route's Universities section, not here. See [26-program-hierarchy](26-program-hierarchy.md). In area 26 "program" means program type; what this doc calls a program is an **offering**.

User's ask 2026-12-14: the Programs list shows program data first (program, program type, departments) and university data later, compact and easy to scan. Existing table styles are the design. Nothing new in the database; terms are defined in [catalog-structure.md](../../../meetta-v3/docs/reference/catalog-structure.md).

**Columns, left to right (decided by the lead, low stakes):** **Program** (program name, degree under it in muted text), **Type** (program type badge, route name under it), **Departments** (first two, "+N"), **Visa**, **TOPIK**, **Deadline**, **Status** (Confirmed / Needs check / Retired, "All fields" badge when no fields), **University** (name, then city or Korean name under it; link to the university page), **Last checked**, row menu. Route stays a filter dropdown and shows as the muted line under Type; Route and Visa dropdowns and the chips are unchanged. Default sort: route sort order, then program name A to Z, then university name (it was university first).

**Search** also matches the program name, so a program is found by its own name (the 24.1 UAT noted it did not).

**Files:** backend: `src/lib/server/catalog.ts` + test (`listPrograms` sort, search by program name), `catalog-schemas.ts` + test (`programType` on the list row from `routes.program_type`). ux: `ProgramsView.tsx` (column order, Type badge, search placeholder), `en.json` + `my.json` under `universityWorkspace.programsPage` (column labels, program type labels). ui: look only. No schema change; mobile untouched.

**Build gate:** starts after the area 25 UAT ends, because that UAT still tests `/programs` and `ProgramsView.tsx` (AGENTS: pause edits to screens under UAT).

**Acceptance checks:** the first column is the program name and the university is not before Type or Departments; each row shows the route's program type; search by a program name finds it; default order is route, then program name; chips, counts, filters, add, edit and retire behave as in 24.1; fits its card at 1280 px with fewer sideways scrolls than before, and at 375 px; English and Myanmar, light and dark.

### 24.1 Programs page

Grilled 2026-12-14. Existing screens are the design: the Universities list and the Programs table on the university page are the siblings. The user gave no screenshot; ask for one of the new page before building.

**Sidebar.** New item **Programs** (`/programs`, lucide `GraduationCap`) right after Universities. Nothing else in the sidebar changes.

**Page.**

- Search by university name (English or Korean) or department. Dropdowns for Route and Visa. Status chips with counts: All, Needs check, No fields, Retired. Server paging with the shared `Pagination` (5 / 10 / 25 / 100, default 5, like every catalog table).
- Columns, compact like the university page: University (link to its page), Route, Visa, Degree, Departments, TOPIK, Deadline, Status badge (Confirmed / Needs check / Retired), Last checked, and a row menu with Edit and Retire or Restore. Retired rows show only under the Retired chip; All hides them.
- Empty values show "—". Labels are keys in `en.json` and `my.json`.

**Add program** (button above the table): opens the existing `ProgramDialog` with a searchable **University** field first (the user's call: staff choose the university, then route and visa, and the program is created). Route, visa, degree, departments, fields, TOPIK, bank proof, tuition, deadline, rounds, source, confirmed, checked date and note are the 17.3 fields, unchanged. Edit opens the same dialog, retire and restore use the 17.3 confirm and stale-version handling.

**Reuse, no new write path:** `ProgramDialog` and the three actions as they are, with the university chosen in the dialog. New read only: `listPrograms(query)` in `catalog.ts`, paged on the server like `listUniversities`. Retired programs stay hidden unless the Retired filter is on.

**Base commits:** telent-os `e78c7dd` (`dev`, 2026-12-14); meetta-v3 untouched. No other session holds uncommitted hunks in the files below (checked 2026-12-14).

**Files (telent-os only; one editor each):**

| Owner | Files |
|---|---|
| backend | `src/lib/server/catalog.ts` + `catalog.test.ts` (`listPrograms`, read only, paged in SQL or in memory like `listRoutes`), `src/features/universities/catalog-schemas.ts` + test (query and page schemas, reuse `catalogProgramSchema` fields plus university name), `src/features/universities/catalog-routes.ts` + test (`programsResponse`), new `src/app/api/universities/programs/route.ts`. Posts exact response shapes before ux and ui build. |
| ux | new `src/app/(workspace)/programs/` (`layout.tsx` like `routes/layout.tsx`, `page.tsx`, `loading.tsx`), new `src/features/universities/components/ProgramsView.tsx`, `ProgramDialog.tsx` (optional university picker when `university` is null), `src/common/components/AppSidebar.tsx` (Programs item), `en.json` + `my.json` keys under `universityWorkspace.programsPage` and `nav.programs` |
| ui | Look only: screenshot review of `/programs` and the Add dialog against Universities and the university page at 1280 and 375 px; edits only the files ux names |

**Response shape** (backend confirms before ux builds): `GET /api/universities/programs?q&routeId&visa&filter&page&pageSize` returns `{ rows, total, page, pageSize, counts: { all, needsCheck, noFields, retired }, visas: [{ id, code }] }`, each row the 17.3 program fields (`id`, `version`, route, visa, degree, departments, fields, TOPIK, deadline, confirmed, checkedAt, retiredAt) plus `universityId`, `universityName`, `universityNameKo`. `filter` is `all | needsCheck | noFields | retired`; `all` hides retired rows; counts ignore the search but follow the Route and Visa dropdowns; `visas` feeds the dropdown and the dialog.

**Access:** every staff member (`admin`, `super_admin`), `requireStaff()` on the page and every action, as in 17.3.

**Schema:** none.

**Acceptance checks (draft):**

- [ ] Each filter and chip count matches the database; Visa and Route dropdowns narrow the list.
- [ ] Add program: pick a university, route and visa, save; the row shows here and on that university's page.
- [ ] The list count equals `university_programs` rows (live plus retired with the filter).
- [ ] Add from this page shows on the university page and in mobile Results; a stale version on edit reloads and says so.
- [ ] Retire hides it from mobile and the route counts; Restore brings it back.
- [ ] Signed-out visit redirects to sign-in; both staff roles see the page.
