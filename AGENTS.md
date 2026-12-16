# Meetta admin (telent-os)

Next.js 16 admin app, Meetta Talent OS, for staff (admin and counselor). Stack: shadcn/ui (Radix), Tailwind v4, TanStack Query, zustand, react-hook-form, and zod, with English and Myanmar dictionaries. Workspace rules (roadmap, git, data, security) live in `../AGENTS.md`.

**Current state:** staff login, roles, Staffs, Students, Consultations, plans, checklists, Passport and papers review, Universities and Task templates run on real data (areas 01–08, 15, 17, 18). Inbox, notifications, dashboard metrics and the 09–11 reviews still read the mock zustand store `src/features/students/stores/students-store.ts`; each later area deletes its slice.

## Every session

1. Follow `../AGENTS.md`.
2. Read the feature doc for your task (table below) before changing code.
3. Before reporting done, run `npm run typecheck`, `npm run lint` and `npm test` (and `npm run build` before a commit; `/build-feature` teammates build only when the lead asks). Fix failures your change caused; report unrelated ones.

## Feature docs

Read the doc that matches the feature you touch. Each doc lists its area's ordered steps under **Steps**; build only the current step from `../ROADMAP.md`. Draft content is a proposal until that step's grill. A shared contract lives in the repo that implements it; mobile-side docs are in `../meetta-v3/docs/features/`.

| Feature | Doc |
|---|---|
| Server layer, database client, staff login, roles, Staff page, My account | [01-admin-foundation](docs/features/01-admin-foundation.md) |
| Students list, detail, intake | [02-students](docs/features/02-students.md) |
| Consultation queue, booking completion | [03-consultation-booking](docs/features/03-consultation-booking.md) |
| Plan editor, sending plans, change requests | [04-send-plan](docs/features/04-send-plan.md) |
| Internal confirm-plan endpoint, checklist copy | [05-plan-confirmation](docs/features/05-plan-confirmation.md) |
| Process view of student checklists | [06-checklist-process-view](docs/features/06-checklist-process-view.md) |
| Passport review | [07-passport-review](docs/features/07-passport-review.md) |
| Photo and legalized papers review | [08-photo-legalized-papers-review](docs/features/08-photo-legalized-papers-review.md) |
| TOPIK and bank balance review | [09-topik-bank-balance-review](docs/features/09-topik-bank-balance-review.md) |
| University application review | [10-university-application-review](docs/features/10-university-application-review.md) |
| Visa review | [11-visa-review](docs/features/11-visa-review.md) |
| Arrival card | [12-arrival](docs/features/12-arrival.md) |
| Inbox | [13-inbox](docs/features/13-inbox.md) |
| Notifications (staff bell) | [19-notifications](docs/features/19-notifications.md) |
| Dashboard metrics and sidebar counts | [20-dashboard-metrics](docs/features/20-dashboard-metrics.md) |
| Staff role changes, deactivation, assignment | [15-staff-management](docs/features/15-staff-management.md) |
| Universities catalog: real data, editing, visa mapping | [17-catalog-management](docs/features/17-catalog-management.md) |
| Task templates: master list, detail, draft editing, publishing revisions | [18-task-templates](docs/features/18-task-templates.md) |
| Employers: partner companies, jobs, linked departments and routes | [21-employers](docs/features/21-employers.md) |
| Announcements: send news to every student | [22-announcements](docs/features/22-announcements.md) |
| Program hierarchy: programs (types), routes, universities, departments | [26-program-hierarchy](docs/features/26-program-hierarchy.md) |
| Direct pushes and the Remind pill on a student's To do task | [27-direct-pushes-remind](docs/features/27-direct-pushes-remind.md) |
| Long-term tasks: Skip for now, detail pages, staff entries and uploads (TOPIK, Bank balance) | [28-long-term-tasks](docs/features/28-long-term-tasks.md) |
| University campus photos: Campus photo panel, list thumbnails | [29-university-images](docs/features/29-university-images.md) |
| Content: website videos, shorts and posts (list, Tiptap editor, review, publish) | [30-content](docs/features/30-content.md) |
| Template stages: used-in line, moving items between stages, staff stages | [35-template-stages](docs/features/35-template-stages.md) |
| Staff act for the student: uploads, sends, confirms, bookings and profile for a student | [36-staff-act-for-student](docs/features/36-staff-act-for-student.md) |

Other docs:

- [docs/design-system.md](docs/design-system.md): shadcn pieces, layouts, tokens, forms, i18n. Read before UI work.
- [docs/data-fetching.md](docs/data-fetching.md): queries, cache, tables, pagination, search, loading states. Read before data or table work.
- [docs/history.md](docs/history.md): implementation log.
- `../meetta-v3/docs/database.md`: the shared schema and how it changes.

## Tech stack and dependencies

- Use what `package.json` already has. Ask the user before adding a library or third-party service.
- Read current docs before writing code against a library: Next.js from the bundled `node_modules/next/dist/docs/` (it matches the installed version); Context7 for Prisma, Better Auth, TanStack Query, Neon, and zod; a package's README or source on GitHub for anything else.

## Basic rules

- `src/app/` holds route files grouped as `(auth)` and `(workspace)`; pages compose views from `src/features/`.
- Product code lives in `src/features/<feature>/` with `components/`, `types/`, `lib/`, `stores/`, `mocks/` as needed. Cross-feature code lives in `src/common/` (auth, shared components, i18n, stores, toasts); shadcn primitives in `src/components/ui/`; providers in `src/providers/`.
- Server-only code (database client, auth, service secrets, repositories) lives in `src/lib/server/` and imports `server-only`.
- Reads happen in Server Components or route handlers with a server-side role check; writes go through Server Actions with zod validation and a role check. The one HTTP endpoint for mobile is `src/app/api/internal/...` (feature 05).
- The Prisma client comes from `prisma db pull` against the shared database; schema changes belong to `meetta-v3`.
- When a feature goes real, delete its mocks and its part of the zustand store in the same feature.

## Code style

- Strict TypeScript: no `any`, unsafe casts, or suppressed errors.
- Functional components with named exports; PascalCase component files, matching the existing feature folders.
- Types come from zod schemas (`z.infer`) where a schema exists.
- Early returns over nesting; small focused components; state in the component that owns it.
- Touch only what the task needs and leave unrelated changes in place. Other contributors commit to this repo.

## Styling and localization

- Build from the shadcn primitives, shared layouts, and Tailwind tokens in [docs/design-system.md](docs/design-system.md).
- The admin is bilingual. Every user-facing string is a key in both `src/common/i18n/dictionaries/en.json` and `my.json`, read through `useLocale()`. Text staff type is stored exactly as entered.

## Design fidelity

The current redesigned code is the design. New screens reuse its page layouts, components, and spacing, and match sibling screens.

## Data fetching

- Server data reads through TanStack Query with `staleTime: Infinity`, one key factory per area in `src/features/<area>/queries.ts`, loaded on the client from a guarded route handler; writes are Server Actions that invalidate the keys they touch. Sign-out clears the whole cache.
- Tables page, search and filter on the server, keep their state in the URL, and show `TableSkeleton` while a page loads; no route-level `loading.tsx`.
- The full rules (page sizes, debounce, skeletons, flush tables, URL params) are in [docs/data-fetching.md](docs/data-fetching.md): read it before building any table or data screen.

## Testing

- `npm test` runs `node --test` with tsx; tests sit next to code.
- Server logic is written test-first with `mattpocock-skills:tdd`: zod schemas, Server Actions and route handlers including permission denial, retries and stale versions.
- UI is verified in a real browser with `agent-browser` (start with `agent-browser skills get core`).

## Dev environment and test data

- `.env.local` holds the shared dev Neon database URL and server secrets; `.env.example` lists the names.
- `npm run dev` starts the app.
- Staff test logins come from `UAT_*` variables.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
