# 17 — Catalog management

> Draft — confirm in each step's /grill-me before building.

Platform: Admin (`telent-os`), plus the catalog import script in `meetta-v3` · Other side: [mobile university catalog](../../../meetta-v3/docs/features/00-university-catalog.md)

## Goal

Staff maintain the university catalog (universities, programs, offerings, visa mapping) in the shared database, so plans (04) and recommendations (14) use staff-maintained data. The fixture import becomes a one-time seed that can no longer overwrite staff edits.

## Current state (from code)

- Routes `universities/` and `universities/[universityId]` → `UniversitiesView.tsx`, `UniversityDetail.tsx`, `UniversityDialogs.tsx` (create/edit university, add program; no delete).
- Store `src/features/universities/stores/universities-store.ts`, localStorage key `meetta-universities-v1`, seeded from `mocks/university-data.ts` (e.g. `kunjang`). Schema in `university-record.ts`: name, city, summary, intake, application window, TOPIK, bank proof, `checkedOn`/`source`/`guidelineUrl`, milestones, requirements, contacts, programs (track, visa, length, seats, career), student `assignments`, version `history`. Optimistic version check (`stale`) and duplicate-name check. Status `draft | verified | recheck` (6 months after `checkedOn`).
- Mobile reads the catalog from `universities` (`catalog_key`, `catalog_details` jsonb) joined to `routes` (`meetta-v3/server/catalog/universities.ts`, `GET /api/universities`). The 12 listings were published from mobile fixtures by `meetta-v3/prisma/import-university-catalog.ts`, a repeatable import that removes or retires non-fixture rows.
- `catalog_details` fields (location, ownership, region, majors, program, tuition, financialProof) differ from the admin record fields.
- Offerings live in `university_programs`, `departments`, `university_assignments`. The live Hanyang D-2 offering has no visa; the import links a visa only for D-4.
- The consultation plan fixture names schools outside the catalog (for example Kunjang University College).

## Steps

Build one step at a time; each starts with its own grill, which fills in the step's details here.

| Step | Platform | Scope |
|---|---|---|
| 17.1 | Admin | Universities list and detail read the real catalog (read-only) |
| 17.2 | Mobile scripts | The fixture import becomes a one-time seed; reruns cannot overwrite or retire staff-edited rows |
| 17.3 | Admin | Edit universities, programs, and offerings, including visa mapping, with optimistic versions |

### 17.1 Universities list and detail from the real catalog

_Details at this step's grill._

### 17.2 One-time fixture seed

_Details at this step's grill._

### 17.3 Catalog editing

_Details at this step's grill._

## User flow

1. Staff open Universities and see the real catalog, the same listings mobile shows.
2. Staff edit a university or add a program or offering, choosing its route and visa; the change saves with a new version and author.
3. Mobile shows the change after refetch; the plan form (04) offers the new offering.

## Data

- `universities` (+ `catalog_details`), `university_programs`, `programs`, `routes`, `visas`, `departments`.
- Admin-only fields (milestones, requirements, contacts, `checkedOn`, `source`, `guidelineUrl`) need a home. **Open:** extend `catalog_details` jsonb or add admin columns.
- **Proposed additive:** `universities.version int` and `updated_by`/`updated_at` for optimistic edits; edit history in `activity`.

## API contract

Server Actions in `telent-os`:

| Action | Input | Result / errors |
|---|---|---|
| `saveUniversity` | `{ id?, expectedVersion?, fields, note }` | `{ id, version }` · `STALE_VERSION`, `DUPLICATE_NAME`, `INVALID` |
| `addProgram` | `{ universityId, expectedVersion, program, note }` | `{ version }` · `STALE_VERSION`, `DUPLICATE_PROGRAM` |

Public catalog read `GET /api/universities`: [mobile catalog](../../../meetta-v3/docs/features/00-university-catalog.md).

## Rules and edge cases

- Edits use `expectedVersion`; a stale save is rejected, not merged.
- Editing keeps stable `catalog_key`s and never breaks plan or assignment references; programs referenced by plans or assignments are retired, not deleted.
- Every offering a plan can use has a route and a matching visa.
- **Open:** one catalog shape for both apps: map admin fields onto `catalog_details`, or change the admin form to the mobile fields.

## Mocks to delete

- `src/features/universities/mocks/university-data.ts` and the localStorage store `universities-store.ts`.

## Acceptance checks

- [ ] The admin Universities screens show the same 12 listings as mobile.
- [ ] Rerunning the catalog import leaves staff edits in place.
- [ ] Editing a university shows on mobile after refetch; two staff saving the same version → the second gets `STALE_VERSION`.
- [ ] Every offering has a visa; Hanyang D-2 has its mapping.

## Decisions from grilling

_Empty until each step's /grill-me._

## Links

- [Mobile 00 catalog](../../../meetta-v3/docs/features/00-university-catalog.md) · [04 Send plan](04-send-plan.md)
- `meetta-v3/prisma/import-university-catalog.ts`
