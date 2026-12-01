# 11 — Visa review

> Draft — confirm in this feature's /grill-me before building.

Platform: Admin (`telent-os`) · Other side: [mobile doc](../../../meetta-v3/docs/features/11-visa.md)

## Goal
Staff review the student's TB test result and the visa paper set (per paper, reusing earlier approved evidence where allowed), see the embassy receipt, and record the visa result so the student moves to Arrival.

## Current state (from code)
- No visa screen in the admin. Only fixtures:
  - Student `now` key `tb` ("TB test · Hospital result pending", turn `office`) in `src/features/students/mocks/students-data.ts` / `en.json`.
  - Dashboard waiting item "TB result · Nine Star Polyclinic · Check Oct 2" (`src/features/dashboard/mocks/my-work-data.ts`).
  - Inbox incoming fixture "The hospital says results on Friday." (`inboxWorkspace.incoming.su`).
  - `JourneyProgress.tsx` stage 4 "Visa" with hardcoded "Feb 15".
  - Universities program field `visa` (free text, e.g. "D-2") in `src/features/universities/university-record.ts`.
- `en.json` also holds unused legacy keys from the old admin (`visaChecklist`, `visaDocumentSet`, `tbTestAppointment`), not rendered by any current screen.
- DB template (revision 1 (`meetta-v3/prisma/task-templates/revision-1.json`)), task `visa-application`, prerequisite `acceptance-tuition` = `admission-certificate-received`. Sequential steps:

| Step | Kind / actor | Completion | Notes |
|---|---|---|---|
| `visa-number` | appointment / student | manual | — |
| `tb-test` | upload / student | review, `reviewScope=attempt` | `acceptedHospitals`: `nine-star`, `bawga`, `mandalar` |
| `visa-papers` | upload / student | review, `reviewScope=paper` | papers from mobile mock `visa-papers`; config `reuseEarlierEvidence`, `requiresFreshIssueDate` (bank: within 1 month), `feePaidAt=embassy` |
| `embassy-submit` | upload / student | submission | embassy receipt, no review |
| `visa-result` | external_milestone / embassy | recorded_outcome `issued` | `portalUrl` visa.go.kr |

## Steps

The ordered step list lives in [11-visa.md](../../../meetta-v3/docs/features/11-visa.md#steps). This doc details steps 11.2.

### 11.2 Visa review and result

_Details at this step's grill._

## User flow
1. Process view (06) shows the Visa task after the admission certificate is recorded (10).
2. TB result attempt → staff review like Passport (07); check the hospital is one of `acceptedHospitals`.
3. Visa papers attempt → per-paper review like Legalized papers (08). Papers reused from earlier approved evidence (passport, legalized/school papers, identity, TOPIK) show as already approved with their source; the bank certificate needs a fresh one.
4. Student hands in at the embassy and uploads the receipt; staff can view it.
5. Staff record the visa result (`issued` or not, with date) after checking the portal; `issued` unlocks Arrival.

## Data
- `tasks` / `task_steps` / `task_papers` for the steps above.
- Mobile-owned submission tables; reuse links an existing `evidence_files` row to the new attempt (dbml: reuse only when source approval and destination rules allow).
- `evidence_files.issued_on` for the bank freshness check (set at approval, see 09).
- Admin writes `submission_reviews` (07) and step outcomes via `recordStepOutcome` (10).

## API contract
- Reviews: `getReview` / `decideSubmission` from [07](07-passport-review.md#api-contract), with `paperId` for visa papers (08 rules). Extra error: `EVIDENCE_TOO_OLD` when approving a `requiresFreshIssueDate` paper whose `issued_on` is outside the window.
- Visa result: `recordStepOutcome` from [10](10-university-application-review.md#api-contract) on `visa-result` (actor `embassy`, recorded by staff).
- Uploads, reuse and receipt: [mobile 11](../../../meetta-v3/docs/features/11-visa.md).

## Rules and edge cases
- Preserve all earlier attempts and evidence; a reused file is linked, not copied, and keeps its original approval history.
- Fresh-date papers cannot be approved without an `issued_on` inside the window.
- A not-issued visa result does not complete the step. **Open:** next action (re-apply, plan change)?
- **Open:** who enters `issued_on` for the bank certificate — staff at review, or the student at upload?
- **Open:** is a reused paper auto-approved, or must staff confirm it again in the visa set?
- **Open:** TB from a hospital outside `acceptedHospitals`: block or allow with a staff note?
- **Open:** who records `visa-number` (appointment, manual) — student only?

## Mocks to delete
- `tb` `now` fixture and `waitingItems` "tb" entry; `inboxWorkspace.incoming.su` fixture (with 13).
- Unused legacy visa keys in `en.json`/`my.json` if still unused.
- Hardcoded `stageNotes.visa` date.

## Acceptance checks
- [ ] TB result review works with attempt history.
- [ ] Visa paper set: reused papers show source and approval; one paper sent back keeps the others approved.
- [ ] Old bank certificate cannot be approved (`EVIDENCE_TOO_OLD`).
- [ ] Embassy receipt visible to staff.
- [ ] Recording `issued` unlocks Arrival on mobile; history shows staff name and time.

## Decisions from grilling
_Empty until this feature's /grill-me._

## Links
- [Mobile 11](../../../meetta-v3/docs/features/11-visa.md) · [07](07-passport-review.md) · [08](08-photo-legalized-papers-review.md) · [09](09-topik-bank-balance-review.md) · [10](10-university-application-review.md)
- `meetta-v3/docs/reference/task-mock-alignment-plan.md` (Visa uploads row)
