# 08 — Photo and legalized papers review

> Draft — confirm in this feature's /grill-me before building.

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

The ordered step list lives in [08-photo-legalized-papers.md](../../../meetta-v3/docs/features/08-photo-legalized-papers.md#steps). This doc details steps 08.3.

### 08.3 Per-paper review

_Details at this step's grill._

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
- NRC papers need both slots before approve. **Open:** block approve when a required slot has no file, or leave it to the checks?
- **Open:** is a correction sent per paper immediately, or batched into one student message after the whole attempt is reviewed?
- **Open:** checks per document type — Photo needs its own criteria (today it shows legalized checks).
- **Open:** how the "Change requested" status maps when only phase N is in review but phase N-1 is complete.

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
_Empty until this feature's /grill-me._

## Links
- [Mobile 08](../../../meetta-v3/docs/features/08-photo-legalized-papers.md) · [07 Passport review](07-passport-review.md)
- `meetta-v3/docs/reference/meetta.dbml` (`submission_papers`, `submission_file_paper`)
