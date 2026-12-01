# 19 — Notifications

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile notifications](../../../meetta-v3/docs/features/19-notifications.md)

## Goal
A real staff bell: notifications for new submissions, new student messages and change requests, each linking to its item. Split out of area 13 on 2026-12-01.

## Current state (from code)
**Notifications** — `src/common/components/AppHeader.tsx` bell button with hardcoded badge `5` (admin) / `3`; no handler, no list.

**DB** — No notification or device tables exist in Prisma.

## Steps

The ordered step list lives in [19-notifications.md](../../../meetta-v3/docs/features/19-notifications.md#steps). This doc details step 19.1.

### 19.1 Notifications

_Details at this step's grill._

## User flow
1. Bell count comes from the server.
2. Bell lists staff notifications (new submission, new student message, change request) and links to the item.

## Data
- Notifications: **Open:** staff notifications as a query over `activity` (no table) vs a `notifications` table with read state.

## API contract
Server Actions / reads in `telent-os`:

| Action | Input | Result / errors |
|---|---|---|
| `listNotifications()` / `markRead(ids)` | — | depends on the open data choice |

Student notifications and push delivery: [mobile 19](../../../meetta-v3/docs/features/19-notifications.md).

## Rules and edge cases
- **Open:** do staff get email/push, or in-app bell only?

## Mocks to delete
- Hardcoded bell badge in `AppHeader.tsx`.

## Acceptance checks
- [ ] Bell count matches unread notifications.
- [ ] Each notification opens its item.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile 19](../../../meetta-v3/docs/features/19-notifications.md) · [13 Inbox](13-inbox.md) · [20 Dashboard metrics](20-dashboard-metrics.md)
- `meetta-v3/docs/reference/meetta-system-fixes.md` §21
