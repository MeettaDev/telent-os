# 08 — Photo and legalized papers review

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/08-photo-legalized-papers.md)

## Goal
Staff review the Photo ×2 attempt as a whole, and review Legalized papers paper by paper inside one batch attempt, including NRC front/back slots. A correction on one paper leaves the other papers' approvals intact.

## Current state (from code)
- Same review screen as 07: `src/features/students/components/DocumentReviewView.tsx` at `students/[studentId]/review/photo` and `.../review/legalized`. All mock (`students-store.ts`, `students-data.ts`).
- Legalized papers: `createPapers("legalized")` makes one `PaperReview` per `paperKeys` (10: `fatherNrc`, `yourNrc`, `motherNrc`, `household`, `birth`, `matriculation`, `marks`, `relation`, `income`, `employment`). Left rail lists papers with `v{n}` and OK/Fix/new; header counts "N papers · M OK".
- Per-paper decision via `decidePaper`; document status is `approved` only when every paper is approved, `fix` if any is `fix`, else `checking`. When all six document rows are approved and `now` is `nrc|mofa|fixRequested`, the student moves to `documentsApproved`.
- Front/back: the canvas draws two placeholder cards labelled "NRC · front" / "NRC · back" for every legalized paper (not only NRC papers). "Compare with v1" shows a fake v1 with "Back side missing". No real slot mapping.
- Inbox file sheet (`src/features/inbox/components/InboxFileSheet.tsx`) can request one paper (`fatherNrc`) again; `requestInboxFile` marks only that paper `fix`.
- Header copy is hardcoded "step 1 of 4" and "upload v2 · received Oct 1" (`en.json` `studentWorkspace.review.subtitle`); dashboard task `mofa` says "MOFA papers · step 3 of 4". The UI does not model the 4 phases.
- Photo: single paper `photo`, same 3 legalized checks (see 07 gap).
- DB template (revision 1 (`meetta-v3/prisma/task-templates/revision-1.json`)): `photo-x2:upload` is `reviewScope=attempt`. Legalized papers is one task with 4 sequential upload steps `legalized-papers:<phase>` (`reviewScope=paper`), each with `task_papers` rows (`paper_code`, `requirement`, `config.slots` for front/back, `minimumFiles`, `group`). Phase list and paper keys come from mobile mock `multi-stage-workflows`.

## Steps

The ordered step list lives in [08-photo-legalized-papers.md](../../../meetta-v3/docs/features/08-photo-legalized-papers.md#steps). This doc details steps 08.3 and 08.4.

### 08.3 Per-paper review

**Builds after 08.2.** Rules, SQL, status table and carry-over: [mobile 08.2](../../../meetta-v3/docs/features/08-photo-legalized-papers.md#082-legalized-papers-batch-with-nrc-front-and-back-slots).

**Scope.** All staff (admin, super_admin) review Photo and Application form on the 07.2 Passport review page unchanged (`/students/[studentId]/review/photo-x2`, `/review/application-form`; 4 guidance checks, Approve, Request fix, Request a new copy), and Legalized papers paper by paper at `/students/[studentId]/review/legalized-papers` (Q8): the current stage's open attempt, a left rail of its papers, NRC front and back side by side, Approve or Fix per paper (Q7), reopen an approved paper while the stage is open (Q9), and history. The Documents to review tile and `/students?review=waiting` count these steps with no new SQL (07.2 rule: any active step with a `submitted` latest attempt). The student page's Checking rows link to the review page.

**Read (`evidence-review.ts`).** Generalized from Passport to a task key: `passport-copy`, `photo-x2`, `application-form` (attempt scope) and `legalized-papers` (paper scope: the stage step that has a `submitted` attempt, else the current one; a stage switcher lists all 4 with status). Paper scope adds per paper: code, title (`config.title`, staff language, Myanmar falls back to English), requirement, group, slots, derived status (mobile rule, through `carried_from_id`), files with side for each attempt, and every paper review. Copied step text (guidance, check labels) is filled with the same `{{school}}`/`{{course}}`/`{{level}}` filler as the checklist read (edge-cases B5; the filler in `student-checklist.ts` is the source; mobile `build-checklist.ts` must match it).

**Decide (`decideSubmission`, one Pool transaction, journey lock).** Adds `paperId` for paper scope: required when the step's `reviewScope` is `paper`, refused otherwise (`PAPER_SCOPE_MISMATCH`); the paper must be in the attempt (`PAPER_NOT_IN_ATTEMPT`). Input per paper: `decision`, `reasons` (stage `preparationChecks` ids + `other`), `feedback` (required for Fix, 1–2000), `staffNote`, `expectedPaperCount` (that paper's review count on that attempt; else `ALREADY_DECIDED`, idempotent same-decision retry succeeds). Rules:
1. Open attempt (`submitted`): staff may decide a paper and change it again before the attempt closes (one more review row; the latest counts). Nothing on the attempt or step changes until every paper in the attempt has a review.
2. Close (the decision that leaves no undecided paper): attempt `approved` if every paper's latest review is approved, else `changes_requested` (the status is written once, at close). Then the step: `completed` + `completed_at` when every **required** paper's derived status is Approved (flagged optional papers don't block), unlocks and `current_stage` by `checklist-status.ts`; otherwise step `changes_requested` and task `current`.
3. Reopen an approved paper (Q9): only when the step is not `completed` (else `STAGE_COMPLETED`), with reason and feedback, `expectedPaperCount` as above. It appends a `changes_requested` review to the newest active-checklist attempt containing the paper. On an open attempt it is a fix within it; while another attempt on the step is open, a reopen on a closed attempt appends the review only (no attempt or step status changes; the open attempt's close then reads the derived statuses and makes the step `changes_requested`, lead call 08.3 review); with no open attempt, a closed `approved` attempt and the step move to `changes_requested`, and a closed `changes_requested` attempt changes no status. While a newer attempt is open the reopen stays hidden from the student until that attempt closes, and rule 2 reads derived statuses, so the stage can't complete over it.
4. Plan replaced after the page loaded → `STALE_ATTEMPT` (07.2).
5. Every review row written here takes the journey row lock (`FOR UPDATE`, as the student send does) and then sets `reviewed_at = clock_timestamp()` (not `now()`): the student read hides a review made after a newer attempt was sent by comparing `reviewed_at < submitted_at`, and a transaction that started before the student's send would otherwise stamp an earlier time (meetta-v3 backend and security, 08.2). Test: send first, reopen waiting on the lock → the reopen stays hidden while the attempt is `submitted`.

**Page (existing `DocumentReviewView`, Legalized mode).** Header: student, "Legalized papers", the real stage ("Notary · stage 2 of 4") and attempt N (replaces the hardcoded "step 1 of 4" copy). Left rail: the attempt's papers with `v{n}` (attempt count for that paper) and OK / Fix / new; papers approved earlier show Approved with their attempt. Canvas: the selected paper's files, NRC Front and Back in their own slots; "Compare with v1" shows the paper's real previous files (hidden when there are none). Right: Approve, Fix (dialog: the stage's check lines as reasons + Other, message prefilled and editable, en/mm switch as 07.2), Staff note; Reopen on approved papers while the stage is open. History below: every attempt with its papers, files and each paper decision. The Inbox "request this paper again" button stays hidden until 13. Phone width: one column (stage switcher, paper list as a select, files, actions full width, history).

**Status and stale actions.** Mobile 08.2 tables apply; staff rows: two staff decide the same paper → second `ALREADY_DECIDED`, page refetches; two staff decide the last two papers → journey lock serialises, the later one closes the attempt; reopen after the stage completed → `STAGE_COMPLETED`, refetch; two reopens of one paper → `ALREADY_DECIDED`.

**Mocks deleted.** `paperKeys`, the legalized and photo parts of `createPapers` and `initialDocumentStatuses` (`students-data.ts`) and their store paths, the placeholder front/back canvas and fake v1 compare, the hardcoded subtitle in `en.json`/`my.json`, the `fatherFile` fixture in `InboxFileSheet.tsx` (button hidden), dashboard task copy "MOFA papers · step 3 of 4" if mock.

**Files.**
- backend (telent-os): `src/lib/server/evidence-review.ts` (+ test), the decide Server Action and `src/features/students/types/review.ts` (paper fields, one rule source), `checklist-status.ts` use, the shared placeholder filler.
- ui + ux (telent-os): `DocumentReviewView.tsx` (split into Legalized sections, files under 250 lines), `ReviewFixDialog.tsx`, the review route, `StageTasksCard.tsx` links, dictionary keys under `studentWorkspace.review.legalized.*`.

**Acceptance checks.**
- [ ] Photo and Application form: Request fix, Approve, Request a new copy on the UAT student as 07.2; Application form checks show the school name, not `{{school}}`.
- [ ] Legalized stage 1 attempt 1: approve 8, Fix 1 → student sees nothing until the 9th decision, then only that paper Fix needed; 8 stay Approved.
- [ ] Attempt 2 with the one paper → approve → stage completed, Notary current on mobile after refresh.
- [ ] NRC front and back in their own slots; Compare shows the real previous upload.
- [ ] `node --test` (rolled-back DB test): `PAPER_NOT_IN_ATTEMPT`, `PAPER_SCOPE_MISMATCH`, `ALREADY_DECIDED` per paper and idempotent retry, close rule, flagged optional doesn't block, reopen on an open/approved/changes_requested attempt, `STAGE_COMPLETED`, reopen while a newer attempt is open can't let the stage complete, `STALE_ATTEMPT`.
- [ ] Tile and filter count Photo, Application form and Legalized waiting steps and match.
- [ ] en and my, light and dark, desktop and 375 px.
- [ ] Test data: decisions are permanent; only on the UAT student, noted in history.

### 08.4 Review papers as they arrive

**Builds with mobile 08.4.** Rules, stage status, status table and stale actions: [mobile 08.4](../../../meetta-v3/docs/features/08-photo-legalized-papers.md#084-legalized-per-paper-sending). Base commit telent-os `dev` `25be601`.

**Scope.** Students now send each Legalized paper as its own attempt, so a stage can have several open attempts. Staff decide each paper as soon as it arrives; the page and the decide rules stop assuming one open attempt per stage.

**Decide and reopen (`evidence-review-papers.ts`, `evidence-review-tx.ts`).**
- Rule 1 (open attempt) and the close test (`closedStatus`) are unchanged.
- Rule 2 (step after a close) and rule 3 (reopen) write the step status from the shared stage rule (`src/shared/evidence/stage-status.ts`, byte-identical with meetta-v3 `shared/evidence/`): completed when every required paper is Approved and none is Checking; else `changes_requested` if any required paper is Fix needed; else `current` if any is To do; else `submitted`. Completion still unlocks the next stage by `checklist-status.ts`.
- Only `legalized-papers:stage-*` steps take these rules (shared `isLegalizedStage`); visa papers and other paper-scope steps keep 08.3 unchanged (security B3).
- Reopen: allowed while the stage is not `completed` (`STAGE_COMPLETED`) and the paper is in no open attempt (`PAPER_CHECKING`, security B1); appends the Fix review to the newest active-checklist attempt containing the paper; a closed `approved` attempt moves to `changes_requested`; the step takes the stage rule. The "another attempt is open → review only" branch goes: other open attempts hold other papers. Rule 5 (journey lock, `clock_timestamp()`) stays.
- Paper status for the stage rule comes from the shared `paperStatus` (any open attempt → Checking; decisions on an open attempt count only once it closes), replacing `paperStatusOf` for Legalized (edge-cases 6).
- Carry-over (05.1 confirm, `plan-confirmation-papers.ts`): a Legalized carried step takes `stageStatus` (edge-cases 4).
- A Fix on a one-paper attempt closes it; it can't be switched to Approve (the student resends). Approve can still be reopened.
- A decision on an attempt of a `completed` stage never moves the step back (an old batch attempt can't be open on a completed stage under the rule).

**Read and page (`evidence-review.ts`, `DocumentReviewView` Legalized sections).**
- Stage shown: the first stage with an open attempt, else the current one (`pickStage` reads attempts, not `step.status === 'submitted'`, edge-cases 9); the stage switcher stays.
- Left rail: every paper of the stage with its status (Checking first, then Fix needed, To do, Approved) and `v{n}` = that paper's attempt count; selecting a Checking paper opens its open attempt; Approve / Fix act on that attempt. To do papers show "Not sent yet" and no actions.
- Header: "<stage> · stage n of 4" and the selected paper's `v{n}` (replaces "attempt N" for the stage).
- History: unchanged (every attempt with its papers, files and decisions).
- Documents to review tile and `/students?review=waiting` (`students.ts` `WAITING_REVIEW`): for `legalized-papers:stage-*` steps count any `submitted` attempt (today only the latest attempt counts, so an older open paper drops off; edge-cases 3); other steps keep the latest-attempt clause (completed arrival steps hold two old open attempts). Tile and filter share the SQL.

**Files (one editor each).**
- backend (telent-os): `src/shared/evidence/stage-status.ts` (copy of the meetta-v3 file, + test), `src/lib/server/evidence-review-papers.ts`, `evidence-review-tx.ts`, `evidence-review.ts` (`pickStage`), `students.ts` (`WAITING_REVIEW`), `plan-confirmation-papers.ts` (carry-over) (+ tests, rolled-back DB test: two open attempts on one stage, decide each, reopen with another open).
- ux (telent-os): `DocumentReviewView` Legalized sections (rail with all papers, header), keys under `studentWorkspace.review.legalized.*` (en/my).
- ui (telent-os): look check at desktop and 375 px, light and dark.

**Acceptance checks.**
- [x] Two papers sent separately on the 08.4 test student's Originals → both in the rail as Checking; deciding one doesn't touch the other's attempt.
- [x] Approve the last open required paper with every required Approved → stage completed, Notary current.
- [x] Fix one paper while another is open → stage `changes_requested` at once; student sees the Fix.
- [x] Reopen an approved paper while other attempts are open → paper Fix needed, stage `changes_requested`.
- [x] Tile and filter counts match with several open attempts on one stage.
- [x] en and my, light and dark, desktop and 375 px; `npm run build`.

## User flow
1. Documents row shows Photo / Legalized papers `Checking` when a step has a `submitted` attempt.
2. Photo: identical to 07 (whole-attempt approve or correction).
3. Legalized: staff opens the review for the current phase step. Left rail lists the papers in this attempt (only papers sent in it; earlier-approved papers show as approved from earlier attempts).
4. For each paper staff sees its files by slot (front/back where `config.slots` exist), runs checks, then approves or requests a correction for that paper.
5. When every required paper of the phase step is approved, the step completes and the next phase unlocks (06 rules).
6. Correction on one paper: the student resends only that paper; the new attempt contains just that paper; older evidence and decisions stay.

## Data
- Mobile-owned: `submission`, `submission_papers` (papers in this attempt), `submission_file`, `submission_file_paper.side` (`front|back`), `evidence_files`.
- Admin writes `submission_reviews` with `paper_id` set (one row per paper decision) plus `staff_note` (proposed in 07).
- Read `task_papers` (`paper_code`, `requirement`, `config.title`, `config.slots`, `config.order`) for labels and slots; `requirement` `not_required`/`pending_decision` papers are hidden or flagged.

## API contract
Reuse `getReview` / `decideSubmission` from [07](07-passport-review.md#api-contract) with `paperId` set for legalized papers. Extra error: `PAPER_NOT_IN_ATTEMPT` (paper not linked to this attempt via `submission_papers`). Upload contract: [mobile 08](../../../meetta-v3/docs/features/08-photo-legalized-papers.md).

## Rules and edge cases
- A paper decision must target a paper that has evidence in that exact attempt (dbml rule); reject cross-step and cross-attempt links.
- Paper decisions aggregate: attempt is `approved` when all its papers are approved, `changes_requested` if any is; the step completes only when every required paper of the step has a qualifying approval (possibly across attempts).
- Approving a paper never reopens or changes another paper's approval.
- NRC papers always have both slots: the send refuses a missing side (mobile 08.2).
- Corrections reach the student together, when every paper in the attempt is decided (lead call).
- Checks per document: Photo and Application form use their 4 guidance lines (07 Q2); Legalized papers take reasons from the stage's check lines (Q7).
- The task row shows the stage in review ("Notary · Checking"); completed stages stay completed.

## Mocks to delete
- `paperKeys`, legalized/photo parts of `createPapers`, `initialDocumentStatuses` in `src/features/students/mocks/students-data.ts`.
- Placeholder front/back canvas and fake v1 compare in `DocumentReviewView.tsx`; hardcoded "step 1 of 4" copy in `en.json`/`my.json`.
- `fatherFile` fixture in `InboxFileSheet.tsx` (paper re-request moves to real data).

## Acceptance checks
- [ ] Multi-paper batch: staff approves 9 papers and sends 1 back; 9 stay approved.
- [ ] NRC front and back files show in their own slots.
- [ ] Student resends the one paper → new attempt with only that paper; earlier attempt, files and decisions remain visible.
- [ ] Deciding a paper not in the attempt returns `PAPER_NOT_IN_ATTEMPT`.
- [ ] All required papers approved → step completes, next phase unlocks on mobile.
- [ ] Photo approve/correction works as Passport.

## Decisions from grilling
Area grill 2026-12-02: see the [mobile doc](../../../meetta-v3/docs/features/08-photo-legalized-papers.md#decisions-from-grilling) (Q1–Q9 and lead calls). Admin-specific: Q7 Approve or Fix per paper with check-line reasons; Q8 existing review page with paper rail, Photo and Application form on the Passport page; Q9 reopen only while the stage is open.

## Links
- [Mobile 08](../../../meetta-v3/docs/features/08-photo-legalized-papers.md) · [07 Passport review](07-passport-review.md)
- `meetta-v3/docs/reference/meetta.dbml` (`submission_papers`, `submission_file_paper`)
