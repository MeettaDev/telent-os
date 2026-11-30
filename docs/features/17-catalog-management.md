# 17 — Catalog management

> Area direction set in the 2026-11-30 area 14 grill; each step still gets its own /grill-me before building.

Platform: Admin (`telent-os`), plus the catalog import script in `meetta-v3` · Other side: [mobile university catalog](../../../meetta-v3/docs/features/00-university-catalog.md)

## Goal

Staff maintain the university catalog (universities, programs, departments, fields, visa mapping) and the route matching settings in the shared database, so recommendations (14) and plans (04) use staff-maintained data. The one-time sheet import (mobile 14.1) seeds it; after that the admin owns it.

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

### 17.1 Catalog read-only

- Universities list and detail, each university's programs (route, degree, departments, fields, TOPIK, bank proof, deadline, confirmed / needs check, last checked), and a Routes list. Same rows mobile reads.
- Programs needing a check, and programs with no fields, are highlighted.

**Access:** every staff member (`admin`, `super_admin`) can view; nobody edits in 17.1. Each page calls `requireStaff()`; students and signed-out users never reach it.

**Screens** (sidebar entry stays "Universities"; two tabs at the top: Universities | Routes):

- `/universities` (Universities tab): search by English name, Korean name or city; filter chips with counts: All, Needs check (has an unconfirmed program), No fields (has a program with no fields). Columns: University (name link, Korean name, city), Region (Capital / Regional, plus a "Regional visa" badge), Routes (one badge per route it offers), Programs (count), Needs check (count). Rows with a program needing a check are tinted. Existing client-side `Pagination`. 80 rows today.
- `/universities/[universityId]`: facts card (Korean name, city, region, ownership, regional visa university) and a Programs table: route, degree, departments, fields ("All fields" badge when none), TOPIK (requirement text, else the minimum), bank proof (the program's KRW amount, else the route's amount marked "route"), deadline and rounds, Confirmed / Needs check badge, last checked, with source and note under the row. Unconfirmed and no-field rows are highlighted. A non-numeric or unknown id shows the not-found page. No edit buttons and no students panel.
- `/universities/routes` (Routes tab): one row per route in `sort_order`: route name, active, shown for (education levels), min TOPIK, bank proof (regional / capital), programs, universities, needs check. A route with no programs (D-4 today) is highlighted with "No programs, hidden on mobile".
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

### 17.3 University and program editing

- Edit university facts (names, city, region, public/private, regional visa university), programs (route, visa, degree, departments, fields, TOPIK, bank proof, tuition, deadline, rounds, source, confirmed, checked date, note). Add a program; retire rather than delete a program that a plan or saved university references.
- Image upload is not part of this step (decided 2026-11-30: placeholder for now, upload later).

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
| `saveCurrencyRate` | 17.2 | `{ currency, perKrw }` | `{ updatedAt }` · `INVALID` |
| `saveUniversity` | 17.3 | `{ id?, expectedVersion?, fields }` | `{ id, version }` · `STALE_VERSION`, `DUPLICATE_NAME`, `INVALID` |
| `saveProgram` | 17.3 | `{ id?, universityId, expectedVersion?, program }` | `{ id, version }` · `STALE_VERSION`, `INVALID` |

**Open (17.2 grill):** the preview must run the exact mobile matching function. Options: call a mobile endpoint with the service token, or share the pure function as a package or copy kept in sync by tests.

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

## Links

- [Mobile 14 Recommendations](../../../meetta-v3/docs/features/14-recommendations.md) · [Mobile 00 catalog](../../../meetta-v3/docs/features/00-university-catalog.md) · [04 Send plan](04-send-plan.md)
- `meetta-v3/prisma/import-university-catalog.ts`
