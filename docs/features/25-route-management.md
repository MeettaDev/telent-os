# 25 — Route management

> Grilled 2026-12-14 (five questions, answers below). Docs await your approval; nothing built. The user approved the new route-name columns on 2026-12-14.

Platform: Admin (`telent-os`) + schema in `meetta-v3/prisma` · Other side: mobile reads route names (`meetta-v3/server/catalog/universities.ts`, recommendations)

## Goal

Staff create, edit and retire routes from `/routes`, with no code change or deploy.

## Current state (from code, 2026-12-14)

- `/routes` and `/routes/[routeId]` are read-only lists and detail (17.1). The settings editor (17.2, `saveRouteSettings`) edits min TOPIK, bank proof, education levels, boost goals and fields, min grades, active.
- `routes` columns not editable today: `code`, `label_key`, `program_type`, `degrees`, `matching_rule` (json). `label_key` points at translation keys in the dictionaries, so a new route has no name.
- Other tables point at routes: `employer_routes`, `route_tags`, `consultation_outcomes`, programs. So no hard delete; use `active = false`.

## Steps

| Step | Platform | Scope |
|---|---|---|
| 25.1 | Admin + schema | Add route (code, English name, Myanmar name optional, program type, degrees, then the 17.2 settings), edit those fields, deactivate and reactivate |

### 25.1 Add and edit routes

**Schema (additive, applied by hand after security reviews it; draft):**

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE routes
  ADD COLUMN name_en text,
  ADD COLUMN name_mm text;
COMMIT;
```

Name rule: a route shows `name_en` / `name_mm` when set, else the existing `label_key` translation. Mobile and admin both read through one shared helper (mobile shows English when `name_mm` is empty, as in the Data rules). The same SQL backfills the nine existing routes from the current dictionary names (user's call: backfill all nine now), so every route is renamable the same way. Backfill text must equal the dictionary strings; the dry run compares them.

**Decisions (grilled 2026-12-14):**

1. **Matching rule.** No app code reads `routes.matching_rule`; matching runs on the settings 17.2 edits (education levels, min TOPIK, boost goals and fields, min grades). So there is no json editor. A new route stores the empty default `{}` in `matching_rule`, never shown. Staff set the rules with the settings fields and check them in the 17.2 preview.
2. **Code** is typed once on Add (lowercase letters, digits and `_`, unique, at most 30 characters) and is read-only after.
3. **Add form** has identity plus all settings: code, English name, Myanmar name (optional), program type, degrees, and every 17.2 setting (levels, TOPIK, bank proof, boosts, grades, sort order, tags). One dialog, same fields component as the 17.2 editor so there is one copy of the settings fields.
4. **Starts inactive.** Staff switch Active on after the preview (the existing toggle). Any staff member can.
5. **Edit and rename:** names, program type, degrees and the settings can be edited on every route, old or new.

### Where route names show today (inventory 2026-12-14) and the scope it sets

Names come from dictionaries keyed by route id, not from the database: telent-os `universityWorkspace.routes` (about 25 display sites, almost all through `label(map, id)` in `features/universities/format.ts`, plus `useRouteLabel` for the Students list), meetta-v3 `catalog.routes` and `onboarding.results.routeTitles` (`routeTitle()`, the consultation plan cards). Mobile en and mm text equals the admin text for the nine routes.

**Decided (lead, from the inventory; low-stakes, shown here for the user):**

1. **Admin name seam.** One server read of `id, name_en, name_mm` for every route and one hook that returns the dictionary names overlaid with the stored name for the current language. The sites above switch from the raw dictionary to that map. Fallback order: stored name, then dictionary, then the code. The short chips on Students keep their own short text for the four old routes and use the stored name for any other route.
2. **Dropdowns follow the database.** The Route filter and Route field on the Programs page and Add program dialog list routes from the database (today they list the dictionary), so a new route appears there. Inactive routes show only on an existing program that uses them.
3. **Mobile.** The recommendations response and the consultation plan carry the route's stored names; the two consultation cards use the stored name for the user's language, then the old translation. `routeTitle()` (recommendation cards) keeps the short `onboarding.results.routeTitles` text for the five routes that have one (care, d4, e7m, gks_g, root: those are titles, not the route name, so renaming does not change them), then the stored name, then the old translation. Built and checked in meetta-v3 2026-12-14 (typecheck, lint and tests pass; not committed).
4. **Not in scope (closed sets that treat a new route as "other"):** the Students route groups (E-7-M, Root, Caregiver, Other: a new route counts under Other), the Employers route lists and chips (the database allows employers on four routes only), the one-time catalog import settings. Each is listed in the history entry as a follow-up if staff want them.
5. **Languages:** only English and Myanmar are stored. Mobile Korean keeps the dictionary text for the nine routes and falls back to the English stored name for a new one.

**Base commits:** telent-os `43ea1e1` (`dev`, after 24.1), meetta-v3 `ac37ece`. SQL applied 2026-12-14 (user's go).

**Files (one editor each):**

| Owner | Files |
|---|---|
| backend (telent-os) | `src/lib/server/catalog.ts` + test (names read for every route, `createRoute`, identity fields on the 17.2 save), `src/features/universities/catalog-schemas.ts` + test, `catalog-routes.ts` + test, `actions.ts` + tests, new `src/app/api/universities/route-names/route.ts`, `GET /api/universities/routes/[routeId]` (adds names, program type, degrees), `prisma/schema.prisma` (already holds `name_en`, `name_mm`) |
| backend (meetta-v3) | done 2026-12-14: recommendations and consultation payloads, `routeTitle`, plan cards |
| ux | new `src/features/universities/route-names.ts` (the hook) and its `queries.ts` entry, Add route dialog and the edit fields in `RouteSettingsView.tsx`, `RoutesView.tsx` (Add route button), every site in the inventory switched to the hook (Universities, Students, Task templates, Programs Route filter and `ProgramDialog` route select), dictionary keys `universityWorkspace.routeEditor.*` |
| ui | look only: screenshots of `/routes`, the Add dialog and the edit page at 1280 and 375 px |

24.1 owns `/programs` and `UniversityDetail.tsx` until its UAT ends: 25.1 touches them only to switch the route-name lookup to the hook.

**Build must list:** every catalog read in both repos that shows a route name (`query_graph` callers of `label_key`) and switch it to the name helper.

**Access:** every staff member (`admin`, `super_admin`); `requireStaff()`; zod validation; unique `code` check; optimistic `version` as in 17.2. No delete.

**Acceptance checks (draft):**

- [ ] Add route creates an inactive row with both names and an empty `matching_rule`; it is hidden on mobile until activated.
- [ ] The nine existing routes show the same names as before the SQL, and renaming one changes it on mobile and in admin.
- [ ] Activating shows it on mobile with the right name in English and Myanmar (Myanmar empty shows English).
- [ ] A duplicate `code` and a stale `version` are refused with a clear message.
- [ ] Deactivate hides it on mobile; programs, employers and plans that use it keep working.
