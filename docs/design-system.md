# Admin design system

The current redesigned code is the design. Build new screens from the pieces below and match the nearest sibling screen (spacing, card layout, header, badges). Look at the code before inventing a pattern.

## Primitives — `src/components/ui/`
shadcn (`components.json`: style `base-nova`, RSC on, lucide icons, CSS variables). Add new primitives with the shadcn CLI so they land here.

| File | Notes |
| --- | --- |
| `button.tsx` | Variants `default`, `outline`, `ghost`, `app-primary`, `app-text`; sizes `default` (h-10), `sm` (h-9), `icon`. |
| `badge.tsx` | Status chips: `default`, `secondary`, `tint`, `success`, `warning`, `purple`, `destructive`. Use these for every status. |
| `card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardContent` — the main section container. |
| `typography.tsx` | `Text` with variants `page-title`, `section-title`, `card-title`, `body`, `description`, `caption`, `error`. |
| `dialog.tsx`, `sheet.tsx`, `popover.tsx`, `dropdown-menu.tsx` | Overlays. `DialogContent` takes a localized `closeLabel`. Put dialog actions in `DialogFooter` (tinted band; assumes the default `p-6`). Side panels use `Sheet`. |
| `input.tsx`, `textarea.tsx`, `calendar.tsx`, `date-picker.tsx` | Form controls. |
| `native-select.tsx` | `NativeSelect`: a native `<select>` with the `Input` look and a chevron; use it for every dropdown (works with `register`; `wrapperClassName` sizes the box). Never style a bare `<select>`. |
| `table.tsx`, `alert.tsx` | Lists and inline notices. |

`cn()` from `src/lib/utils.ts` merges classes.

## Shared components — `src/common/`
- `components/AppSidebar.tsx` — main nav (My Work `/`, Students, Inbox, Universities, Settings); mobile drawer via `stores/app-shell-store.ts`.
- `components/WorkspacePageHeader.tsx` — every workspace page header: `title`, `description`, `breadcrumbs`, `actions`, `toolbar`, `avatar`. Includes the mobile menu button.
- `components/PageSkeleton.tsx` — `PageSkeleton kind="list|dashboard|detail|form|review|inbox|login"` and `WorkspaceLoading` (used by `loading.tsx` files).
- `components/ConfirmDialog.tsx` — destructive/irreversible confirmations.
- `components/Pagination.tsx` — `Pagination` + `usePagination` (client-side today; server pagination will pass page data in).
- `components/ParamSearchInput.tsx` — debounced search synced to a URL param (default `q`).
- `components/UserProfileMenu.tsx` — user menu with locale (en/my) and theme toggles; `AppHeader.tsx` — header with theme toggle (used by `SystemStatePage`).
- `components/FlashToastListener.tsx` + `toasts/flash-toast.ts` — success toast that survives a redirect (`setSuccessFlashToast` before `router.replace`).

## Layouts
- Route groups: `src/app/(auth)/` (login) and `src/app/(workspace)/`. `(workspace)/layout.tsx` runs `requireStaff()` and provides the session user; it renders no shell.
- Workspace shell = `StudentWorkspace` (`src/features/students/components/StudentWorkspace.tsx`): `AppSidebar` + content column. Used by `students/layout.tsx`, `universities/layout.tsx`, and `inbox/page.tsx`. `MyWorkDashboard` and `SystemStatePage` render `AppSidebar` themselves; `StaffView` and `MyAccountView` wrap themselves in `StudentWorkspace`.
- Page body pattern: `<main id="main-content">` → `WorkspacePageHeader` → content `div` with `px-4 md:px-6 xl:px-8 pb-10` and `space-y-5` or a `grid gap-5 xl:grid-cols-3` (see `StudentPlanView.tsx`, `StudentDetailView.tsx`).
- Each route has a `loading.tsx` with the matching skeleton kind.
- **Phone width (rule since 2026-12-01):** every new or changed admin screen works at phone width (375 px) as well as desktop: multi-column layouts become screens you move between, with a back button; side panels open as sheets; dialogs and sheets go full screen; no sideways page scroll. Existing screens are fixed when an area touches them.
- State pages: `features/navigation/components/SystemStatePage.tsx` (error/not-found; `withShell={false}` for the root pages, which can be hit signed out).

## Tokens — `src/app/globals.css`
- Tailwind v4 (`@import "tailwindcss"`, `tw-animate-css`, `shadcn/tailwind.css`), tokens mapped in `@theme inline`.
- Colors as CSS variables on `:root` and `.dark`: `background`, `foreground`, `card`, `muted(-foreground)`, `primary`, `primary-hover`, `primary-tint`, `border`, `input`, `destructive(-tint/-foreground)`, `overdue`, `warning`, `success`, `chart-1..3`. Use the token classes (`bg-primary-tint`, `text-primary-hover`, `text-muted-foreground`); hex values belong only in `globals.css`.
- Status tints for success/warning use Tailwind emerald/amber with `dark:` pairs, as in `badge.tsx`.
- Fonts: Geist + Noto Sans Myanmar (`src/app/layout.tsx`); `html[lang="my"]` switches to the Myanmar font.
- Helpers: `.surface` (rounded card), `workspace-title-size`. Reduced motion is honored globally.

## Providers — `src/providers/`
`AppProviders` wraps `QueryProvider` (TanStack Query, `staleTime` 60 s, no refetch on focus) → `ThemeProvider` → `LocaleProvider`, plus sonner `Toaster` (top-center, close button, follows the app theme).
- Theme: `useTheme()` — `light | dark`, stored in `localStorage`, toggles `.dark` on `<html>`.
- Toasts: `toast.success(...)` / `toast.error(...)` from `sonner` with dictionary text. Their look lives in `globals.css` ("Toasts"); don't pass per-call styles.

## i18n
- Dictionaries: `src/common/i18n/dictionaries/en.json` and `my.json`, typed in `dictionaries.ts` (`Locale = "en" | "my"`). Both files must have the same keys.
- Read in client components: `const { dictionary, locale } = useLocale();` then a section alias, e.g. `const t = dictionary.studentWorkspace;`. Placeholders use `{name}` + `.replace(...)`.
- Locale lives in `localStorage` (`meetta-talent-os-locale`), so the server renders `en` first. Server Components pass data; localized text renders in client components.
- Dates: `dateLabel`, `callDateLabel`, `yangonToday` in `src/features/students/lib/student-workflow.ts` (Yangon time).
- Mobile task content uses `{ en, mm }`; map admin `my` → `mm`.

## Tables
- Alignment: text and text-with-number columns (names, dates, "Regional: ₩…", "Revision 3") align left, the table default. Pure-number columns (counts, scores, row numbers, a count badge) align right: pass `numeric` to both the `TableHead` and the `TableCell`, and to the `TableSkeleton` column. `numeric` also sets `tabular-nums`.

## Forms
- `react-hook-form` + `zodResolver` with the schema in the feature's `lib/` (reference: `AddStudentDialog.tsx` + `lib/student-intake.ts`).
- zod messages are dictionary keys (`"required"`, `"invalidPhone"`); the form maps them via `copy.errors[message]`, falling back to `t.required`.
- Fields: label above control, `aria-invalid`, `aria-describedby` to an error `<p>`; a form-level error uses `role="alert"`.
- Submit with `useMutation`; disable while pending. When Server Actions arrive, the same zod schema validates on the server.

## Look before you build
- List screen: `StudentJourneys.tsx` + `StudentsTable.tsx`.
- Detail screen: `StudentDetailView.tsx`.
- Form + preview: `StudentPlanView.tsx`.
- Review screen: `DocumentReviewView.tsx`.
- Dialogs: `StudentActionDialog.tsx`, `UniversityDialogs.tsx`.
