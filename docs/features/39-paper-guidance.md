# 39 Upload guidance (admin)

Mobile side: [meetta-v3 39](../../../meetta-v3/docs/features/39-paper-guidance.md). SQL: [`meetta-v3/docs/sql/39.1-paper-sides.sql`](../../../meetta-v3/docs/sql/39.1-paper-sides.sql).

## Goal

Staff set the guidance of every upload item in Task templates, and the app shows it on the upload page: named sides with an optional sample image each, preparation text, What we check and While you wait. Today most of it is fixed app copy and grey placeholder boxes (user's ask 2026-12-17).

## Current state (2026-12-17, telent-os `58aab0d`, meetta-v3 `b2360c7`)

- Upload items in the live master: papers on Legalized papers × 4 stages (10 papers each; the three NRCs have `slots` `front`/`back`), Visa papers (11), Bank balance papers (3), staff-added upload steps with papers (one in test stage `stage-test`); single uploads Passport copy, Photo, Application form, TOPIK register and certificate, Self-introduction, Study plan, Invoice + tuition receipt, TB test, Hand in at the Embassy, Book your flight, Dorm + school check-in, ARC.
- Admin: `PaperDialog.tsx` edits title, group, requirement, slots (only `front`, `back` offered), minimum files, flags. `TextEditDialog.tsx` edits an item's title, description and guidance lines. Step `preparationChecks` (the stage's What we check on paper steps) has no editor. `tree-schema.ts` is strict: every new key is added there.
- Plan confirmation copies the published tree's task, step and paper `config`/`content` whole into the student's copy (`plan-confirmation.ts` 557, 601-602, 620). Publish rewrites `tasks_template`, `task_steps_template`, `task_papers_template` from the tree.
- Admin legalized review labels sides with a hard-coded Front/Back ternary (`students/components/legalized/PaperFiles.tsx:42-46`, `LegalizedHistory.tsx:46`).
- Database: `submission_file_paper.side` CHECK allows only `front`, `back` (`submission_file_paper_side_check`); unique index per (submission, paper, side).
- Mobile: see the mobile doc (screens and server read path).

## Steps

| Step | Repos | What |
|---|---|---|
| 39.1 | telent-os, meetta-v3 server, SQL | Template guidance data, admin editors, sample image upload, admin side names in review; mobile server reads guidance live and signs sample links; named sides accepted on send |
| 39.2 | meetta-v3 app | Paper pages: Legalized and Bank (`PaperManagerScreen`), Visa paper detail |
| 39.3 | meetta-v3 app | Single-upload screens: document detail (Passport, Photo, Application form), TOPIK certificate and slip, Application evidence, TB test, Embassy, Arrival attachments, staff-added items |

## Decisions (grill 2026-12-17, user)

1. **Q1 Scope:** every upload item, in 3 steps (table above).
2. **Q2 Sides:** on papers, sides are upload slots: any number (max 10, as today), each with an English name, an optional Myanmar name and an optional sample image; the student uploads one file per side, as the NRC does today. On single uploads, staff add a named sample gallery only; the student still adds files freely (no slots, no schema change for single uploads).
3. **Q3 Images:** sample images live in the private bucket and reach signed-in users only, through short-lived links. The upload dialog warns: "Use a blurred or made-up sample. No real person's details."
4. **Q4 What we check:** an optional list per paper, plus an editor for the stage list (the paper step's `preparationChecks`). A paper with its own list shows it, and staff's Ask to fix reasons for that paper come from it; a paper without one keeps the stage list. Single uploads keep their guidance lines (already editable).
5. **Q5 While you wait:** short tip lines shown only while staff are checking (sent, not yet decided); hidden otherwise. Single uploads have their own lines; papers have their own or fall back to the stage's; no lines, no card.
6. **Q6 Current students:** display parts (sample images, side names, preparation text, While you wait) come live from the latest published template; rule parts (which sides a paper needs, What we check lists) stay on each student's copy.
7. **Q7 Screens:** match the existing screens; no new designs. Density as today.
8. **Q8 Test content:** the user supplies real content for a few items; agents fill the draft during the build but never publish; UAT publishes once with that content (content list below).

Docs review 2026-12-17: security 5 blocking (B1 slot readers, B2 slot pattern in tree-schema, B3 image key pattern, B4 PNG/WebP metadata, B5 where Fix reasons load) and 4 non-blocking; edge-cases 4 blocking (B1 front/back sweep, B2 live row wins over the copy, B3 re-confirm, B4 missing states) and 5 non-blocking. All folded in below. SQL approved by security as written (rolled-back dry run).

## Lead calls

- **L1 Data shape** (JSON only; `tree-schema.ts` and the mobile server's readers):
  - Shared `guide` object, optional on an upload step's `config` and on a paper's `config`:
    `guide: { preparation?: {en, mm?}, samples?: [{ id, label: {en, mm?}, image?: { key } }], waitTips?: [{en, mm?}] }`.
    Limits: preparation as the description limit; samples max 8; waitTips max 6 lines at the guidance-line limit; labels at the title limit.
  - On a paper with `slots`, `guide.samples` holds one entry per slot with `id` = the slot id (its name and sample image). Adding a side in the dialog adds both the slot and its sample entry; removing removes both. On a paper without slots and on a single upload, `samples` is a free gallery (ids `sample-1`, `sample-2`, …).
  - Paper `config.preparationChecks?: [{ id, label: {en, mm?} }]` (max 20, ids `check-<n>` unique within the paper, at most 40 characters, the send-ack limit; the stage editor's ids follow the same rule in `tree-schema.ts`) is a rule part: copied at plan confirmation, never read live. (edge-cases N2)
  - Paper step `config.preparationChecks` (exists) gets an editor; paper step `config.guide.waitTips` and `guide.preparation` are the stage fallback for its papers.
  - `image.key` is validated in `tree-schema.ts` (draft save and publish) by the L6 regex `^template-samples/[0-9a-f-]{36}\.(jpg|png|webp)$`; any other key is refused (INVALID). (security B3)
- **L2 Slot ids:** `front` and `back` stay; a new side gets the next unused `side-<n>`; ids are never renamed (only names change). One `slotId` schema, `^[a-z0-9]+(-[a-z0-9]+)*$`, 1-40 characters (the SQL CHECK), exported once in telent-os `tree-schema.ts` and mirrored in mobile `server/evidence/rules.ts`; a test on each side asserts it equals the SQL CHECK text. `tree-schema.ts` uses it for both `paperSchema.config.slots` and `paperFieldsSchema.slots` (today's `slug` allows `Side_3`, which the CHECK would refuse at send time) and for `guide.samples[].id` on a slot paper; the draft refuses a slot paper whose sample ids are not exactly its slot ids. (security B2, N4)
- **L2b Every reader of `side`/`slots` moves from the front/back enum to `slotId`** (security B1). Unparseable `slots` fail closed (refuse the upload or send), never act as "no slots". The list is in Files and owners.
- **L3 Side names:** the student's copy decides which slot ids show; each is named by the L4 source's sample label for that id → Front/Back for `front`/`back` (today's copy) → "Side N". The admin review (`PaperFiles`, `LegalizedHistory`) and the staff upload dialog use the same chain.
- **L4 Display source** (edge-cases B2): when the live row exists (`task_steps_template` by `step_key`, `task_papers_template` by `step_key` + `paper_code`), its guide is the only source, and an empty field falls to today's built-in text and images, so a sample staff remove (for example one showing real details) disappears for every student at the next fetch. The copy's `config.guide` is used only when the live step or paper row is gone (S3). Per field, papers go paper → stage: `preparation` and `waitTips` read live paper → live stage → built-in (copy paper → copy stage only when the rows are missing). On a slot paper, samples show only for the copy's slot ids, each taken by id from the source above, else the built-in. The bundled NRC sample keys on slot ids `front`/`back`, not on the slot count. An item staff never fill keeps today's look.
- **L5 Image upload:** a Server Action takes the file (staff only, `requireStaff`), sniffs the received bytes (JPEG, PNG or WebP; never the browser's type or name), checks the size on the received bytes (max 5 MB; `serverActions.bodySizeLimit` raised to fit, content images stay 2 MB), and refuses metadata that can hold a location with "This photo carries location data. Take a screenshot of it and upload that.": a JPEG with APP1 EXIF/XMP, a WebP with an EXIF/XMP chunk, a PNG with an `eXIf` chunk or an `iTXt`/`tEXt`/`zTXt` chunk keyed `XML:com.adobe.xmp` (security B4). The server generates the uuid and the extension from the sniffed type and writes `template-samples/<uuid>.<ext>` to the private bucket, then returns the key; the draft saves the key. The admin preview signs only keys matching the L6 regex, with the content type from the extension (security B3). The upload logs actor id, key, size and refusal reason, never the file name (N2). Replaced or removed images stay in the bucket (shortcut: no cleanup job, as content images).
- **L6 Mobile links:** the mobile server signs a 300 s GET only for keys that match `^template-samples/[0-9a-f-]{36}\.(jpg|png|webp)$` and come from template or copy config, never from a client value; a key that fails is dropped and logged by step and paper code only. Live template rows are looked up only by the `step_key`/`paper_code` of the signed-in student's own copied checklist (session `users.id`), only from the published `*_template` tables, never the draft. The response carries a whitelist (preparation, waitTips, sample id, label, url, expiresAt), never the template `config` (security N1). The app refetches before expiry and on an image load error.
- **L7 Acknowledgments unchanged:** paper sends still require the stage `preparationChecks` ids (today's rule); the app sends them automatically from `step.acknowledgmentIds` (`use-paper-send.ts:62`), so the student never ticks a list that differs from what they see. Per-paper checks are shown and used as Fix reasons only.
- **L7b Links in the app** (edge-cases N3): sample links are signed only on an item's detail read (submissions read and the single-upload detail), never on the checklist read Home uses; images load with `cacheKey` = the storage key, so a new link doesn't re-download or flicker. The upload stores `jpg`, never `jpeg`, to match the L6 regex.
- **L5b Double taps** (edge-cases N5): a second upload of the same file writes a second object; it stays unreferenced under the L5 shortcut. No requestId.
- **L8 Fix reasons:** inside the journey lock, the server loads the decided paper's own `task_papers` row (the paper id from the input, joined to the attempt's `task_step_id` and the student's journey; never a list or ids from the client). Its `config.preparationChecks` ids are the allowed reasons when that array is non-empty; otherwise the step's (an empty array counts as no list). `paperDecisionIssue` validates against that list; a reason id outside it returns INVALID. Today `reasonIds` load from the step in the attempt query (`evidence-review-tx.ts:236-239`) before the paper is known, so this moves. The admin offer and the app's marks use the same rule, one shared function per repo. The list still accepts `other`; `checkIdSchema` (`review.ts:31`, today `guidance-n` only) accepts `check-<n>`; the review read gains a per-paper `checks` field beside the stage one (`review.ts:295`). (security B5, edge-cases N1)
- **L5c Build-time calls (security 39.1 review):** PNG text chunks keyed `Raw profile type …` count as location metadata too; the 6 MB Server Action body limit applies to every action before the staff check (accepted cost of the 5 MB upload); the real R2 upload path (first server-side PUT to a presigned URL here) is proven by one real upload at UAT, then the app signing and loading that key.
- **L9 Who edits:** template editing stays staff (`admin`, `super_admin`) via `requireStaff`, as today.

## Lead calls (user's ask 2026-12-18)

The user asked: What we check and While you wait show in the app only when staff have set them in the database, and staff can edit the two section titles.

- **T1 Data shape:** the shared `guide` object (upload step `config`, paper `config`) gains `checkTitle?: {en, mm}` and `waitTitle?: {en, mm}`, validated in `tree-schema.ts` (draft save and publish) as `titleSchema`: strict object, English required (not blank), each language at most 200 characters (the title limit); Myanmar is stored as `""` when empty (the editor drops a blank title, so empty = absent). Absent means the app's default ("What we check" / "While you wait"). Display parts: read live from the published template (Q6); per field, papers fall back paper → stage like `preparation` and `waitTips` (L4).
- **T2 Editors:** each What we check and While you wait editor has an optional Section title (English and Myanmar, the default as placeholder): the paper dialog (paper lists), the paper step's text dialog (stage lists), and a single upload's text dialog (its guidance points, which the app shows under What we check, and its While you wait).
- **T3 No built-in lists:** the app shows the two lists only when the database holds lines (no fallback text). The admin preview is unchanged; each editor says that with no lines students don't see the section (on a paper: the stage's list is used first).

## Status table (what each side sees)

Per upload item (paper or single upload). "Guide" = preparation text and samples.

| Status | Student sees | Staff (admin review) |
|---|---|---|
| Locked stage | Guide read-only, What we check without marks, no While you wait | as today |
| To do / adding files | Guide, upload slots (one per side for papers), What we check | as today |
| Checking (sent) | Guide, What we check with `…`, **While you wait** card | Ask to fix reasons from the paper's list (L8); side names (L3) |
| Fix needed | Guide, fix reasons on their checks, upload again; no While you wait | as today |
| Approved / completed | Guide, ✓ marks; no While you wait | as today |

Other states (edge-cases B4):
- **Staff upload (36.3):** approved at once, never shows While you wait; staff can't upload over a paper in Checking (as today); the dialog shows one file field per copied slot, named by L3.
- **Not required / pending decision / reused (Visa):** the guide shows as on To do; While you wait never (nothing is being checked for that paper).
- **Read-only (inactive) student:** guide read-only, as the rest of the page.
- **Items completed on send (no staff review, completion `submission`):** no While you wait, ever.
- **Visa papers:** While you wait follows the derived paper status (Checking) while the send waits.
- **Unsent files after the copy's slots change** (re-confirm): on load, the app drops unsent items whose side isn't in the copy's slots (`use-paper-uploads.ts`).

Worked example: Household list (no slots) on Notary gets a sample image "Stamped copy", the tips "Keep the notarized copies flat." After Publish, student 1240 on Originals sees the image on Household list; once they send Notary, the tip shows until staff decide.

## Stale and simultaneous

- S1 Staff publish while a student's page is open: the next fetch shows the new guide; sends are unaffected (display only).
- S2 The template's sides change after a student's copy: the copy decides which sides the student uploads; names follow L3.
- S3 Staff delete an item or paper from the template: the copy's guide, then built-ins (L4). Five student step keys are already gone from the template today, so this path is real. Accepted: a paper deleted, published and re-added with the same title gets its old code back, so older copies show the new paper's live guide (edge-cases N4).
- S4 A signed link expires on an open page: refetch (L6).
- S5 Two staff edit the draft: the existing draft `version` check (STALE).
- S6 An image uploads but the dialog is cancelled or the save is STALE: the file stays unreferenced (L5 shortcut).
- S7 Staff change a paper's What we check after students' copies: current students keep their copy's list (Q6); new students get the new one.
- S8 A send carries a side not in the student's copied slots: refused, as today (`send.ts`).
- S9 Plan re-confirm while sides or per-paper checks changed (edge-cases B3): carried files keep their side ids and are named by L3; a carried Fix needed paper resends against the new slots; carried reviews keep their stored reason ids, whose labels resolve from the paper list, then the stage list, else hidden; never an error.

## Files and owners (39.1)

- **SQL (lead):** `meetta-v3/docs/sql/39.1-paper-sides.sql`, applied on the user's go before backend tests named sides.
- **backend (telent-os):** `src/features/task-templates/tree-schema.ts` (+ test; `slotId`, guide, image key), `schemas.ts`, `src/lib/server/task-template-edits.ts`, `task-template-draft.ts`, `actions.ts`, `next.config.ts` (body size limit), new `src/lib/server/template-samples.ts` (+ test, PNG-with-eXIf case; upload writer and preview signer), `evidence-review-tx.ts` (L8 reasons), `evidence-review-paper-decision.ts` (L8 check on the paper row loaded inside the journey lock; added during the build), `task-templates.ts` (page read returns `guide`, `preparationChecks`; added during the build), `evidence-review.ts` (L8, side names; its `attemptRow`/`paperRow` parses at 290, 330); `slotId` readers (L2b; security B1, edge-cases B1): `paper-uploads.ts` (35 enum and `.max(3)`, 79-84 `sidesIssue`, 115 `slotsOf` fails closed), `plan-confirmation-papers.ts` (36, 52), `staff-upload-steps.ts` (231 fixed `{min:2,max:2}` becomes the slot count, 244), `long-term-uploads.ts` (234), `evidence-review-papers.ts` (211), `src/features/students/types/review.ts` (28, 49, 229-230, 247), `tree-test-utils.ts` (46). Rule: every `'front' | 'back'` type, `sides` enum and `slots.length === 2` check becomes `slotId` or the copy's slot count.
- **backend (meetta-v3):** `server/evidence/rules.ts` (`slotId` replaces `sides`), `papers.ts`, `contract.ts` (file `side` field and paper fields), `handler-factory.ts` (guide in the submissions read, live then copy), new `server/evidence/guide.ts` (+ test; fallback, scope and link signing per L6), `server/evidence/handlers.ts` (wiring), `src/features/tasks/uploads/types/evidence.ts` (contract only). Single uploads take `step.guide` from the submissions read; the checklist read is unchanged (lead call during 39.1).
- **ux (telent-os):** `PaperDialog.tsx` (drop the fixed `SLOTS`; sides list with names and image tiles, preparation, What we check, While you wait), `TextEditDialog.tsx` (sample gallery, preparation, While you wait; stage What we check on paper steps), `NodeDialog.tsx` wiring, `students/components/legalized/PaperFiles.tsx`, `LegalizedHistory.tsx` (L3), `students/components/long-term/UploadDialog.tsx` (74-75, 429-489: `slotted = slots.length === 2` and the fixed front/back fields become one picker per copied slot, named by L3; a no-slot paper sends `side: null`), dictionary keys `taskTemplates.guide.*` in `en.json` and `my.json`.
- **ui (telent-os):** look of the new dialog sections against the existing guidance editor at 1280 and 375, both themes and languages.

39.2 and 39.3 files are listed in the mobile doc.

## Acceptance checks (39.1)

1. A paper's dialog adds, renames, reorders and removes sides; new sides get `side-<n>`; front/back stay. Minimum files follow the slot count as today.
2. A sample image uploads (JPEG/PNG/WebP ≤ 5 MB), shows in the dialog, and is refused with the location-data message (JPEG EXIF, PNG `eXIf`) or a type or size message otherwise; the key lands in the draft tree under `template-samples/`; a draft save carrying `image.key: "students/…"` or a slot id like `Side_3` is refused.
3. Preparation, What we check (per paper and stage) and While you wait save in the draft and survive reload; Myanmar empty shows English.
4. A draft with a fourth side publishes; plan confirmation copies the new config (rolled-back confirm or the next real one).
5. The mobile submissions read returns the guide with live values, copy fallback and built-in fallback, and signed links only for template keys; a forged key in config is not signed.
6. The admin legalized review shows staff-named sides (L3) and offers per-paper reasons (L8); the server refuses a reason id outside that list.
7. After the SQL, a send with a named side (seeded on the test student's copy) is accepted; an unknown side is refused. A staff upload (36.3) on the 3-side test paper is refused without all 3 sides and accepted with them; the admin review and a rolled-back re-plan of student 1240 load with a `side-3` file.
7b. The submissions read without a session returns 401 and no links.
7c. Staff upload on a 1-side and on the 3-side test paper; the admin review loads an attempt with a `side-3` file; a rolled-back re-confirm of student 1240 holding a `side-3` file succeeds (S9).
7d. Removing a live sample hides it for current students; a copy label shows when the live row is gone (covered by the `guide.test.ts` unit test; lead call during 39.1, since 1240's seeded paper still has its live row, under L4 the copy label is correctly hidden); the built-in NRC sample still shows for front/back with no guide.
8. Repo checks pass in both repos; `npm run build` on a clean copy in telent-os.

## Test data

- Reserved UAT student: 1240 (permanent test student; Legalized Originals, Passport and Photo current), `UAT_STUDENT_1240_SESSION` or `UAT_STUDENT_SESSION` as the lead names. Kept untouched by other areas until the 39 UAT.
- Admin logins: `UAT_ADMIN_*` (draft edits), `UAT_SUPER_ADMIN_*` (publish at UAT only).
- Named-side tests (39.1 checks 7, 7c, 7d): the lead seeds student 1240's copy: one paper's `slots` gets `side-3` with a `guide.samples` label, and one paper gets a single slot (two `task_papers` rows), and restores both after UAT. Seeded 2026-12-17 (lead): `income-certificate` `e3db886b-5e76-4c3e-a0ea-55b5f4c5dadb` got `slots` [front, back, side-3], `minimumFiles` 3, `guide.samples` [side-3 "UAT 39 stamp page"]; `birth-certificate` `b68a673c-3757-419c-83c5-58d229e1f927` got `slots` [side-1]. Restore: `config - 'slots' - 'guide' || {"minimumFiles": 1}` on both (originals had no slots or guide and `minimumFiles` 1). Rows created by sends and staff uploads on them are named in the build reports and cleaned with the lead's delete-by-id after the user's yes.
- The master draft: agents fill guidance in the draft but never Publish or Discard; the lead checks no other session holds the draft first.

## Content list (from the user, before UAT)

- A blurred or made-up NRC front and back sample image.
- Household list: preparation text and one sample image.
- Notary stage: While you wait tips (2-3 lines).
- One single upload (for example Study plan): preparation text and one sample.

## Seed of the removed copy (user's call 2026-12-18, "Seed all copy")

`scripts/seed-guide-copy.ts` moves the fixed app copy meetta-v3 `e57c126` removed (NRC and Originals paper hints, Bank balance paper hints, Visa paper details, the Embassy and TB bring lists, Arrival's checked-bags line) into a new template **draft**, as staff-editable guidance (`guide.preparation`, the before-flight step's `content.guidance`). English and Myanmar from `e57c126^`; Myanmar that only repeats the English is stored empty; Korean is not stored (templates hold en and mm). It fills empty fields only, adds nothing on a second run, validates with `templateTreeSchema`, and never publishes.

- Dry run (one transaction, always rolled back; prints every planned field): `node --env-file=.env.local --conditions=react-server --import tsx scripts/seed-guide-copy.ts`
- Apply (on the user's go only; refuses when a draft exists): the same command with `--apply`. It creates the draft as Start draft does (revision NULL, version from the id sequence, `updated_by` = the `UAT_ADMIN_EMAIL` staff user) and prints its id.
- Undo: Discard draft in Task templates, or `DELETE FROM task_template_revisions WHERE revision IS NULL AND published_at IS NULL AND id = <printed id>`.
- Not seeded: `visaActive.paperDetails.fee` and `.default` (no `fee` paper in the template; every visa paper has its own text). Unit test: `node --import tsx --test scripts/seed-guide-copy.test.ts`.

## Links

- Area 08 legalized papers: [admin 08](08-photo-legalized-papers-review.md), [mobile 08](../../../meetta-v3/docs/features/08-photo-legalized-papers.md)
- Area 18 Task templates: [18](18-task-templates.md)
