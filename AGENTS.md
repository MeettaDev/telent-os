# Meetta admin (telent-os)

Next.js 16 admin app, Meetta Talent OS, for staff (admin and counselor). Stack: shadcn/ui (Radix), Tailwind v4, TanStack Query, zustand, react-hook-form, and zod, with English and Myanmar dictionaries. Workspace rules (roadmap, git, data, security) live in `../AGENTS.md`.

**Current state:** staff login, roles (`super_admin`, `admin`), the Staff page, and My account are real (feature 01: Better Auth on the shared Neon `users` table, server layer in `src/lib/server/`). The other screens still run on mock data: `src/features/students/stores/students-store.ts`, a zustand store persisted to localStorage, acts as their backend. Each later feature replaces its slice of the mock store.

## Every session

1. Follow `../AGENTS.md`.
2. Read the feature doc for your task (table below) before changing code.
3. Before reporting done, run `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test`. Fix failures your change caused; report unrelated ones.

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
| Inbox | [13-inbox](docs/features/13-inbox.md) |
| Notifications (staff bell) | [19-notifications](docs/features/19-notifications.md) |
| Dashboard metrics and sidebar counts | [20-dashboard-metrics](docs/features/20-dashboard-metrics.md) |
| Staff role changes, deactivation, assignment | [15-staff-management](docs/features/15-staff-management.md) |
| Universities catalog: real data, editing, visa mapping | [17-catalog-management](docs/features/17-catalog-management.md) |
| Task templates: master list, detail, draft editing, publishing revisions | [18-task-templates](docs/features/18-task-templates.md) |

Other docs:

- [docs/design-system.md](docs/design-system.md): shadcn pieces, layouts, tokens, forms, i18n. Read before UI work.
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

- Every screen that shows server data reads it through TanStack Query (`@tanstack/react-query`, provider in `src/providers/query-provider.tsx`).
- Cached data is reused when staff switch pages: set `staleTime: Infinity` on each area's queries (no refetch on mount, focus, or reconnect). A query fetches only when it has no data, after a write invalidates it, or on a full page reload.
- One key factory per area in `src/features/<area>/queries.ts` (for example `staffKeys.all`, `staffKeys.list()`), next to that area's query hooks. Never build query keys inline.
- The page's Server Component runs the guard only; data loads in the client through the area's query hook, from a guarded route handler (`src/app/api/<area>/route.ts`, `requireStaff()`-equivalent check first, 401 JSON when not allowed, `Cache-Control: no-store`). Don't prefetch on the server: it would hit the database on every page switch.
- Writes stay Server Actions. After a successful action the client invalidates every key the action touched (`queryClient.invalidateQueries({ queryKey: staffKeys.all })`); the action may also `revalidatePath`.
- Cache only what the signed-in staff member may see. Sign-out and a revoked session clear the whole cache (`queryClient.clear()`); never seed the cache across users.
- Tables page on the server: each request fetches one page (`GET /api/<area>?page=1&pageSize=10` → `{ rows, total, page, pageSize }`, the server validates `pageSize` ∈ 5, 10, 25, 100 and defaults to 5). The page and page size are part of the query key (`<area>Keys.list({ page, pageSize })`), each page is cached like any query. Switching to a page that isn't cached yet shows the table skeleton (real column titles, one placeholder row per page-size row) until it arrives; a cached page shows instantly. Keep the pagination row visible with the last known total while a page loads. The shared `src/common/components/Pagination.tsx` shows the page numbers and a rows-per-page select (5 / 10 / 25 / 100); changing the size goes back to page 1. Lists that are still on mock data page in the browser with the same control.
- Search boxes and filter dropdowns on a table filter on the server: they are query params of the same list route (`?q=&filter=`) and part of the query key. Search waits 1.8 s after the last keystroke before fetching (debounce 1800 ms, skip the request if the trimmed text didn't change); dropdowns and tabs apply at once. While the search is waiting out the debounce or its request is in flight, the search box shows a small spinner where its clear (×) button sits; the × comes back once results arrive. Any search or filter change goes back to page 1, shows the table skeleton for an uncached result, and keeps the typed text while it loads.
- The skeleton always draws as many rows as the selected page size (25 rows per page → 25 placeholder rows), on every page.
- Table state lives in the URL: page, page size, search text and every filter/tab are search params (`?page=2&pageSize=25&q=kim&filter=active`), read on load and written with `router.replace` (no new history entry per click; debounced search writes once). Leaving a table and pressing Back restores the same page, size, search and filters. Default values are left out of the URL, and invalid values fall back to the defaults.
- Tables sit flush in their card: no padding or gap between the card edge and the table (`CardContent` with `p-0`); only the pagination row has its own padding. Rows use the shared table styles (header band, row dividers, hover tint) exactly as the Staffs table does; don't restyle rows per screen.
- Loading states: no route-level `loading.tsx` page skeletons in `(workspace)`. The page shell (sidebar, header, titles, tabs, buttons, static text) renders immediately; only the regions that show fetched data get a skeleton while their query has no data yet. Tables use `src/common/components/TableSkeleton.tsx`: the real table with its real column titles and pulsing placeholder rows (same row height, padding, and column widths as the loaded table). Add `aria-busy` and the screen-reader "loading" text. Cached data stays on screen during any refetch; no spinners over tables. Respect reduced motion (the pulse stops).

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
