# 03 — Consultation booking (admin Consultations page)

> Grilled 2026-12-01 (main session). Decisions below are settled; build from them.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/03-consultation-booking.md)

## Goal
Staff see the consultations students booked in the mobile app on a Consultations page, add the online meeting link, mark a booking Complete, No-show or Delayed, and block times so students can't book them. A completed booking unlocks sending a plan (feature 04).

## Current state (from code)
- No consultation pages. The Nov 17 redesign (`d09f3b9`) removed the consultation routes that `meetta-v3/docs/reference/admin-plan-confirmation-api.md` assumes.
- Leftover traces: `sidebar.consultations`, `today.openQueue`, `today.todayConsultations` keys in `src/common/i18n/dictionaries/en.json`; "consultations" tile (hard-coded `count: 2`) in `src/features/dashboard/mocks/my-work-data.ts` shown by `SummaryMetrics.tsx`.
- Consultation as mock data only:
  - `intake.consultation` (`inquiry | scheduled | completed`) on staff-created students (`AddStudentDialog.tsx`, `lib/student-intake.ts`, `StudentDetailSidebar.tsx`, `StudentsTable.tsx`). Stays for 02.
  - Inbox "call" booking (`InboxCallSheet.tsx`, `isCallSlotTaken` in `lib/student-workflow.ts`, its store code) stored as chat messages in the zustand store. Removed in 03.4.
- `src/components/ui/calendar.tsx` (react-day-picker) and `sheet.tsx` exist.

## Steps
The ordered step list lives in the [mobile doc](../../../meetta-v3/docs/features/03-consultation-booking.md#steps). This doc details 03.4–03.6.

### 03.4 Consultations page (read-only)

**Scope.** New sidebar item **Consultations** at `/consultations` (all staff). A month calendar with a booking count per day; clicking a day opens the day panel listing every hourly slot (09:00–20:00 Yangon) with its bookings. Read-only in this step: booking cards show student name (plain text until area 02 links it), mode badge (online/office), status badge, and the meeting link if set. A **Show cancelled** toggle includes cancelled bookings in counts and cards. Removes the Inbox mock call booking.

**Layout.**
- Page body pattern from the design system: `WorkspacePageHeader` ("Consultations"), then a card with the month calendar (month switcher, today marked, count badge per day, blocked days greyed once 03.6 lands).
- The day panel is a right-side `Sheet`: date title, then one row per hour; a booked hour shows its booking card(s) (cancelled ones only with the toggle), an open hour shows "Open".
- Phone width: the calendar fills the width with compact day cells (count as a dot+number); the sheet opens full width.
- Table state rule applied to this page: `?month=YYYY-MM&day=YYYY-MM-DD&cancelled=1` in the URL via `router.replace`; defaults (current Yangon month, no day, cancelled off) are left out.
- Loading: the calendar grid shows skeleton counts; the sheet shows skeleton slot rows. Error: retry. Empty day: every slot "Open".

**Data reads** (guarded route handlers, `requireStaff()` first, 401 JSON, `no-store`; TanStack Query, `staleTime: Infinity`, keys in `src/features/consultations/queries.ts`):

| Route | Response |
|---|---|
| `GET /api/consultations/month?month=YYYY-MM&cancelled=0\|1` | `{ month, days: [{ date: 'YYYY-MM-DD', count, blocked: 'none' \| 'part' \| 'full' }] }` (only days with bookings or blocks) |
| `GET /api/consultations/day?date=YYYY-MM-DD&cancelled=0\|1` | `{ date, slots: [{ time: 'HH:mm', startsAt, bookings: [{ id, studentId, studentName, mode, status, meetingLink, completedAt, completedByName }], block: { id, kind: 'slot' \| 'day' \| 'range', startsAt, endsAt, note } \| null }] }` |

`blocked` and `block` are `none`/`null` until 03.6.

**Files.** `src/app/(workspace)/consultations/page.tsx`, `src/app/api/consultations/month/route.ts`, `.../day/route.ts`, `src/lib/server/consultations.ts` (+ test), `src/features/consultations/` (`queries.ts`, `components/ConsultationsView.tsx`, `ConsultationCalendar.tsx`, `ConsultationDaySheet.tsx`, `BookingCard.tsx`, `lib/yangon.ts` if needed), `AppSidebar.tsx`, dictionaries, and the Inbox removal (`InboxCallSheet.tsx`, `InboxView.tsx`, `student-workflow.ts` `isCallSlotTaken`, `students-store.ts` call code).

**Acceptance.**
- [ ] A booking made in the mobile app appears on its day with Yangon time, mode and status.
- [ ] Month counts match the day panel; Show cancelled adds cancelled bookings.
- [ ] Non-staff get 401 from both routes; the page redirects signed-out users.
- [ ] Inbox no longer offers a call booking.

### 03.5 Staff actions and the dashboard tile

**Scope.** On each booking card: **Complete**, **No-show**, **Delayed**, and for online bookings a **Meeting link** field (optional, `https://`, ≤ 500 chars, Save/clear). The My Work "consultations" tile shows today's open bookings (Yangon day, `scheduled` or `delayed`) and links to `/consultations?day=<today>`.

**Server Actions** (`src/lib/server/consultations.ts`; `requireStaff()` re-checked; zod; codes only; each is one conditional `UPDATE … RETURNING`, idempotent on retry):

| Action | Input | Rule |
|---|---|---|
| `completeBooking` | `bookingId` | `scheduled`/`delayed` (a consultation may complete before its start time, user 2026-12-09; a practice waits for it) → `completed`, `completed_at = now()`, `completed_by` = session staff. Already completed → returns it. |
| `markNoShow` | `bookingId` | `scheduled`/`delayed` and started → `no_show`. Already no-show → returns it. |
| `markDelayed` | `bookingId` | `scheduled` → `delayed` (still open, slot held). Already delayed → returns it. |
| `setMeetingLink` | `bookingId`, `link: string \| null` | online booking in `scheduled`/`delayed`; `https://` URL ≤ 500 chars or null. |

Errors: `NOT_FOUND`, `BOOKING_CLOSED` (cancelled, completed or no-show for a different action), `NOT_STARTED` (No-show, or Complete on a practice, before the start), `NOT_ONLINE`, `INVALID`, `FORBIDDEN`. Complete and No-show ask for confirmation ("can't be undone"); after any action the client invalidates `consultationKeys.all` and the dashboard key.

**Files.** `src/lib/server/consultations.ts` (+ tests), `src/app/(workspace)/consultations/actions.ts`, `BookingCard.tsx`, a confirm dialog, `SummaryMetrics.tsx` / `MyWorkDashboard.tsx`, `src/app/api/consultations/today/route.ts` (count), `my-work-data.ts` (drop the mock tile entry), dictionaries.

**Acceptance.**
- [ ] Complete persists `completed_by` = signed-in staff, survives reload, and mobile shows Done.
- [ ] A cancelled booking offers no actions; Complete on it via a stale page → `BOOKING_CLOSED`.
- [ ] Double-click Complete makes one write and no error.
- [ ] The meeting link shows on the student's booked details; a non-https link is rejected.
- [ ] The tile count equals today's open bookings and links to the page.
- [ ] No checklist rows created (`student_checklists` count unchanged).

### 03.6 Block times

**Scope.** Staff block a **slot** (Block on an open hour), a **day** (**Block day** at the top of the day panel) or a **date range** (**Block dates…** above the calendar: a dialog with from/to dates and an optional staff-only note). Blocked hours show "Blocked" in a distinct blocked style (hatched muted background, lock icon) with the block's label ("Blocked: whole day", "Blocked: 12–18 Dec", note on hover/below) and **Unblock**, which removes the whole block. Fully blocked days are greyed on the calendar; partly blocked days get a small marker. A block never changes existing bookings; it only stops new ones (mobile availability and booking re-check it).

**SQL C** (applied by hand at the start of building, with 03.1's backfill):
```sql
CREATE TABLE IF NOT EXISTS consultation_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  note text,
  created_by integer NOT NULL REFERENCES users(id) ON DELETE NO ACTION,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by integer REFERENCES users(id) ON DELETE NO ACTION,
  CONSTRAINT consultation_blocks_range CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '366 days'),
  CONSTRAINT consultation_blocks_hour_aligned CHECK (
    date_trunc('hour', starts_at AT TIME ZONE 'Asia/Yangon') = starts_at AT TIME ZONE 'Asia/Yangon'
    AND date_trunc('hour', ends_at AT TIME ZONE 'Asia/Yangon') = ends_at AT TIME ZONE 'Asia/Yangon'),
  CONSTRAINT consultation_blocks_note CHECK (note IS NULL OR (char_length(note) <= 500 AND btrim(note) <> '')),
  CONSTRAINT consultation_blocks_removed CHECK ((removed_at IS NULL) = (removed_by IS NULL) AND (removed_at IS NULL OR removed_at >= created_at))
);
CREATE INDEX IF NOT EXISTS consultation_blocks_active_range ON consultation_blocks (starts_at, ends_at) WHERE removed_at IS NULL;
```

**Server Actions** (`src/lib/server/consultation-blocks.ts`):

| Action | Input | Rule |
|---|---|---|
| `createBlock` | strict zod discriminated union: `{ kind: 'slot', date, hour: 9–20 }` (one hour), `{ kind: 'day', date }` (Yangon day D = `[D AT TIME ZONE 'Asia/Yangon', D+1 …)`), `{ kind: 'range', from, to }` (from ≤ to, ≤ 366 days, whole Yangon days); `note` trimmed, ≤ 500, empty → null | Re-checks staff; `created_by` from the session; rejects a block that ends in the past (`INVALID`). Yangon boundaries computed in SQL (DB timezone is GMT). |
| `removeBlock` | `blockId` (uuid) | Soft delete: `removed_at = now()`, `removed_by` = session staff, only where `removed_at IS NULL`. Missing or already removed → no-op / `NOT_FOUND` without detail. |

The block kind shown in the admin is derived from its range (one hour = slot, one Yangon day = day, else range). The note is staff-only and never appears in a mobile response.

**Files.** `src/lib/server/consultation-blocks.ts` (+ tests), actions in `src/app/(workspace)/consultations/actions.ts`, `BlockDatesDialog.tsx`, block UI in `ConsultationDaySheet.tsx` and `ConsultationCalendar.tsx`, the month/day reads (block data), dictionaries; `prisma/schema.prisma` re-pulled (`npm run db:pull`). Mobile side (in 03.3): availability and the booking insert skip active blocks.

**Acceptance.**
- [ ] Block a slot, a day, a range: the mobile availability no longer offers those times; existing bookings in them stay and still show.
- [ ] Unblock restores the times; the row keeps `removed_at`/`removed_by`.
- [ ] A block ending in the past, a range over 366 days, `from > to`, or an extra field → `INVALID`.
- [ ] Non-staff are refused; `created_by`/`removed_by` are the session staff.
- [ ] The note never appears in any mobile response (mobile test).

## User flow
1. Student books (or cancels) a consultation in the mobile app (mobile doc).
2. Staff opens **Consultations**: the month calendar shows booking counts per day; blocked days are greyed.
3. Staff clicks a day: the right panel lists 09:00–20:00 with booking cards and blocks; **Show cancelled** adds cancelled bookings.
4. For an online booking staff paste the meeting link; the student sees it in the app.
5. When the student is late staff mark **Delayed**; after the call **Complete** or **No-show** (final, confirmed).
6. Staff block a slot, the day, or a date range (with an optional note) and can unblock.
7. The My Work tile shows today's open bookings and links here.
8. Plan form (feature 04) enables **Send plan** once a completed booking exists.

## Data
| Table | Fields |
| --- | --- |
| `booking` | `id` (uuid), `journey_id`, `mode`, `meeting_link`, `starts_at` (timestamptz), `timezone` (`Asia/Yangon`), `status` (`scheduled | delayed | completed | cancelled | no_show`), `completed_at`, `completed_by` → `users.id` |
| `student_journeys` | `id`, `student_id` (→ `users.name` for the card) |
| `consultation_blocks` (new) | see SQL C |

- Live partial unique indexes: one open booking per journey, one open booking per time (`booking_one_open_per_slot`). CHECK `booking_completion_check` keeps `completed_at`/`completed_by` with `completed`.

## Rules and edge cases
- Every read and action re-checks `admin` or `super_admin` from the session; all staff see every booking and can do every action (assignment and "Mine" come in [15](15-staff-management.md)).
- Complete and No-show are final (no undo). Delayed keeps the booking open and the slot held.
- Each staff write is one conditional statement and idempotent on retry; a lost race returns the current state's code.
- Times display in `Asia/Yangon`; stored UTC. Yangon day boundaries are computed in SQL.
- Completing a booking creates no plan, checklist, or tasks.
- A block only stops new bookings; it never cancels or hides existing ones.
- Errors are codes only; text comes from the dictionaries.

## Mocks to delete
- "consultations" tile mock in `src/features/dashboard/mocks/my-work-data.ts` (real count in 03.5).
- Inbox call booking: `InboxCallSheet.tsx`, `isCallSlotTaken`, its store code (03.4).
- `intake.consultation` stays for 02.

## Acceptance checks
- [ ] Server reads and actions tested first: permission denial, wrong id, cancelled booking, idempotent retry, block validation.
- [ ] A booking made in the mobile app appears on the page with Yangon time.
- [ ] Complete persists `completed_by` = signed-in staff and survives reload; mobile shows Done.
- [ ] Mobile cancellation shows as cancelled (with the toggle); no actions on it.
- [ ] Blocks hide times from mobile availability and never touch existing bookings.
- [ ] No checklist rows created.
- [ ] en and my, light and dark, phone width; lint, typecheck, test, build pass.

## Decisions from grilling
Settled in the main session's grill on 2026-12-01 and approved by the user, SQL C included.

1. **Page.** New sidebar item **Consultations** at `/consultations`: month calendar with counts, day panel on click (every hourly slot, booking cards, blocks), **Block day**, **Block dates…**, **Show cancelled**. The user asked for a clearly distinct blocked style and a polished page that matches the sibling screens, also at phone width.
2. **Staff actions.** Complete, No-show, Delayed. Delayed = running late, still open, slot held. Complete and No-show are final; Complete unlocks 04. Every staff member (admin and super_admin) sees every booking and can do everything. Worked example: a 14:00 call where the student is late is marked Delayed at 14:05; the slot stays taken; at 14:50 staff mark Complete and the student's app shows Done.
3. **Online link.** Staff paste an optional `https://` meeting link per online booking; no push (area 19).
4. **Blocks.** Slot, day or date range; any staff can block or unblock; a block never changes existing bookings; Unblock is a soft delete; the note is staff-only. Worked example: staff block 12–18 Dec with note "Office closed"; a student opening the app on 11 Dec sees no times for 12–18 Dec, and a booking already on 13 Dec stays and still shows on the admin page.
5. **Removals.** Inbox mock call booking removed; `intake.consultation` stays for 02.
6. **Dashboard.** The My Work "consultations" tile becomes a real count of today's open bookings and links to `/consultations`.
7. **Language.** English required, Myanmar optional with English fallback; the block note is free staff text stored as typed.
8. **Lead decisions (low-stakes).** The day panel is a right-side `Sheet` at every width (full width on phone); Complete and No-show are allowed only once the call has started; `setMeetingLink` only on open online bookings; page state in the URL (`month`, `day`, `cancelled`).
9. **Build notes (03.4).** Bookings are written by the mobile app, not admin actions, so the page has a **Refresh** button (invalidates `consultationKeys.all`) and the day query refetches each time a day opens; everything else keeps `staleTime: Infinity`. The month count covers only the 09:00–20:00 grid hours, so it always matches the day panel. A meeting link is returned only when it starts with `https://`. Month and weekday names come from the dictionaries (the browser may lack Myanmar date data). Old Inbox "call" chat messages saved in the browser by the mock still render; only the booking sheet was removed.

## Links
- [Mobile booking/cancel + endpoints](../../../meetta-v3/docs/features/03-consultation-booking.md)
- [02 Students](02-students.md) · [04 Send plan](04-send-plan.md)
- Old plan: `meetta-v3/docs/reference/admin-plan-confirmation-api.md` ("Admin screens and forms", "Staff reads and actions")
