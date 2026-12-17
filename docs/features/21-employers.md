# 21 — Employers

> 21.1 committed 2026-12-09 (telent-os `f485d82`, meetta-v3 `09037b2`): UAT passed, accepted by the user (Add employer as a dialog). Retro next.

Platform: Admin (`telent-os`) · Other side: schema only in `meetta-v3/prisma` (students don't see employers yet)

## Goal
Staff keep a list of partner companies: what field and region they are in, which jobs they hire for, which catalog departments and routes they connect to, whether Meetta has an agreement or only introduces students, and who last checked the record and when. Admin only for now; showing employers to students on their college list and plan is a later step (user, 2026-12-08).

## Current state (from code, 2026-12-08)
Nothing about employers exists in either repo or in Neon (`to_regclass('employers')` is null). The catalog already has the pieces an employer links to: `routes` (ids `e7m`, `root`, `care`, `care_ba` among nine), and `university_program_departments` (59 offerings: care 18, e7m 16, root 14, metro 8, care_ba 3), shown as "University · Department". Sidebar `src/common/components/AppSidebar.tsx` has Universities (`/universities`) then Routes (`/routes`).

## Steps

| Step | Platform | Scope |
|---|---|---|
| 21.1 | Admin (+ schema) | Employers table, list with route chips and search, Add employer, detail with Edit in place, Retire and Restore |

### 21.1 Employers list, add, detail, retire

Grilled 2026-12-08. Design: the user's two screenshots (Employers empty list, Add employer form; kept in the lead's session, not in the repo). The user asked for a **tighter, polished** layout than the screenshots (compact, like the area 20 Today page). Existing screens are the design for everything the screenshots don't show: University list and detail are the siblings (table, search, chips, read view, Edit in place, Retire), plus dark mode and 375 px.

**Base commits:** telent-os `bc5f1d3`, meetta-v3 `a5422c3` (`dev`, 2026-12-08).

**Shared files with other sessions' uncommitted hunks:** `AppSidebar.tsx`, `en.json`, `my.json` already hold another session's edits. Add only our lines; never revert or restyle theirs; the lead stages our hunks only.

#### Screens

**Sidebar.** New item **Employers** (`/employers`, lucide `Building2`) between Universities and Routes. Nothing else in the sidebar changes (no GKS, no "Route rules" rename).

**`/employers` (list).** Header: title "Employers", search ("Search an employer or job"), **+ Add employer** (opens the Add employer dialog). Under it the chips **All · E-7-M · Root · Caregiver** with counts; Caregiver counts employers linked to `care` or `care_ba`; a chip with 0 still shows. A **Retired** toggle as on Universities shows retired rows only. Then a flush, dense table (one line per row, about 40 px, same table component and `TableSkeleton` as Universities):

| Column | Shows |
|---|---|
| Company | company name (bold), the row link |
| Field · Region | "Machinery · Gyeongnam" |
| Jobs | job titles joined by " · ", truncated with a title tooltip |
| Routes | small route chips (E-7-M, Root, Caregiver, Caregiver 4-yr) |
| Partner | badge: **Agreement** (green) or **Introduction only** (neutral) |
| Checked | "Hsu Wai · Dec 8, 2026" (muted) |

Empty table: header row stays, one row "No employers yet." No search hit: "No employers match “{q}”." Error: the table's existing error row with Try again. Search (company name or any job title, case-insensitive, debounced, `?q=`), chip (`?route=e7m|root|care`), retired (`?retired=1`) and page (`?page=`) live in the URL, server-side, page size as Universities. Sorted by company name.

**Add employer dialog** (user, 2026-12-09: a dialog, not a page; same pattern as the Universities add dialog). **+ Add employer** on `/employers` opens a dialog "Add employer" (`max-w-4xl`, scrolls inside on short screens) holding the compact form, with **Cancel** and **Save employer** in its footer. Two columns in the dialog, one below 640 px. Closing or Cancel discards the typed values. Save keeps the button busy, shows field errors inline, then closes the dialog and opens the new employer's detail page with "Employer saved." There is no `/employers/new` route.

| Field | Input | Required |
|---|---|---|
| Company name | text, max 160 | yes, unique (case-insensitive, retired included) |
| Field | text, max 80 (placeholder "Machinery") | yes |
| Region | select of the 17 provinces and metro cities | yes |
| Jobs it hires for | tag input: type a title, Enter adds it; × removes; max 10, each max 80 | no |
| Linked departments | searchable multi-select of every catalog offering, "University · Department" | no, max 20 |
| Routes | checkboxes E-7-M, Root, Caregiver college, Caregiver 4-year | at least one |
| Partner status | select: Agreement, Introduction only | yes |
| Checked by | select of active staff (admin and super_admin), defaults to me | yes |
| Checked date | date picker, defaults to today (Yangon), not in the future | yes |

Placeholders show the screenshot's sample values; no "Example" badge.

**`/employers/[id]` (detail).** Header: back link, company name, partner badge, **Edit** and **Retire** (retired: a "Retired" badge and **Restore** instead, no Edit). Body: one compact card, a two-column definition list of every field above (empty jobs or departments show "–"), and a muted footer line "Added by {name} · {date}". **Edit** swaps the card for the same form in place with **Save changes** and **Cancel**; Save returns to the read view with "Employer saved.". **Retire** asks first (existing confirm dialog): "Retire {company}? It leaves the list and can be restored." Restore needs no confirm.

**Regions** (stored as these English labels, also shown in Myanmar UI): Seoul, Busan, Daegu, Incheon, Gwangju, Daejeon, Ulsan, Sejong, Gyeonggi, Gangwon, Chungbuk, Chungnam, Jeonbuk, Jeonnam, Gyeongbuk, Gyeongnam, Jeju.

#### Who sees what

| Role | List and detail | Add, edit | Retire, restore |
|---|---|---|---|
| super_admin | yes | yes | yes |
| admin | yes | yes | yes |
| student | no (no route; every handler and action refuses) | no | no |

#### Stale and simultaneous actions
- Every employer row has `version`. Edit, Retire and Restore send the version they loaded; a mismatch is refused with "Someone else changed this employer. Reload to see the latest." and the form keeps the typed values.
- Two staff adding the same company name at once: the unique index refuses the second; it sees "An employer with this name already exists." on Company name.
- A retired employer can't be edited (refused on the server even with an old page).
- A route or department picked on an old page that no longer exists: the save is refused with a general error; nothing half-saved (one transaction).
- Checked by: a changed value must be an active admin or super_admin, checked by role in the same transaction as the save (a student id or deactivated staff is refused: "Pick an active staff member."). An unchanged `checked_by` on edit is accepted even if that person was deactivated since; it shows as "{name} (deactivated)".
- Edit and Retire update with `WHERE id AND version AND retired_at IS NULL`; nothing matched → re-read and return NOT_FOUND, RETIRED or STALE_VERSION, each with its own copy ("This employer was retired." for RETIRED). Link rows change only when that version-checked update matched: `dbTransact` with separate statements, or the catalog sibling pattern (delete unwanted links, `INSERT … ON CONFLICT DO NOTHING`). zod drops duplicate route and department ids first.
- Retire or Restore on an employer already in that state returns ok with no version bump (double tap, two staff).
- Add: the button is disabled while saving; a second request that still gets through gets DUPLICATE_NAME. The 23505 on `employers_company_name_key` maps to DUPLICATE_NAME on create, edit and restore. Names are stored trimmed with inner spaces collapsed.
- The read view and form take the version each action returns, so the next edit on the same page isn't stale.
- FK 23503 (route or offering gone) maps to INVALID with the general error; the form keeps the typed values.
- Linked departments: the picker lists offerings of live (not retired) programs only. A saved link whose program was retired later shows "(retired)" in detail and form; saving it unchanged is accepted; a new link to a retired or missing offering is refused.
- Universities program saves (`saveProgramRow` in `src/lib/server/catalog.ts`) skip deleting a `university_program_departments` row an employer links (as they already do for `university_assignments`), so the new FK never breaks a program save.
- Chip counts apply `q` and `retired` but not `route`; All counts distinct employers; Caregiver counts an employer once even if linked to both caregiver routes. An unknown `route` is treated as All and dropped from the URL. Changing `q`, `route` or `retired` resets `page`; a page past the end shows the last page. Sort `lower(company_name), id`.
- Dates: form default, form max and the server check all use `yangonToday()` (`@/shared/checklist/status`), never the browser date; lower bound 2000-01-01.
- Jobs are trimmed, duplicates dropped case-insensitively. Search uses ILIKE with `%`, `_`, `\` escaped over company name and `unnest(jobs)`.

#### Data (meetta-v3 owns the schema; SQL applied by hand after the user approves it)

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE employers (
  id             bigserial PRIMARY KEY,
  company_name   varchar(160) NOT NULL CHECK (btrim(company_name) <> ''),
  field          varchar(80)  NOT NULL CHECK (btrim(field) <> ''),
  region         varchar(20)  NOT NULL CHECK (region IN ('Seoul','Busan','Daegu','Incheon','Gwangju','Daejeon','Ulsan','Sejong','Gyeonggi','Gangwon','Chungbuk','Chungnam','Jeonbuk','Jeonnam','Gyeongbuk','Gyeongnam','Jeju')),
  jobs           text[]       NOT NULL DEFAULT '{}' CHECK (cardinality(jobs) <= 10 AND array_position(jobs, NULL) IS NULL),
  partner_status varchar(20)  NOT NULL CHECK (partner_status IN ('agreement','introduction')),
  checked_by     integer      NOT NULL REFERENCES users(id) ON DELETE NO ACTION,
  checked_on     date         NOT NULL,
  created_by     integer      NOT NULL REFERENCES users(id) ON DELETE NO ACTION,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_by     integer      REFERENCES users(id) ON DELETE NO ACTION,
  updated_at     timestamptz,
  retired_at     timestamptz,
  retired_by     integer      REFERENCES users(id) ON DELETE NO ACTION,
  version        integer      NOT NULL DEFAULT 1 CHECK (version >= 1),
  CONSTRAINT employers_updated_together CHECK ((updated_at IS NULL) = (updated_by IS NULL)),
  CONSTRAINT employers_retired_together CHECK ((retired_at IS NULL) = (retired_by IS NULL))
);
CREATE UNIQUE INDEX employers_company_name_key ON employers (lower(btrim(company_name)));

-- Writers are active staff; every update names its editor and bumps the version; no delete (retire instead).
CREATE FUNCTION employers_writer() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE who integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 OR NEW.updated_by IS NOT NULL OR NEW.retired_at IS NOT NULL THEN
      RAISE EXCEPTION 'employers: a new row starts unedited, active, version 1';
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'employers: id and created fields are fixed';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'employers: version goes up by one per change';
    END IF;
    IF NEW.updated_by IS NULL OR NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at THEN
      RAISE EXCEPTION 'employers: every change sets updated_by and a new updated_at';
    END IF;
  END IF;
  FOREACH who IN ARRAY ARRAY[
    CASE WHEN TG_OP = 'INSERT' THEN NEW.created_by ELSE NEW.updated_by END,
    CASE WHEN TG_OP = 'INSERT' OR NEW.checked_by IS DISTINCT FROM OLD.checked_by THEN NEW.checked_by END,
    CASE WHEN NEW.retired_by IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.retired_by IS NULL) THEN NEW.retired_by END
  ] LOOP
    IF who IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM users u WHERE u.id = who AND u.role IN ('admin', 'super_admin') AND u."deactivatedAt" IS NULL
    ) THEN
      RAISE EXCEPTION 'employers: % must be active staff', who;
    END IF;
  END LOOP;
  IF (TG_OP = 'INSERT' OR NEW.checked_on IS DISTINCT FROM OLD.checked_on)
     AND NEW.checked_on > (now() AT TIME ZONE 'Asia/Yangon')::date THEN
    RAISE EXCEPTION 'employers: checked_on is in the future';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER employers_writer BEFORE INSERT OR UPDATE ON employers
  FOR EACH ROW EXECUTE FUNCTION employers_writer();
CREATE FUNCTION employers_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'employers: retire instead of delete'; END $$;
CREATE TRIGGER employers_no_delete BEFORE DELETE ON employers
  FOR EACH ROW EXECUTE FUNCTION employers_no_delete();
CREATE TRIGGER employers_no_truncate BEFORE TRUNCATE ON employers
  FOR EACH STATEMENT EXECUTE FUNCTION employers_no_delete();

CREATE TABLE employer_routes (
  employer_id bigint NOT NULL REFERENCES employers(id) ON DELETE NO ACTION,
  route_id    text   NOT NULL REFERENCES routes(id) ON DELETE NO ACTION
              CONSTRAINT employer_routes_route_allowed CHECK (route_id IN ('e7m','root','care','care_ba')),
  PRIMARY KEY (employer_id, route_id)
);
CREATE INDEX employer_routes_route_idx ON employer_routes (route_id);

CREATE TABLE employer_departments (
  employer_id                      bigint NOT NULL REFERENCES employers(id) ON DELETE NO ACTION,
  university_program_department_id text   NOT NULL REFERENCES university_program_departments(id) ON DELETE NO ACTION,
  PRIMARY KEY (employer_id, university_program_department_id)
);
CREATE INDEX employer_departments_department_idx ON employer_departments (university_program_department_id);

COMMIT;
```

Security review 2026-12-08: no blocking findings; dry-run of this SQL on Neon in a rolled-back transaction, 33/33 cases passed. Writer trigger: every writer (`created_by`, `updated_by`, a changed `checked_by`, a new `retired_by`) is active admin or super_admin; every update bumps `version` by one and sets `updated_by`/`updated_at` (Retire and Restore too); no delete or truncate. Apply as one query and commit at once (the FKs briefly lock writes to `users`, `routes`, `university_program_departments`).

Rules kept in code (zod, `src/features/employers/schemas.ts`, shared by form and server): the four allowed routes (`e7m`, `root`, `care`, `care_ba`), at least one route, max 10 jobs (each 1–80 chars, trimmed, no duplicates), max 20 departments, checked date not in the future (Yangon). The region list lives there too and must match the SQL CHECK. Edits replace the link rows (delete then insert) inside the same transaction as the `version + 1` update. Prisma models go in `meetta-v3/prisma/catalog.prisma` (`Employer`, `EmployerRoute`, `EmployerDepartment`, back-relations on `User`, `Route`, `UniversityProgramDepartment`); telent-os runs `npm run db:pull`.

#### Server
- Reads: `GET /api/employers` (list: `q`, `route`, `retired`, `page`; returns rows, total, chip counts) and `GET /api/employers/[employerId]` (detail), both `getStaff()` with a 401 JSON response like `/api/universities` (not the redirecting `requireStaff()`); department options from `GET /api/employers/departments` (all offerings, "University · Department", id); staff options reuse `GET /api/staff-options`.
- Writes: Server Actions `createEmployer`, `updateEmployer`, `retireEmployer`, `restoreEmployer` in `src/features/employers/actions.ts`, each zod-validated and `requireStaff()`-checked, invalidating `employerKeys`. A changed checker is read `FOR SHARE` (as `student-intake-actions.ts`). 23505 → DUPLICATE_NAME, trigger errors (P0001) → general error; database messages never reach the browser. Each action logs `actor=… employer=… version=…` like the catalog actions.
- Repository: `src/lib/server/employers.ts` (`server-only`).

#### Response shapes (contract for ui and ux; backend may only add fields)

```ts
type RouteId = "e7m" | "root" | "care" | "care_ba";
type EmployerRow = {
  id: string;                 // bigint as string
  companyName: string; field: string; region: string;
  jobs: string[]; routes: RouteId[];
  partnerStatus: "agreement" | "introduction";
  checkedBy: { id: number; name: string; deactivated: boolean };
  checkedOn: string;          // "2026-12-08"
  retired: boolean; version: number;
};
// GET /api/employers?q=&route=e7m|root|care&retired=1&page=2
type EmployersList = { rows: EmployerRow[]; total: number; page: number; pageSize: number;
  counts: { all: number; e7m: number; root: number; caregiver: number } };
// GET /api/employers/[employerId]
type EmployerDetail = { employer: EmployerRow & {
  departments: { id: string; label: string; retired: boolean }[];   // label "University · Department"
  createdBy: { name: string }; createdAt: string; } };
// GET /api/employers/departments
type DepartmentOptions = { options: { id: string; label: string }[] };   // live programs only
// Server Actions createEmployer, updateEmployer, retireEmployer, restoreEmployer
type ActionResult = { ok: true; id: string; version: number }
  | { ok: false; code: "INVALID" | "DUPLICATE_NAME" | "STALE_VERSION" | "RETIRED" | "NOT_FOUND" | "INACTIVE_CHECKER" | "FORBIDDEN";
      fieldErrors?: Partial<Record<"companyName" | "field" | "region" | "jobs" | "departmentIds" | "routes" | "partnerStatus" | "checkedBy" | "checkedOn", string>> };
// Input (zod employerInputSchema in schemas.ts): companyName, field, region, jobs[], departmentIds[], routes[], partnerStatus, checkedBy (number), checkedOn ("YYYY-MM-DD"); update/retire/restore add id and version.
```

#### Files and editors

| Repo | Files | Editor |
|---|---|---|
| meetta-v3 | `prisma/catalog.prisma`, `docs/database.md` (21.1 entry, incl. the SQL-only index, CHECKs and triggers), `server/staff-only-intake.test.ts` (adds the three employer tables, so mobile never reads them) | backend |
| telent-os | `prisma/schema.prisma` (via `npm run db:pull`), `src/lib/server/employers.ts` (+ `.test.ts`), `src/app/api/employers/route.ts`, `src/app/api/employers/[employerId]/route.ts`, `src/app/api/employers/departments/route.ts`, `src/features/employers/actions.ts` (+ `.test.ts`), `src/features/employers/schemas.ts` (+ `.test.ts`), `src/features/employers/queries.ts`, `src/features/employers/table-params.ts` (+ `.test.ts`), `src/lib/server/catalog.ts` + its test (`saveProgramRow` skip only) | backend |
| telent-os | `src/app/(workspace)/employers/layout.tsx`, `page.tsx`, `[employerId]/page.tsx`, `src/features/employers/components/EmployersView.tsx`, `EmployerDetail.tsx`, `EmployerAddDialog.tsx`, `useEmployerSubmit.ts`, `ErrorBanner.tsx`, `src/common/components/AppSidebar.tsx` (one item), dictionary keys `employers.*` and `sidebar.employers` in `en.json` and `my.json` | ux |
| telent-os | `src/features/employers/components/EmployerForm.tsx`, `EmployerSummary.tsx`, `DepartmentMultiSelect.tsx`, `JobsInput.tsx` | ui |

#### Copy (en; Myanmar by ux, English fallback allowed)
Title "Employers"; search "Search an employer or job"; button "+ Add employer"; chips "All", "E-7-M", "Root", "Caregiver"; toggle "Retired"; columns "Company", "Field · Region", "Jobs", "Routes", "Partner", "Checked"; empty "No employers yet."; no hit "No employers match “{q}”."; form title "Add employer", card "Employer", labels as in the field table, "Save employer", "Save changes", "Cancel", "Edit", "Retire", "Restore"; partner "Agreement", "Introduction only"; route labels "E-7-M", "Root", "Caregiver college", "Caregiver 4-year"; toasts "Employer saved.", "Employer retired.", "Employer restored."; errors as in Stale and simultaneous actions, plus "Pick at least one route."

#### Acceptance checks
1. Sidebar shows Employers between Universities and Routes; `/employers` loads for admin and super_admin; a student session gets 401/403 from every employers handler and action.
2. Empty Neon state: table header with "No employers yet."; chips show 0.
3. Add employer with all fields saves, opens the detail page, and the row shows in the list with the right chips, badge and checked line; Caregiver chip counts a `care_ba`-only employer.
4. Required-field, duplicate-name (case and spaces ignored), future-date, 11th job and no-route saves are refused with the copy above, on the form and on the server.
5. Search by company name and by job title, chips and Retired filter work together and survive reload (URL).
6. Edit in place saves; Cancel discards; editing from an old page (version mismatch) is refused and keeps the typed values.
7. Retire hides the row from the list and shows it under Retired; Restore brings it back; a retired employer can't be edited.
8. Checked by lists only active staff, defaults to the signed-in staff; a deactivated pick is refused.
9. Compact look matches Universities list and detail at desktop and 375 px, both themes, both languages.
10. Repo checks pass in both repos (`typecheck`, `lint`, `test`; telent-os `build` before the commit).

**Test data:** UAT creates employers named "UAT Employer …" and retires each at the end (no delete; rows stay as retired test data). No student is touched, so no reserved UAT student.

## Open (area review 2026-12-08, all non-blocking)
1. ux: translate field errors once (pass server keys straight to the form; unpicked checker is null so zod says "required"); drop `fields()`, the checkedBy special case and the NaN sentinel.
2. backend + ui: row schema `region` as `z.enum(EMPLOYER_REGIONS)`; components use `EmployerDetail["employer"]` types instead of hand-written ones (no casts).
3. ui: import `EMPLOYER_ROUTES`, caps and `MIN_CHECKED_ON` from `schemas.ts`; region options map over `EMPLOYER_REGIONS`.
4. backend: log the Postgres code when P0001/23503 maps to INVALID. Shared `hasPgCode` in `pg-errors.ts` is a follow-up outside this area.
5. ux: `useEmployerSubmit()` hook shared by Add and Edit; move `EmployerAdd` to `EmployerAdd.tsx`.
6. ui: summary uses `formatDate` for `checkedOn`.
7. ux (optional): one table shell in `EmployersView`.
8. backend (note): unreachable STALE_VERSION backstop in `update`; comment it.
9. Later step that shows employers to students: narrow the meetta-v3 guard (`server/staff-only-intake.test.ts`) to staff-only columns.
Items 1–8 done 2026-12-09; item 4's shared helper and item 9 stay open.

## Decisions from grilling (2026-12-08)
User: admin only, students later (A); routes E-7-M, Root, `care`, `care_ba`, fixed chips with Caregiver counting both (A); partner status Agreement or Introduction only (A); Checked by is a staff select defaulting to me plus a date picker defaulting to today; Retire and Restore, no delete (A); list is a table with a short empty row, not the "No employers yet" box; detail page is a read view with Edit in place and Retire in the header (A); tight, polished, compact UI.
User 2026-12-09: Add employer is a dialog on the list, not a page.
Lead: only the Employers sidebar item; admin and super_admin both manage; field free text; region a fixed list of 17; jobs a list of titles; departments pick from all 59 catalog offerings (no route filter); required fields as in the table; search on company and job; one step, 21.1.

## Links
- Siblings: [17-catalog-management](17-catalog-management.md) (Universities list and detail)
- Schema process: `../meetta-v3/docs/database.md`

## Addendum 37.1 (2026-12-17): Show on the website

Area 37 ([web doc](../../../meetta-landing/docs/features/37-employers-page.md)) lets staff show an employer on the public Employers page.

- **Schema (applied 2026-12-17, `meetta-v3/docs/sql/37.1-employer-website.sql`):** `show_on_website` (default false) and `website_line` (1–160 characters, trimmed). A ticked row needs a line, and a retired row is never ticked. The website reads only the `published_employers` view (active, ticked rows; company, field, region, partner status, line).
- **Form:** Add and Edit have a "Show on the website" tick and a one-line field with a live counter. Only tick after the company agreed to be named. The website shows the first 12 ticked companies by name and changes appear within about 5 minutes. Unticking keeps the line.
- **Rules (`schemas.ts`):** both fields are required in the input (a caller that leaves them out is refused, never read as "untick"); the line is trimmed, NFC-normalised, blank becomes none, counted in code points, must have a visible character, and refuses control, zero-width (ZWNJ and ZWJ allowed), line-separator and direction-override characters. Company name and field refuse the same characters (they are public too).
- **Retire and restore:** retiring also unticks and keeps the line; restoring leaves it unticked until staff tick it again on purpose.
- **Detail:** "On the website: Shown / Not shown", and a muted "Kept line (not shown)" when unticked with a line.
- **Logs:** create, update, retire and restore lines end with `website=on|off` (no text). Look-alike company names (for example "Hanwha" and "Hanwha Co., Ltd.") are staff's call.
- **Tests:** `employers.db.test.ts` (`REVIEW_DB_TEST=1`, rolled back) proves retire unticks, the constraint-name mapping through the Neon adapter, and a held write.
