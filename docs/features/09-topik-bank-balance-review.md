# 09 — TOPIK and bank balance review

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/09-topik-bank-balance.md)

## Goal
Staff see each student's long-term TOPIK and bank-balance progress (student-reported, read-only) and review the final evidence: the TOPIK certificate and the bank papers. Student ticks and typed amounts are never staff approvals.

## Current state (from code)
- `src/features/students/components/StudentGoals.tsx` ("Long-term goals" card on student detail) is fully static: TOPIK Level 2 steps `study → register → test → score → upload`, bank 48M MMK steps `plan → save → hold → certificate`, progress bars hardcoded to step 2, dates from `en.json` (`detail.checkOct7`, `detail.topikNote`, `detail.bankNote`). Not per student.
- `detail.bankNote` states the intended rule: amount is typed by the student, Meetta never connects to the bank, only staff see the number.
- Documents rows `topik` and `bank` start `longTerm` ("Fills from the TOPIK/bank goal"); `DocumentReviewView` blocks decisions while `longTerm`. The review route accepts `topik`/`bank` and treats each as one paper with the generic 3 legalized checks.
- Dashboard "From the app · no action needed" (`src/features/dashboard/components/AppActivityPanel.tsx`, mock `appActivities` in `src/features/dashboard/mocks/my-work-data.ts`): "ticked TOPIK registered", "updated bank amount 30M → 36M MMK". Note: "Student ticks never become Meetta approvals."
- Student `now` keys `topik` ("TOPIK registration") and `bank` ("Bank: saving") exist only as fixtures.
- DB template (revision 1 (`meetta-v3/prisma/task-templates/revision-1.json`)), both `config.duration=long_term`:
  - TOPIK: `topik:register` upload `submission` (registration slip, no review) · `topik:test` manual (opens at test date) · `topik:score` `recorded_outcome` `target-level-reached` · `topik:upload` `review`, `reviewScope=attempt`, prerequisite score reached.
  - Bank: `bank-balance:plan` manual · `bank-balance:save` `goal_check_in` · `bank-balance:hold` manual · `bank-balance:upload` `review` with `expectedPapers` bank certificate + statement (required) and parent support (required when account owner is father/mother); approval completes `bank-balance:certificate`. Reviewed as one submission today (ponytail note in code).
- Student-reported values (target level, balance, sponsor) live in `tasks.progress` / `task_steps.progress` jsonb (dbml guide).

## Steps

The ordered step list lives in [09-topik-bank-balance.md](../../../meetta-v3/docs/features/09-topik-bank-balance.md#steps). This doc details steps 09.3.

### 09.3 TOPIK and bank review

_Details at this step's grill._

## User flow
1. Student detail "Long-term goals" shows real TOPIK target, current step, test date, score outcome, and bank target vs latest reported amount with report date and account owner.
2. Activity feed shows student updates (registration slip uploaded, amount changed) as information only.
3. When `topik:upload` or `bank-balance:upload` has a `submitted` attempt, the Documents row moves to `Checking` and staff review it like Passport (07): files, checks, approve or correction.
4. Bank review shows each expected paper with its files; staff check certificate amount and issue date against the plan target.
5. Approval completes the step (bank also completes `bank-balance:certificate`).

## Data
- Read: `tasks`/`task_steps` for keys above (`status`, `progress`, `submitted_at`, `completed_at`, `due_at`), `student_plans.topik` and route `bank_proof_*_krw` for targets.
- Review: mobile-owned submission tables; admin writes `submission_reviews` (07 contract).
- **Proposed:** record the verified issue date on `evidence_files.issued_on` at approval (dbml freshness rule for visa bank proof).

## API contract
- Reuse `getReview` / `decideSubmission` from [07](07-passport-review.md#api-contract).
- `getLongTermGoals(journeyId)` read (Server Component): TOPIK and bank step states + progress.
- **Open:** a `recordTopikScore` Server Action if staff, not the student, record `topik:score` (`recorded_outcome`).
- Student check-ins and uploads: [mobile 09](../../../meetta-v3/docs/features/09-topik-bank-balance.md).

## Rules and edge cases
- Student-reported amounts and ticks are display-only for staff; they never set a review status.
- The reported bank amount is staff-only on the admin side; it never appears in other students' views, the inbox list, or notifications.
- Bank parent-support paper is required only when `progress` says the account owner is father or mother.
- Approve only the latest attempt; same stale/idempotency rules as 07.
- **Open:** what the admin role is for TOPIK registration (slip is `submission`, no review): view only, or can staff reject a wrong slip?
- **Open:** who records the TOPIK score outcome, student or staff, and whether staff can override it.
- **Open:** can staff edit the bank target or reported amount (e.g. after a call), or is it student-only?
- **Open:** bank papers as one decision (current template) or per-paper (`reviewScope=paper`)?
- **Open:** freshness: who rechecks the bank certificate for the visa (11) and when it expires.

## Mocks to delete
- Static goal content in `StudentGoals.tsx` and its `en.json`/`my.json` keys (`detail.topikGoal`, `bankGoal`, `checkOct7`, `checkOct9`, `topikNote`, `bankNote` text, `december`).
- `appActivities` topik/bank entries in `my-work-data.ts` (the rest goes in 13).
- `topik`/`bank` rows in `initialDocumentStatuses` / `createPapers`; `now` fixtures `topik`, `bank` in `students-data.ts`.

## Acceptance checks
- [ ] Goals card shows a real student's TOPIK step and latest reported bank amount with date.
- [ ] A student balance update appears for staff without changing any review status.
- [ ] TOPIK certificate approve/correction works end to end.
- [ ] Bank upload with father as owner requires the parent-support paper.
- [ ] Bank approval completes both upload and certificate steps on mobile.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile 09](../../../meetta-v3/docs/features/09-topik-bank-balance.md) · [07 Passport review](07-passport-review.md) · [11 Visa review](11-visa-review.md)
- `meetta-v3/docs/reference/meetta-dbml-guide.md` (`progress` jsonb)
