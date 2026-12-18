# Admin implementation history

Add one short entry after each completed feature: where it changed, what works, what remains mocked, validation, next step.

## 2026-12-18 — 39 follow-up: seed of the removed guidance copy (user's call "Seed all copy")

- `scripts/seed-guide-copy.ts` (+ test, 7 cases) moves the fixed app copy removed from the app (meetta-v3 `e57c126`) into the Task templates draft: Originals paper preparation (NRC for front/back papers, household list, family relation letter, employment letter), the three Bank paper hints, the 11 Visa paper texts, the Embassy and TB bring lists, and the "never put original papers in checked bags" line in before-flight's guidance. It fills only empty fields, is idempotent, validates the tree, never publishes and refuses when a draft exists. Korean is not seeded (templates hold English and Myanmar only).
- Dry run rolled back (21 fields planned, 2 kept as staff text: your-nrc and fathers-nrc hold test text "prepare 123", 2 unmapped: no `fee` paper, no default needed). Applied 2026-12-18 with the user's go: draft row id 341 (version 342, `updated_by` 200). Not published: the user reviews the draft in Task templates and publishes (super admin). Undo: Discard draft, or the guarded delete in the script header.
- The apply wrote one `task_template_revisions` row only; no published revision, `*_template` table or student copy changed.

## 2026-12-18 — 39 follow-up: section titles for What we check and While you wait, empty means hidden (user's ask)

- Staff can set an optional title for the What we check and While you wait sections: `guide.checkTitle` and `guide.waitTitle` (`{ en, mm }`, English required, 200 characters each, like every title) on an upload step's and a paper's `config`, validated in `tree-schema.ts` and kept by `cleanGuide()`. The paper dialog, the paper step editor and the single-upload guidance editor each get a "Section title (optional)" field with the default as placeholder, and a line saying that with no lines students don't see the section. A test compares the 200-character cap with the meetta-v3 reader's.
- No SQL; the app reads the titles live from the published template (paper, then stage, then the default) and draws both sections only when staff set lines (meetta-v3 side).
- Checks on a clean copy of HEAD plus these paths: typecheck, lint, build pass; 2667 tests, 2 fail only because they read sibling meetta-v3 files a clean copy lacks (they pass in the checkout: 2425 pass, 0 fail). Not yet checked signed in: the new fields (both themes and languages, a title surviving a reload). Myanmar text for `singleChecksHint`, `emptyHidden`, `emptyStage` is English in `my.json`.

## 2026-12-18 — Area 38 retro (lessons)

- Kept: docs-stage reviews, an area review even after an early commit (and before UAT), the two-pass UAT (read-only look, then one live loop), a seed with a guarded, row-counted restore script. Slowed us down: the skipped review and UAT after "commit now" (the review later touched 14 files), two UAT runs stopped before they wrote, the shared Expo server on :3005 calling the preview host, the seed script and Student 4 cookie that had drifted, another session's 84 uncommitted files in meetta-v3, and a scope widened mid-build.
- Changes applied: grill checklist (a removed or moved control, a rule moved from task to step, seed storage and the student-side check); `/build-feature` (about 8 checks per UAT pass, Expo origin and cookie checks, a "commit now" reminder line); `AGENTS.md` (seed scripts live in the repo); `ROADMAP.md` reminders and follow-ups. Area 38 accepted 2026-12-18.

## 2026-12-18 — Area 38 UAT (Stage steps)

- Agent UAT on a clean copy of `b09cdd2`, two passes, no failures. Pass A (read-only, plus the ui look review): Visa, Arrival, Study & career, University application (no Remind, as decided), Documents and a skipped TOPIK/Bank row (no Remind), Remind only on step rows, the dialog stays open and on its step across a refetch, no overflow at 375 px. Pass B (live): one double-click Send wrote one `task_reminder` row (notification 1847, `target.stepKey` `tb-test`, title only in the payload); the dialog then showed "Last reminded"; a second send wrote 1848. Both stay as permanent test data on 1868.
- Not checked: the student's notification list and tap (the Expo web bundle on :3005 calls the preview API host, and the old `UAT_STUDENT_4_SESSION` mapped to student 13; the cookie is refreshed now); the Arrival flight-details line and its dialogs (1868 not seeded to Arrival); a deactivated student (none exists); Myanmar and 1280 px dark on every stage; the stale `NOT_TODO` cases (unit tests only).
- The visa seed on 1868 is restored (journey back to application, visa task and its two steps locked).

## 2026-12-18 — Area 38 review fixes (Stage steps)

- Area review (edge-cases, first one; it had been skipped at the user's "commit now"): 2 blocking, fixed or decided; 6 small items fixed; dead code removed. Blocking: Remind showed on skipped long-term tasks (TOPIK, Bank balance), now refused on the client and by the server (`NOT_TODO`, test added); University application lost Remind when the task-row Remind was removed: the user's call 2026-12-18 ("now is ok") is that application keeps none, recorded in the doc.
- Also fixed: the application row refreshes after a stale Remind; the Myanmar text for "View steps"; the Remind dialog freezes its step so a refetch cannot swap or close it (`useRemindStep`); one `useRemindChecklist` helper; tests for `stage-step-entries.ts`. Removed `StageTasksCard`, `groupStageTasks`, `taskGroups`, `BadgeLine` and `detailLayout.stage.groups`; `Progress` has its own file.
- Checks on a clean copy: typecheck, lint, build pass; tests 2664 total, 2414 pass, 1 fail outside this area (the 39.1 test reads a sibling repo path). Not yet checked signed in: ui look review (1280/375, Myanmar, dark) and UAT come next.
- Follow-ups (ROADMAP): one entry/step lookup per row; one shared block for the Visa, Arrival and Application steps lists; one `findStep` and one staff-steps helper; `hasItemMenu` copies area 35's rule; nested staff steps get no buttons on the Overview; no Application fallback for staff-added items; `detailLayout.stage.notConfirmed` and `noTasks` look unused.

## 2026-12-18 — Area 30 fresh area review fixes (Content)

- Fresh edge-cases review of the whole area: 0 blocking. Fixed in the area's own files: the content DB test no longer expects a video without a cover to be refused (it now covers post without cover refused, video and short without cover allowed, missing source refused; 8/8, rolled back); the cover marker "Required to publish" shows for posts and for videos or shorts whose link is not YouTube; the review page shows a not-ready notice when Publish from review is refused (English text in both dictionaries, Myanmar owed); `youtubeId` is exported and `hasAutoThumbnail` uses it; duplicate comments removed; the feature doc's cover rule corrected.
- Checks on a clean copy: typecheck, lint, build pass; tests 2658 total, 2408 pass, 1 fail outside this area (the 39.1 test reads a sibling repo path that a clean copy lacks). Not checked signed in: the marker and the notice (no item in review to show it).
- Follow-ups logged in `ROADMAP.md` (area 30 follow-ups 9–14).

## 2026-12-18 — 39.3 Upload guidance: area review fixes (admin)

- Area 39 thermonuclear review (edge-cases) fixes in area 39's own files: one L3 side-name chain (`LegalizedReviewView` computes `sideTitle` once, `UploadDialog` uses only the passed names); `PaperDialog` derives slots from its sides at save and raises Minimum files in the add-side handler (no mirroring effect); `GUIDE_LIMITS.stageChecks` shared by the schema and the stage editor; one parser for a copied paper's What we check (`paperChecksOf` in `review.ts`: the review read still fails with 500 and the decision with INVALID on an unreadable list; a check without a label is now refused on the decision too).
- No visible change. Checks: clean-copy typecheck, lint and build pass; tests 2657, 2406 pass, 2 clean-copy-only fails (the slotId parity test reads the sibling meetta-v3 folder; the 230,000-row xlsx timing test passes alone). Browser: Your NRC dialog and the staff upload dialog on the 3-side test paper (draft never saved).
- Next: area 39 UAT (user supplies the content; publish once).

## 2026-12-18 — Area 22 retro (lessons)

- Kept: docs-stage security and edge-cases reviews, the cap of 5 test sends, a read-only admin UAT pass before the one live send. Slowed us down: waiting a week for real devices, the doc drifting after the sidebar regroup, a brief with a hard-coded student count (18, was 19).
- Changes applied: grill checklist (push device-token lifecycle, secret handover), `/build-feature` UAT brief rule (expected counts read from the database), the area 22 admin doc's sidebar line, `ROADMAP.md` reminders. UAT accepted 2026-12-18 (live send id 107).

## 2026-12-18 — Area 36 retro (lessons)

- Kept: docs-stage security and edge-cases reviews, rolled-back DB tests, commit-by-path, one area-wide review at the end. Slowed us down: the UAT student's state (locked behind a long chain, so pass 2 walked her forward), the upload bucket's CORS list (ports 3000 and 3005 only), a hung browser tool, and two defects only UAT found (raw `{{school}}` in send guidance, a Save that never sent because the form was checked with an empty requestId).
- Changes applied: `docs/grill-checklist.md` (UAT fixture state per step, translation owner, a required field a staff edit forces, counts and tiles for staff-written data); `/build-feature` (ui only on steps with new screens, code-stage security/edge-cases only when the code departs from the docs, UAT pre-checks for CORS, fixtures and one live save per new write dialog); `ROADMAP.md` follow-ups and "Reminders for you".

## 2026-12-18 — 39.1 Upload guidance: template guidance editors, sample images, named sides (admin)

- Task templates: a paper's dialog edits named sides (any number, EN/MM, image tile each), a sample gallery for no-slot papers, preparation, What we check (per paper) and While you wait; an upload item's Edit text adds a sample gallery, preparation and While you wait; a paper step adds the stage's What we check. Shared editors in `GuideFields.tsx`. `tree-schema.ts`: `slotId`, `guide`, per-paper checks, sample key pattern, lowercase check ids.
- `template-samples.ts` (new): staff-only sample upload to the private bucket (JPEG/PNG/WebP by bytes, 5 MB, location metadata refused incl. PNG `eXIf` and raw profiles; server-made keys) and preview signing; Server Action body limit 6 MB.
- Slot ids replace front/back in staff uploads (one file per copied slot), re-confirm carry-over and the legalized review (side names live then copy, Front/Back, Side N; per-paper Fix reasons enforced inside the journey lock; history labels paper list first).
- Reviews: security 0 blocking (4 non-blocking fixed); edge-cases 1 blocking (history reason labels) fixed and re-verified, 6 non-blocking fixed; ui 1 styling fix. Checks: clean-copy typecheck, lint and build pass; tests 2654, 2404 pass, 1 expected clean-copy fail (reads the SQL file from the sibling meetta-v3 folder; passes in the checkout).
- Left in master draft 323 by testing (cleared before UAT): Passport copy test sample, preparation and tip; Originals stage check-1-1 label and a tip. Real R2 upload proven at UAT. Next: 39.2.

## 2026-12-18 — Area 36 UAT fix: "Save answers" in Fill in onboarding did nothing (admin, small fix)

- Found in the area 36 UAT (pass 3): the dialog checked the form with an empty requestId, so the schema's uuid rule always failed and Save showed nothing and sent nothing. Save now runs `checkBeforeSave` (a placeholder uuid for the check; the attempt's real requestId replaces it in the body). Unit tests cover a valid and an invalid form (the earlier tests only covered validateForm, which already used a uuid).
- Checks: clean-copy typecheck 0, `npm test` 2378 pass, 0 fail, build pass. The save is re-run live in the UAT rerun.

## 2026-12-18 — Area 36 UAT fix: Send for student guidance shows the school (admin, small fix)

- Found in the area 36 UAT (pass 2): the Tuition receipt "Send for student" dialog showed a raw `{{school}}` in its guidance. `sendBlock` now takes an optional `fill` (the existing `fillPlaceholders`); Tuition passes the filler `buildApplication` already builds, and the Embassy hand-in (`visa-case.ts`) and the three Arrival uploads (`arrival-case.ts`) read the student's plan in their loader's first query. No plan shows the fallback words. {{level}} on Tuition shows "—" as its titles already did.
- Checks: clean-copy typecheck 0, `npm test` 2376 pass, 0 fail, build pass. Follow-up: the plan block is written twice (visa-case, arrival-case); one shared helper later.

## 2026-12-17 — Sidebar bottom panel; Settings without Guides & templates (admin, small fix)

- User's asks: the sidebar's bottom three (Notifications, Settings, profile) sit in a full-width tinted panel with a top border (`AppSidebar.tsx`), so the menu scrolls behind a clear edge instead of being cut under them. Settings (My account) no longer shows the "Guides & templates" card; Guides and Templates stay in the sidebar, and `chatContent.link` / `linkDescription` (en, my) are removed as unused. `13-inbox.md` updated.
- Checked on the shared admin at 1280×700: light and dark, sidebar expanded and collapsed. Clean-copy typecheck, lint, tests and build pass (two timing tests, the xlsx unzip limit and the 1 MB Fields preview, failed under load during full runs and passed alone).

## 2026-12-17 — Area 36 review fix: booking dialogs refresh Consultations (admin, small fix)

- After a staff cancel, practice book or move, the Consultations page (month, day, today) is refetched too (`consultationKeys.all`, as `outcome-action.ts` does); it never refetched on its own (staleTime Infinity). Found by the area 36 edge-cases review (no blocking). Feature doc: 36.5 and 36.6 SQL lines now say approved and applied. Lint clean, no type errors in the file.
- Area 36 review follow-ups (not fixed here): one staff-transaction helper and one code vocabulary for lock timeout and deactivated (36.1–36.4 give STALE/READ_ONLY, 36.5–36.6 BUSY/STUDENT_DEACTIVATED); `INVALID` message on long-term send/upload; scope the DB tests' counts to the test student; one `studentStepNotification` helper; one table-driven `useStaffWrite`; read-only buttons marked as writes instead of an id prefix; "moved to" push text after a practice move; second Decline on a staff-logged request.

## 2026-12-17 — 38.1 follow-up: stage card skeletons match the rows (admin, small fix)

- User's ask: the loading state of the stage cards (Documents, University application, Visa, Arrival, Study & career, staff stages) now has the loaded card's shape instead of one grey block: the card title, the column header (Step or Document, App shows, Whose turn, Due), and numbered rows with a circle, title and line bars, status and turn pills, due and a button (`StepListSkeleton` in `step-columns.tsx`, screen-reader "Loading" text). Loading headers use the loaded card's spacing.
- Checked in the browser with the stage requests held back: Visa, Documents and University application at 1440, Arrival at 375. Typecheck, lint (0 errors), tests 2379 pass (the 230,000-row sheet test timed out in the full run and passes alone, 19/19), clean-copy build pass.

## 2026-12-17 — 36.6 Staff edit a student's profile and onboarding (admin)

- On a signed-up, active student's Profile tab, staff can "Edit name and city" and "Fill in onboarding" (`student-profile.ts`, `profile-actions.ts`, dialogs in `profile-for-student/`). Name and city follow the student's limits (1–255, 1–120), last write wins, and her chat name is refreshed after the commit (not awaited, never fails the save). Onboarding writes one new snapshot (answers, contact, up to 3 saved universities) under a copy of the app's validation (`src/shared/onboarding/`, one sync test over `submission.ts`, `index.ts`, `grades.ts`). No notification (Q3).
- Safety: the target guard (role student, signed up, not deactivated) sits inside the INSERT and UPDATE; `written_by` comes only from the staff session; consent columns stay NULL; users row locked FOR NO KEY UPDATE; `baseSubmissionId` gives `ANSWERS_CHANGED` when she saved meanwhile; same requestId with the same content replays, otherwise `REQUEST_REUSED`; an empty phone keeps her latest non-empty phone (re-checked against her phone rule); the dialog prefills only from her own latest snapshot, never intake data. "Filled in by Meetta" shows from `written_by IS NOT NULL` (a boolean, never the staff id).
- SQL `meetta-v3/docs/sql/36.6-staff-onboarding.sql` (one nullable `onboarding_submissions.written_by`, dry run 5/5 rolled back, applied 2026-12-17). Staff panel phone is her latest non-empty phone, like the app.
- Checks: clean-copy typecheck 0, `npm test` 2352 pass, 0 fail, build pass; rolled-back DB tests 13/13 with identical counts. Reviews: security no blocking (2 non-blocking, one fixed, one accepted: profile edits keep no audit row), edge-cases no blocking (fixes folded in), ui no blocking.
- Left for the area UAT: every real save (name/city, onboarding, replay, `ANSWERS_CHANGED`, `BUSY`, unclaimed and deactivated), "Filled in by Meetta", 375 px scroll-to-first-invalid, Myanmar copy (English in `my.json`), dark mode. Known: the intake duplicate-phone check still reads her latest snapshot's phone; a student with no city must enter one to change her name.

## 2026-12-17 — 38.1 Stage steps cards and Remind per step (admin)

- Every stage on the student Overview now has one numbered card driven by the student's own checklist (`docs/features/38-stage-steps.md`, Q1–Q8). Documents, Study & career and staff stages use the new `StageStepsCard`; University application, Visa and Arrival keep their cards, restyled in the same numbered rows (`StepRow`) and moved to the top. A stage with one built-in task lists its top-level steps (rich rows for known steps, a row by template kind for the rest), then the staff-added items. A stage with several tasks (Documents) lists the tasks, one level deep: a multi-step task shows "{done} of {total} done" and links to its sub-steps. `StageTasksCard` is no longer rendered; its `Progress` bar is reused.
- Every row keeps the old task card's columns: App shows, Whose turn, Due, buttons (`step-columns.tsx`). Documents rows keep the sent / approved by / not sent yet line. Long-term rows (TOPIK, Bank balance while open) keep the violet progress bar and open the long-term page. Arrival lists its locked steps before the visa is issued. Long-term goals show on Documents only.
- Remind per step: `canRemindStep` (reached stage, open student step of an actionable kind, stepKey ≤ 64) decides the pill. `remindTaskInfo` / `remindTask` take an optional step; the server finds the step inside the student's active task only, names it in the `task_reminder` payload, and puts its `stepKey` in the target. Replays compare the step. The task-row Remind is gone.
- Checks: typecheck, lint (0 errors), `npm test` 2380 pass, 0 fail, `REVIEW_DB_TEST=1` reminder test 4/4 (rolled back), clean-copy build pass. Security review of the server change: no blocking. Seen signed in on UAT Student 4 (Documents, University application, Visa, Arrival), English/light only; no reminders sent.
- Skipped at the user's "commit now": the edge-cases area review, the ui look review at 1280/375 and both languages/themes, and the area UAT. UAT Student 4 (1868) still carries the visa seed (journey on visa, visa task and two steps current); restore with the scratchpad `seed-visa.mjs restore` noted in the doc's Test data.

## 2026-12-17 — TikTok preview uses TikTok's Embed Player again (admin, small fix)

- Per TikTok's Embed Player docs (developers.tiktok.com/docs/en/embed-player, user's pointer): TikTok links embed `tiktok.com/player/v1/<id>?rel=0` again (replaces `3c1bce0`'s Open-on-TikTok note; `isTikTokVideo` and the two `content.fields` strings removed). The docs say TikTok limits embeds per domain; the 429 `rate_limited` (code 2009) seen on localhost is that limit, and a limited player shows TikTok's own "Watch this video on TikTok / Watch now" card (seen in the editor here), so no fallback of our own. The limited player sends no `onPlayerError` message (checked).
- Checks: clean-copy typecheck, lint, tests, build. Playback itself not seen: only localhost was available, and it is limited.

## 2026-12-17 — TikTok videos open on TikTok (admin, small fix)

- User's call after the 429 finding (`8f96553`): TikTok's embed player refused this network for every video while TikTok's own page played, so TikTok links no longer embed anywhere. The editor shows "TikTok videos open on TikTok…" with an **Open on TikTok** link instead of a player and asks staff to upload a cover (`isTikTokVideo` in `video-embed.ts`, two new `content.fields` strings in en and my). The website change is in meetta-landing the same day.
- Checked in the editor (English/light, Myanmar/dark) with the Meetta TikTok link; nothing saved. Clean-copy typecheck, lint, tests and build pass. TikTok's own cover image is not used: its oEmbed answer here had no `thumbnail_url`.

## 2026-12-17 — Admin lists refresh after a write; TikTok player (admin, small fix)

- Same cause as the Content list fix (`8e93aca`): Announcements, Consultations, Departments, Employers, Guides and Templates (`chat-content`), Inbox, Staff, the Students staff picker, TOPIK calendar and Universities had `refetchOnMount: false`, so a list invalidated while staff were on another page kept showing the old cached data when they came back. All now `refetchOnMount: true` (only an invalidated query is stale, so nothing else refetches on mount). `docs/data-fetching.md` states the rule.
- Content video preview: TikTok links now embed `tiktok.com/player/v1/<id>` (what TikTok's oEmbed returns) instead of the old `embed/v2`; the website helper changed with it (meetta-landing). On this machine's network TikTok's embed API answers 429 for every video (TikTok's own page plays), so the preview shows TikTok's "Watch this video on TikTok" card here; not fixable on our side. Facebook full video links preview fine; share links (`/share/v/`, `fb.watch`) still show the "no preview" note.
- Checks: clean-copy typecheck, lint, tests 2299 pass, build pass. The list change was checked in the browser only on Content (same setting, same mechanism); no other list was exercised with a write.

## 2026-12-17 — Content list refreshes after a write (admin, small fix)

- User's report: a new or changed content item did not show in the Content list until later. Cause: every write invalidates the list, but the list is not mounted while the editor is open, so TanStack only marks it stale (`refetchType: 'active'`), and `refetchOnMount: false` then never refetched it on the way back. Fix: `refetchOnMount: true` in `src/features/content/queries.ts` (as in Students; with `staleTime: Infinity` only an invalidated query refetches on mount).
- Checked on the shared admin: created draft 308, went back by the in-app link (list showed it at once, All 1→2), deleted it (list back to 1); content rows, events and route links back to their counts. Clean-copy typecheck, lint, tests and build pass.
- Open: Employers, Announcements, Departments, Universities, Inbox and TOPIK calendar lists use the same `refetchOnMount: false` and may show the same lag.

## 2026-12-17 — Cover required for videos whose link gives no thumbnail

- `publishProblems` (shared by the editor and the server) now asks for a cover image on a video or short whose link isn't YouTube (Facebook, TikTok, short links, unparseable links): `coverRequiredForLink`, "Add a cover image to publish. This link gives no thumbnail of its own." (en, my). YouTube videos may still publish without one, because the website shows the YouTube thumbnail (meetta-landing `e4ec46d`). Posts still need a cover. Uses the existing `videoEmbedSrc` YouTube rules, so both repos agree on what counts as YouTube. Code-only (the SQL CHECK is unchanged and looser); an already published video with such a link is asked for a cover on its next save. Tests: `publish-rules.test.ts` (link cases, both kinds); `npm test` 2306 pass, 0 fail; tsc and eslint clean. The Burmese line is a draft for the native read.

## 2026-12-17 — Content editor fixes (admin)

- User's asks 2026-12-17 (side session of Landing Dev Build): the cover image is required to publish only for posts (videos and shorts may go without one; the website already shows a dark card with a play button); the official source link is required to publish for every item (was: scholarships, study guides and dated items; `needsSource` removed, the list's "Source missing" now flags any item without one); pasting a video link shows the player the website will show (`video-embed.ts`, same rules as meetta-landing without autoplay; portrait for shorts; a note for short links); the Related routes picker matches the Departments picker (card list, muted chips, arrow keys and Enter, `aria-activedescendant`).
- DB: `content_published_ready` replaced by meetta-v3 `docs/sql/30.2-content-publish-rules.sql` (dry run 8/8 rolled back, applied with the user's go; 0 content rows). No Prisma re-pull.
- Checks (clean copy of `4f9ce1d` plus these files): typecheck, lint, tests 2298 pass, build pass. Editor checked on my own server in English/light and Myanmar/dark (video, short, post, no-preview note, routes list); nothing saved. Not done: no security or edge-cases review (no permission change); the website was not re-checked (it already handles a missing cover).

## 2026-12-17 — 36.5 Staff bookings and plan (admin)

- Staff cancel a student's open booking at any time (`cancelBookingForStudent`; consultation or practice; the student is told: new code `booking_staff_cancelled`), book and move interview practice under the student's slot rules (`bookPracticeForStudent`, `movePracticeForStudent`: one transaction, a refused new slot leaves the old practice; `booking_staff_practice`), and log a plan change request for the student (`logPlanChangeForStudent`; `route_change_requests.logged_by`, no staff notification, no student notification; declining a staff-logged request sends her nothing). Logic in `staff-bookings.ts` (journey lock then users FOR SHARE, 5 s lock timeout → `BUSY`, `BOOKING_CHANGED` by start time, replay only of the staff member's own stored row), actions in `booking-actions.ts`.
- Reads: `openPractice`, `practice {stepStatus, done}` (same whole-run rule as the action) on the student detail, `loggedBy` on the plan page. Screens: Cancel booking pill (call and practice), Book and Move practice dialog, Log change request dialog and "Logged by Meetta" badge, a decline dialog that does not promise a message for a staff-logged request. Practice pushes open the Interview step (`task` target; no-step fallback is the `plan` target because the CHECK refuses a `student` target).
- Checks: typecheck, lint, tests pass; rolled-back DB tests 11/11 with identical counts (booking, notifications, change requests, step_records, task_steps, journeys). Security: nothing blocking; edge-cases: nothing blocking, their findings fixed (practice.done rule, move replay tied to the named booking, one step ordering, Log dialog state, focus, decline wording, docs). Screens checked read-only on UAT Student 2 (plan page and Log dialog at 1280 and 375, light and dark); the Cancel, practice and badge screens need an open booking or a logged request, so they wait for the area UAT, which also owes the Myanmar copy (English text in `my.json`) and the true two-connection races (tested one after the other in a rolled-back transaction).
- Next: 36.6 (profile and onboarding).

## 2026-12-17 — 36.4 Staff confirms and choices (admin)

- Staff finish Visa papers (all required papers approved), Confirm before flight, Confirm arrival, choose the student's TB hospital and Mark done on a staff-added confirmation step: three actions in `confirm-actions.ts` (`confirmForStudent`, `chooseHospitalForStudent`, `markItemDoneForStudent`), logic in `confirm-for-student.ts` (journey lock, replay, STALE before the status gate, explicit status gates, hospital must be in the step's accepted list, same hospital writes nothing). The student gets a `staff_confirmed` notification (and push) with only `{taskId, stepId, title}`; the generic `recordStepOutcome` still refuses these kinds (the `staffConfirm` flag lifts only `step_confirmed` and `tb_hospital`).
- New staff-only read fields: `latestRecordId` on Visa papers, TB, Before flight and Confirm arrival, `acceptedHospitals`, `openAttempt`, `requiredApproved`, checklist `confirmable`. Screens: Confirm dialog (Alert warning on Confirm arrival), Choose hospital dialog, pills on the Visa and Arrival cards, "Mark done for student" in the ⋯ menu of a staff-added row.
- Checks: typecheck, lint, tests 2268 pass; rolled-back DB tests 9/9, counts identical before and after (step_records, notifications, submissions, task_steps, journeys). Security: nothing blocking; its two notes fixed (replay push looked up after the commit, `staffConfirm` narrowed with a test). Edge-cases: nothing blocking; fixed the frozen Mark done target, hospital INVALID as a conflict, doc drift. Screens read-only on UAT Student 2 (page loads at 1280 and 375); the new pills, dialogs, Myanmar and dark mode wait for the area UAT. Open: a test where the student's write commits while staff waits on the lock (the timeout path is tested).
- Next: 36.5 (bookings and plan).

## 2026-12-17 — Iconly stage icons (admin)

- Staff stage icons are Iconly light drawings, the same paths the app draws (`stage-icons.tsx`, made from meetta-v3 `assets/icons/journey/stage-*.svg`). The Add/Edit stage picker offers twelve (user's pick): Chat, Document, Form, Work, Home, Calendar, Heart, Wallet, Photo, Location, People, Ticket. Built-in Consultation and Documents now show the app's Iconly Chat and Document; Application, Visa, Arrival and Study keep their look-alikes (user's call: free Iconly has no match).
- `STAGE_ICONS` (shared, byte copy with meetta-v3) gains `chat`, `edit-square`, `wallet`, `image`, `location`, `two-users`; every old key stays valid (`plane` draws Ticket; `book-open` Bookmark and `graduation-cap` Star are no longer offered). No SQL; the live "Test" stage's `heart-handshake` now draws Iconly Heart. Icon labels in both dictionaries.
- Checks on a clean copy: typecheck, lint, tests 2241 pass, `npm run build` passes. Seen signed in on my own server: stage list and picker in English/light and Myanmar/dark. No data changed.

## 2026-12-17 — 36.3 Staff upload on per-paper steps (admin)

- Staff upload one paper at a time on the four Legalized stages and Visa papers: `uploadPaperForStudent` (`paper-uploads.ts`, `paper-upload-actions.ts`) writes an approved staff attempt with front/back sides for slot papers, the Visa bank issue date (one shared helper with Approve), and the step status through the shared stage and Visa rules. A Checking paper, a reused paper, a waiting Visa send or a locked step is refused; a staff upload never replaces a student send. Staging uses its own predicate `staffPaperUploadStep`; 36.1 `uploadForStudent` still answers `NOT_FOUND` for these steps.
- The review read gives each paper an `upload` block (and the Bank balance page a `bankUpload` header field); the decision panel shows "Upload for student" and the 36.1 `UploadDialog` has a `paper` kind. Carried 36.1 N-c: `paperReviews` skips replacement reviews, so a Request fix on a replaced send returns `STALE_ATTEMPT`.
- Checks: typecheck, lint, tests 2248 pass; rolled-back DB tests 9/9 (no rows left, counts checked); `npm run build` on a clean copy passes. Security: nothing blocking (3 notes). Edge-cases: nothing blocking (doc rows fixed). Screens checked read-only on UAT Student 2 (Legalized pill, slot and plain dialogs); the Visa bank dialog, Bank balance pill, toasts, Myanmar and dark mode wait for the area UAT. Not seen: Visa pages on 1286 (locked).
- Next: 36.4 (SQL `36.4-staff-confirms-choices.sql` already applied 2026-12-17).

## 2026-12-17 — 37.1 Show on the website for Employers (admin)

- Employers Add and Edit have a "Show on the website" tick and a one-line field (live counter, 160 code points); the detail shows Shown / Not shown and a muted "Kept line (not shown)". `schemas.ts` requires both fields (a caller that omits them is refused, never read as "untick"), trims and NFC-normalises the line (blank becomes none), needs a visible character, and refuses control, zero-width (ZWNJ/ZWJ allowed), line-separator and direction-override characters; company name and field refuse the same characters. Retire also unticks (keeps the line); restore leaves it unticked.
- `employers.ts` reads and writes the two columns and maps the three new CHECKs to field errors; the Neon adapter drops the constraint name on a 23514, so `pgConstraint` reads it from the fixed message (`\w+` only). Create, update, retire and restore log lines end with `website=on|off` (no text). `employers.db.test.ts` (`REVIEW_DB_TEST=1`, rolled back) proves it through the real adapter.
- Prisma `employers` model and `21-employers.md` addendum updated. Reviews: security 0 blocking; edge-cases 1 blocking (update without the new fields silently unticked), fixed and re-verified. Clean-copy checks: tsc, lint, tests (2223 pass, 0 fail), build. Signed-in tests: add, edit, stale save, double tap, retire and restore in English and Myanmar at 1280 and 375.
- Test rows `UAT 37 …` (ids 153–159, 171 and the backend row 157) are retired (employers cannot be deleted); the user cleans them up. Burmese copy is a draft for a native read. Next: 37.2 (the page in meetta-landing).

## 2026-12-17 — Visa names on the Visas page

- `visas` gained nullable `name_en` and `name_mm` (meetta-v3 `docs/sql/38.0-visa-names.sql`, same pattern and CHECKs as route names; the five visas backfilled: D-2-1 Associate degree (college), D-2-2 Bachelor's, D-2-3 Master's, D-2-4 Doctoral (PhD), D-4-1 Korean language program). The names are my reading of the Korean visa types, so the user should confirm them and the Myanmar text.
- Visas page: a Name column (English, Myanmar underneath); the add and edit form takes English (required) and Myanmar (optional) instead of the label key. A new visa's `label_key` is derived from its code (`catalog.visas.d_2_1` style); edits leave it alone. The mobile app does not show these names yet.
- Checks: typecheck, lint, visa schema and server tests, dictionary test; list query read the real rows. Not clicked through in a browser.

## 2026-12-17 — Visas page in the catalog sidebar

- New `/visas` page under Catalog (after Departments): list of the `visas` table with code, label key, active badge and in-use count; add (code, label key, active), edit (label key, active; the code is the id and stays), delete only when no student plan, checklist or university program uses it. Any staff member. Server layer `src/lib/server/visas.ts`, Server Actions in `src/features/visas/actions.ts`, English and Myanmar strings under `visasPage` (Myanmar not yet reviewed by a native speaker).
- Checks: typecheck, lint (one existing Inbox warning), visa schema and server tests plus the dictionary test pass; the list query ran against the real table. Not clicked through in a browser.

## 2026-12-16 — 33.1 Website onboarding v2: shared matching copy

- `src/shared/matching/` gains `fit.ts` (+ test) and the `RouteFit` type, copied byte-identical from meetta-v3 (33.1 moved the app's route-fit rule there); the sync test now checks meetta-v3 and meetta-landing and skips a missing sibling. No admin behavior change.
- Area doc: `meetta-landing/docs/features/33-website-onboarding-v2.md`. Checks on a clean copy: typecheck, lint, tests, build.

## 2026-12-16 — 36.2 Send for student on complete-on-send steps (admin)

- `sendForStudent` (`src/lib/server/send-for-student.ts`, action in `students/send-actions.ts`): staff send the tuition receipt, Embassy hand-in, flight ticket, dorm contract and ARC for a student. Only the six `staffSendStep` pairs; the step must be current; the attempt stays `submitted` with staff as sender, the step completes through `settleStep` (unlocks, roll-up, stage columns), one `staff_sent` notification row plus a push after the commit; replay by request id, `STALE` on a changed step, files locked to the staff member and step. `createStaffUpload` stages files on send steps only while current (TOPIK Register also when Study is current, or in the fix window). `uploadForStudent` never reaches a send step.
- TOPIK: the Register / Change session dialog takes an optional registration slip (`topik.registerSlip`); `recordTopikStudent` writes the slip as a staff attempt and the registration's `submissionId`, then `staff_sent`. `expectedStepId` alone is a `STALE` guard; the calendar's Record student is unchanged.
- Screens: "Send for student" pill on the tuition row (also before an invoice), the Visa hand-in row and the Arrival ticket, dorm and ARC rows (only with no attempt; hidden on read-only students); one send dialog (`UploadDialog` kind `send`, new `FileSlots`) with the step's guidance and, for the ARC, "Arrival is complete. The student moves to Study once every earlier task is done." Myanmar `sendForStudent.*` text is English for now.
- Data: `staff_sent` added to `notifications_event_code`; the 24 arrival copies got image+pdf formats; the master got them through template revision 9 (the user published it). SQL text in meetta-v3 `docs/sql/36.2*`.
- Checks: typecheck, lint, tests and build on a clean copy of HEAD plus these files; rolled-back DB tests (send-for-student 10, long-term-uploads 13, long-term-goals 7, arrival-case 2, application-steps 2) on UAT Student 4. Reviews: security and edge-cases found nothing blocking; their notes are fixed. The dialogs are seen in the area UAT (no student had an open send step). `topik-sessions.db.test.ts` "09.4 staff add" fails on 28.2 code already in HEAD (roadmap follow-up).
- Next: 36.3.

## 2026-12-16 — 35 Template stages: acceptance and retro

- Accepted by the user 2026-12-16 after UAT (checks 1–5 pass; admin fixes and built-in stage icons in telent-os `0658bd8`). iOS seen on a default six-stage student only; a staff stage on iOS was skipped. UAT Student 4's stage seed restored (stages and stage_key back to NULL).
- Retro: commits in shared checkouts were the slowest part (HEAD moved under the lead four times; a hand-written commit script emptied a history file once, restored). Leads now commit with `meetta/.claude/scripts/commit-paths.py` (HEAD guard, nothing foreign staged, history entry on HEAD's copy, JSON check).
- Retro: the blocking bug (screens locked by stage position) came from a fixed-order assumption the grill never asked about. New grill item: when an order or set becomes editable, list every rule and screen that assumes the fixed version.
- Retro: uat opened a master draft it couldn't discard. The lead now opens and closes shared one-of-a-kind records (the master draft) around UAT; uat never clicks Edit, Discard or Publish.

## 2026-12-16 — 35 Template stages: UAT fixes, built-in stage icons (admin)

- Area 35 UAT (own servers, telent-os `8f7dae7`, meetta-v3 `e2fc6ff`): checks 1–5 passed (used-in lines, Sample plan numbering, stage and item drags on the draft and put back, staff-item actions on UAT Student 4, app and admin stage order and numbering). Fix: a staff-added item with one step shows that step's status in the stage tab and the checklist row (`taskStatus` in `stage-tasks.ts`), as the app does; its task stays "current" because no step is required.
- User's ask: the built-in stages show the app's icons in the admin too (`builtInStageIcons`: chat, document, landmark, ID card, plane, graduation cap) in the stepper, checklist nav, Board headings and the master template stage list. The stepper keeps the icon beside the title's first line; a 7-stage student scrolls sideways at 1280.
- Checks on a clean copy of HEAD plus these files: typecheck, lint, 2145 tests (0 fail), build; signed in read-only at 1280, 1440 and 375, light and dark, English and Myanmar.

## 2026-12-16 — Areas 30 and 31 accepted; retro

- Accepted by the user after a joint UAT in two rounds (one failure: post bodies with H2, link or image couldn't save, because ProseMirror's null-prototype attrs reach a Server Action as `"$T"`; fixed in telent-os `9f66a9d` with `toPlainDoc`).
- Lessons: pass editor JSON to Server Actions as a plain copy; ux saves once with every editor or form tool and compares on reopen; split UAT by step (about 15 checks per pass, scripted checks named in the brief), since one brief for two areas left a third unchecked; grill each design screen's content and assets up front (missing logos, quotes, QR library and new company facts were found only while building).
- Test cleanup waits for the user: content items 271–290, university 140 history rows 171–173 and two orphan photos, the onboarding test run (user 3260, submission 6). No merge of meetta-landing to `main` before it.

## 2026-12-16 — 35 Template stages: area review fixes (admin)

- Area review (edge-cases thermonuclear, all eight area 35 commits): 1 blocking, 13 non-blocking. `MasterTemplateView.tsx` split (1100 → 869 lines: `useStageActions`, `StageDialogs`, `MasterPanels`; no behaviour change) and its dead stage-problem branches removed.
- One "next stage" rule and one stage sort in the shared `status.ts` (`nextStoredStage`, `byStageOrder`) replace `stageAfter` / `stageWrite` / `effectiveStage` and four copied comparators (also closes area 28 follow-up (b)). Stage icons, `isBuiltInStage` and the key rule come only from the shared file. `copyRows` takes the order explicitly.
- Student page, students list and Board count only visible stages, as the app does (an empty staff stage stays hidden); Board stage counts come from one GROUP BY. The admin Done date of a staff-added item falls back to the Yangon day of `completed_at`, as in the app. The `itemAction` flag is gone.
- Checks on a clean copy of HEAD plus these files: typecheck, lint, tests, build; a read-only probe of the new list and detail SQL (rolled back) and a signed-in look at the list, Board and UAT Student 4. Follow-up (other areas' files): replace `journeyStages` in `features/students/types/list.ts` with the shared stage list.

## 2026-12-16 — Area 30 UAT fix: post bodies with headings, links and images save

- UAT found that a post body with an H2, a link or an image couldn't be saved: Tiptap's node attributes are null-prototype objects, which the Server Action call sent as `"$T"`, so the server refused the body. `ContentBodyEditor` now hands the form a plain JSON copy (`toPlainDoc`, with a test). `fieldErrors` passes only plain keys, so no raw zod text reaches a response. Myanmar: "Stories & Guides" in the list and the Featured hint now use the website's Myanmar term; the "★ Featured" label no longer truncates.
- Checks: content tests, typecheck, lint, `npm test` (0 fail), build on a clean copy; saved H2, link and image on draft 278 and a heading on 281 in the browser.

## 2026-12-16 — Scheduled school interviews (admin)

- Record school interview takes any day. A future date saves the record and keeps `school-interview` current (no `application-result`); Change it with a date up to today to complete the step. A completed step refuses a future date (`INVALID`). `recordInTx` takes the Yangon `today` (tests inject it). The row reads "Interview scheduled · date" for a future date. Doc 10 table row updated.
- Checks: typecheck, lint, tests (2146 pass, 0 fail). User's call, 2026-12-16. Not built or UAT'd.

## 2026-12-16 — 35.5 Template stages: staff stages and the stage order (admin)

- Publish: the 35.3 guard is gone; stages move freely (Consultation stays first) and staff stages publish. New stage keys skip every earlier revision's keys. A broken published template stops the confirm with `TEMPLATE_INVALID`.
- Plan confirmation copies the stage list to `student_checklists.stages` and `stage_key` to tasks, and sets `current_stage` / `current_stage_key` from that order (never back; when nothing is open, the last visible stage). Every current-stage writer (step records, application records, TOPIK sessions, long-term skip and entries, evidence review, confirm) uses the checklist's own order and writes both columns together; a task in a stage outside the order leaves the stage unchanged and logs the checklist id. Visa's "never before Visa" uses Visa's position.
- Screens follow each student's stage list (`useStageName`): stepper with the staff icon, stage tab, checklist nav, students list "Step n of m" with ProgressSteps, Board (a column per stage; scrolls sideways at 1280), inbox profile (`stageTitle`). Readers degrade instead of failing on a bad snapshot.
- Reviews: security (no blocking; title cap, fail-closed and degrade fixes), edge-cases (1 blocking in the app, fixed; unknown stages sort last, required `currentStageKey`), ui (stepper fit, Board width, inline icon). Master template drag checked and put back; never published.
- Checks on a clean copy of HEAD plus these files: typecheck, lint, 2133 tests (0 fail), build. Test data: UAT Student 4 (1868) has "UAT 35 stage" between Documents and Application, Study before Arrival, two seed items in it; restored after the area UAT. Next: area 35 review, UAT.

## 2026-12-16 — 36.1 Staff upload on review steps (admin)

- The review page of Passport, Photo ×2, Application form, Self-introduction, Study plan, TB certificate, TOPIK certificate and staff-added upload steps (`item-<key>`) has an **Upload for student** pill in its header (`DocumentReviewView`); the dialog (`UploadDialog` kind `attempt`) takes 1–5 files with the step's own formats and size, shows a staff-added step's papers read-only, and moves to **Upload anyway** over a waiting student send (her send is replaced, the upload approves at once: Q1, Q4).
- Server: `staff-upload-steps.ts` holds the one rule (`staffUploadStep`) for `createStaffUpload` and `uploadForStudent`, the exact documentId → one-step resolver and the review read's `upload` block; `uploadForStudent` takes `taskKey` xor `{documentId, expectedStepId}` (stale dialog → STALE), refuses TB before a hospital (`HOSPITAL_REQUIRED`, the app's rule, under the lock), logs `doc=`/`step=`. `reviewAt` skips replacement reviews, so a Request fix on a send a staff upload replaced is STALE_ATTEMPT, not a false replay. Steps outside the rule stay NOT_FOUND until 36.2/36.3.
- Rows (Q7): an in-scope step that is current or changes_requested shows Open review with no attempt (`stage-tasks` `openUploadDocument`, `application-rows`, `visa-card-rows`, `ItemRowActions` via the staff checklist's new `uploadable`).
- Reviews: docs (security 2 blocking, edge-cases 2 blocking, folded in), code (security 0, edge-cases 0 blocking; dialog kept mounted across a refetch, `uploadable` added; paper-scope replay carried to 36.3).
- Checks on a clean copy of HEAD plus these lines: typecheck, lint, 2105 tests (2 timing tests failed under load, pass alone), DB tests (`REVIEW_DB_TEST=1`, serial) 27/27, build. Live uploads on UAT Student 2 run in the area 36 UAT (an upload approves for good). Next: 36.2.

## 2026-12-16 — Area 31 review: one path-line limit

- `PATH_LINE_MAX` exported from `schemas.ts` and used by the editor counter (no `maxLength`, since it counts UTF-16 units); the content DB test now checks the `content_path_lines` CHECK holds the same limit and refused characters, so SQL and zod can't drift.
- Checks: content tests, content DB test (rolled back), typecheck, `npm test` (0 fail), build on a clean copy.

## 2026-12-16 — Area 29 retro (University images)

- Kept: the docs review in the grill (edge-cases caught 4 blocking design issues before code; the code reviews found 1 blocking all area).
- Changed: grill item "A test login for every changed screen"; workspace `AGENTS.md`: a lead waits for a hung shared dev server's owner and starts no fallback copy; `/build-feature`: build the parts of a step that other sessions' files don't block first, and an area's last step skips its own edge-cases review (the area review covers it).
- Follow-ups: campus photos for the other 79 universities and Cheongam College (staff, in the admin panel); list thumbnails download the full photo (add a thumbnail size before most photos go up). Area 29 done; not merged to `main`.

## 2026-12-16 — 31.1 Paths fields (Content)

- The content editor has a "Home page" section: **Show in Paths** with "Was considering" and "Found with Meetta" (1–80 characters, code points; no control, zero-width, line-separator or direction characters; a letter or number required). A tick needs both lines and a Summary. Save, send to review and publish carry the three fields (required in the input, so a stale form can't untick); the `content_paths_ready` / `content_path_lines` CHECKs map to field errors with no SQL text. List label "Featured · Home" is now "Featured"; the Featured until hint says only a featured video shows on the home page.
- SQL `meetta-v3/docs/sql/31.1-content-paths.sql` applied 2026-12-16 with the user's OK; `prisma/schema.prisma` gains the three fields (only those lines committed).
- Review: security and edge-cases, 0 blocking; NUL refused, the backstop flags only missing fields, blank-looking lines refused, an unknown field error shows the banner.
- Checks: content tests, content DB test (rolled back), `npm test` 0 fail, typecheck, lint, build on a clean copy. Signed in on item 7 (put back). Next: 31.2 menu, home page and footer (meetta-landing).

## 2026-12-16 — Bank balance: Add report whenever the app allows it (admin)

- Small fix (user's ask): the Add report button on a student's Bank balance page showed only while Save was current; it now shows on the Save row from Plan done until the bank task completes, the same window as the app (`long-term-document-screen.tsx` `canReport`) and the admin server (`addBankReport`). The rule moved to `src/features/students/components/long-term/step-actions.ts` with a test (`step-actions.test.ts`); `StepsCard.tsx` imports it. Doc 28 action table updated.
- Checks on a clean copy of HEAD plus these files: typecheck, lint, 2240 tests (0 fail), build passed.

## 2026-12-16 — 35.4 Template stages: staff actions on staff-added items (admin)

- Student checklist rows get a ⋯ menu on staff-added steps (`ItemRowActions`, `ItemDialogs`, `useItemWrite`): Set or Change appointment, Mark done (a date not after today in Yangon), Undo done (reopens the step, parent and task; unlocked items stay open; the stage doesn't move), Open review. Server Actions `setItemAppointment`, `markItemDone`, `undoItemDone` in `step-record-actions.ts`, staff only, stale-checked against the newest record of any kind, frozen when the dialog opens. The previous-checklist view stays read-only with no item data.
- Staff-added uploads are reviewed on `/students/<id>/review/item-<stepKey>` (attempt scope only; protected, non-upload or another student's step is 404), counted in waiting and linked from the dashboard and the bell.
- Template: Information items are never required; Publish refuses a required information item (`REQUIRED_INFORMATION`), an upload with no papers (`NO_PAPERS`) and a per-paper staff-added upload (`UPLOAD_SCOPE`), staff-added steps only (0 live steps trip them). `PROTECTED_KEYS` moved to `src/shared/steps/protected-keys.ts` (byte copy of meetta-v3).
- Reviews: security (no blocking; 2 non-blocking fixed), edge-cases (fixed), ui (paper row colSpan, milestone type wrap, appointment date format). Checks on a clean copy of HEAD plus these files: typecheck, lint, `npm test`, build; `REVIEW_DB_TEST=1 step-records-items.db.test.ts` rolled back. Signed in (UAT admin, UAT Student 4) at 1280 and 375, light and dark, English and Myanmar. Next: 35.5 grill.

## 2026-12-16 — 28.4 Database clean-up (admin)

- `long-term-uploads.ts`: the staff upload inserts its attempt first, then `replace()` writes the replacement reviews with `replaced_by_submission_id` (same text, notify false, one transaction under the journey lock). `REPLACEMENT_REVIEW` (`plan-confirmation-papers.ts`) is now the column, so paper status, the plan carry, the review page flags and the inbox rule all read it; the text / timestamp rule is gone. `prisma db pull`: the column and its relation only.
- Tests: upload order and the column in `long-term-uploads.test.ts` / `.db.test.ts` (7/7; the PAPER_MISSING test builds its own bank state; the 28.3 "not the next submitter" test removed as a duplicate of the null-column case); a null-column review with the replaced text is an ordinary Fix (`evidence-review.test.ts`).
- Checks on a clean copy of HEAD plus these files: typecheck, lint, 2213 tests (0 fail), build passed. Security and edge-cases: no blocking findings. Next: lift the staff-upload pause; UAT of 28.4 is the label check on UAT Student 4 in both apps.

## 2026-12-16 — Small fix: collapsed sidebar icons in one column

- User's report: collapsed, every group after the first sat 8 px to the right of the first group and the footer. The group's divider (`mx-2 border-t`) inset the whole group; it is now a `::before` line inset 8 px on its own (`before:inset-x-2`, border colour set, since the base border colour doesn't reach pseudo-elements). Checked with agent-browser as UAT Admin: all 17 collapsed icons start at the same x, dividers 1 px light grey; expanded unchanged. Lint clean; `npm run build` passed on a clean copy of HEAD plus this change.

## 2026-12-16 — Small fix: more space between sidebar rows

- User's ask ("add more gaps sidebar"). `AppSidebar.tsx`: 4 px between the rows of each group (`flex flex-col gap-1`, the group title's own bottom margin dropped so it keeps its spacing) and in the footer (Notifications, Settings, profile: `space-y-1`). Checked with agent-browser as UAT Admin at 1440×900, expanded and collapsed. At 900 px tall the list no longer fits by itself: Staffs now needs a short scroll inside the sidebar.
- Checks: lint clean for the file; `npm run build` passed on a clean copy of HEAD plus this change (the checkout holds area 28's unfinished 28.4 work, which fails typecheck in `long-term-uploads.test.ts` and 2 send-waiting tests; not this change).

## 2026-12-16 — 30.4 Campus photos in the public content bucket

- Campus photos upload to, replace in and remove from the public content bucket `meetta-website-contents` (`createCampusPhotoWriter`, key `universities/<id>/<uuid>.jpg` only); reads are `R2_CONTENT_PUBLIC_URL/<key>` (`campusPhotoUrl`), no more 24 h signed links. The private bucket keeps only student files (photo put and `PHOTO_LINK_SECONDS` removed from `r2.ts`).
- Review (security, edge-cases): 0 blocking. Fixed: JPEGs with EXIF/XMP are refused (public now); uploads need an https public URL; `photo.link_failed` logged when no link can be built; comments and the 29 doc reworded.
- Moved: university 174's photo copied to the content bucket and checked (200 image/jpeg); the private copy stays until the user OKs deleting it. Signed in: upload and remove on university 140 (back to no photo).
- Checks: content, university and catalog tests, `npm test` on a clean copy (0 fail), typecheck, lint, build. Next: area 30 UAT.

## 2026-12-16 — Small fix: more space in the sidebar

- User: a gap under the logo and more gaps. 12 px under the logo row, groups 20 px apart (was 14), 4 px above and below each title's line, 12 px above Notifications. `AppSidebar.tsx`.
- This gives up the 800 px fit: checked signed in (UAT admin, Today, 1280 wide), no scroll at 900 px (15 px spare) in English and Myanmar; at 800 px the menu scrolls by 85 px (fits from about 885 px tall). Lint and tests pass. No data changed.

## 2026-12-16 — Area 28 retro (Long-term tasks)

- Kept: security and edge-cases review the docs before building (14 blocking found on paper; security found nothing blocking during the build). Changed: an area UAT runs on the lead's own servers from a clean copy of `HEAD` (shared :3005 ran out of memory, :3000 sign-in hung, another session's half-edited shared file broke Journey); grill item "Derived state vs a column"; ux dialog rules (freeze at open, one requestId, one modal, conflicts to "Someone already did this"), after the same dialog bug recurred in 28.1, 28.2 and 28.3. Next: 28.4 database clean-up.

## 2026-12-16 — Small fix: sidebar groups 14 px apart

- User: more gap; groups are now 14 px apart (was 10). To keep the 800 px fit: no gap under each title's line, and the menu sits right under the logo row and right above Notifications (were 4 px each). `AppSidebar.tsx`.
- Checked signed in (UAT admin, Today, 1280 wide): no scroll at 800 px (5 px spare) in English and Myanmar. Lint and 2046 tests pass; typecheck's only errors are in area 35's uncommitted files (`labels.ts`, `step-records.ts`). No data changed.

## 2026-12-16 — Small fix: sidebar group spacing and title lines

- User: a bit more gap between groups and a line under each title. Groups are 10 px apart (was 6) and each title has its underline back; to keep the 800 px fit, the logo row is 36 px (was 40; the collapse button is 32 px) and the gap above Notifications is 4 px (was 8). `AppSidebar.tsx`.
- Checked signed in (UAT admin, Today, 1280 wide): no scroll at 800 px (5 px spare) in English and Myanmar. 768 px scrolls again (about 30 px). Lint, typecheck, 2038 tests pass. No data changed.

## 2026-12-16 — Area 30 review fixes (Content)

- Whole-area review (edge-cases): 0 blocking, 13 non-blocking; fixed except N7 (one transition table for the writer, logged). Publish rules `needsSource` / `consentOk` shared by the server, the list trust column and the editor; event actions and checklist keys from one list; comment errors and a deleted university map to field errors (`content.errors.commentRequired`, `commentTooLong`, `universityGone`); `getContent` / `listContent` take an options object; unused exports dropped.
- Editor split (938 → 749 lines): `useLeaveGuard`, `useContentWrite`, `ContentEditorActions`, `EditorBanner`. Uploads keep the server's reason (`uploadMessage`, one `content.upload` string group) and an expired session goes to sign-in. The deadline-status test uses the same case table as the website (`meetta-landing/tests/content.test.mjs`).
- Checks: content tests 78/78, content DB test 7/7 rolled back, typecheck, lint, build on a clean copy. Signed in: save, leave guard, send to review, request changes on item 7. Next: area 30 UAT (publish and uploads wait for the content bucket).

## 2026-12-16 — Small fix: sidebar in six titled groups

- User: more categories, and every item in a titled group. Overview (Today, Inbox), Students (Students, Consultations, TOPIK calendar), Outreach (Announcements, Content), Catalog (Programs, Routes, Universities, Departments, Employers), Templates (Task templates, Guides, Templates), Team (Staffs); Myanmar titles reuse the existing Students, Templates, Catalog and Team words. To keep the 800 px fit (user's choice): titles lose their underline, rows are 28 px on mouse screens (touch keeps 44 px), Notifications and Settings match. Collapsed, groups are split by a line. `AppSidebar.tsx`, `NotificationBell.tsx`, `en.json`/`my.json` (`sidebar.groups`).
- Checked signed in (UAT admin, Today, 1280 wide): no scroll at 800 px (35 px spare) and 768 px (3 px) in English and Myanmar; collapsed view fits. Not checked in dark mode (spacing only). Lint, typecheck, 2038 tests pass. No data changed.

## 2026-12-16 — Small fix: the sidebar fits an 800 px-tall window

- User: Staffs had to be scrolled to below 900 px. Group headings are tighter (8 px above, 2 px around the line), menu rows sit with no gap between them, the menu starts 8 px lower than before, and Notifications and Settings use the same 32 px rows as the menu (touch keeps 44 px). The profile block is unchanged. `AppSidebar.tsx`, `NotificationBell.tsx`.
- Checked signed in (UAT admin, Today page, 1280 wide): every item fits with no scroll at 800 px tall in English and Myanmar (rows 32 px in both). 768 px still scrolls by 22 px. Not checked in dark mode (spacing only). Lint, typecheck, 2042 tests pass. No data changed.

## 2026-12-16 — 35.1 Template stages: student checklist page hides empty stages

- `StudentChecklistView.tsx`: the stage tabs use `visibleStages(checklist.tasks)` and number by visible position; a hidden, unknown or missing `?stage=` opens the first stage with tasks. Checks: typecheck, lint, `npm test` 2042 pass; build passed on a clean copy. Signed in (read-only) on students 13 and 1286: six stages, English/Myanmar, light/dark, 1280/375.

## 2026-12-16 — Area 28 UAT fixes and acceptance (admin)

- Agent UAT on UAT Student 4 (1868) passed after two fixes: Upload anyway couldn't be clicked (a confirm modal stacked on the form; the waiting warning is now a step inside `UploadDialog.tsx`, focus on Upload anyway), and the paper-scope history showed a replaced send as "Fix requested" (`LegalizedHistory.tsx` skips `replacement` reviews and shows the Replaced / Uploaded-by badges; `ReviewDecisionPanel.tsx` ignores them for the last message). Rerun on TOPIK passed with a real click; Skip dialog in my/dark and the stale toast checked. iOS simulator smoke as another student (screens load, light and dark); labels checked on Expo web on 1868. Real file picker not checked (no open upload step left). Commit `2ba0865`.
- Checks on a clean copy of HEAD plus these files: typecheck, lint, 2036 tests (0 fail), build passed. The user accepted area 28 on 2026-12-16. 1868 is permanent test data at Application with TOPIK and Bank completed.
- Next: area 28 retro.

## 2026-12-16 — 35.1 (admin), 35.2, 35.3 Template stages on the master template

- 35.1: each stage in the Stages card says where it is used, from its items' "Where is it used" (`used-in.ts`, `stageApplicability` in `select.ts`): "All students", "No items" or route names with "+N". The Sample plan numbers its stages and folds an item's sub-items behind "{count} steps". `visibleStages` added to `src/shared/checklist/status.ts` (byte copy of meetta-v3); the student screens that use it follow in the next commit (held during area 28's UAT).
- 35.2: drag items (grip, drop line) to reorder, or to another stage, or "Move to stage…" in the row menu; only staff-added items move, Consultation is no target, and between the two storage kinds only an item without sub-items crosses. Server `moveToStage` (CANT_MOVE, REFERENCED, LAST_ITEM, key minted past published keys) and `moveNode` with `toIndex`. Re-confirming a plan carries a moved step's status, attempts and files by step key; the program-scoped reset also looks at the step's old task.
- 35.3: staff stages (title en/my, eight icons, max 12) added, edited, deleted when empty, reordered by drag or Move up/down; Consultation pinned first. Publish lists stage changes and is blocked (NEW_STAGE, STAGE_ORDER) until the app update (35.4). New `StageList`, `StageDialog`, `stage-icons`, `drag.ts`.
- Reviews: security (35.1, 35.2, 35.3, carry-over) nothing blocking; edge-cases 0 blocking, 7 small items fixed; ui 2 styling fixes (icon ring lag, lock beside title). Checks: `npm test` 2042 pass 0 fail, typecheck and lint clean, build passed on a clean copy. Signed in on :3000 with UAT 35 rows only (all deleted): add/edit/delete/move stages, drag and menu moves, refusals, Publish guard (never published), English/Myanmar, light/dark, 1280/375. Myanmar text is machine-drafted. Next: 35.1 student screens, then 35.4.

## 2026-12-16 — 30.2 Content review

- Draft edit page: **Send to review** (same publish rules, saves the form and moves to In review in one write). An In review item opens as the review page: amber card "Sent by {name} · {date} · {kind} · {category} · {language}" holding the five publish ticks and a comment box, read-only form; **Request changes** (comment 1–1000, back to Draft) and **Publish** (all ticks, publishes the stored row unchanged). The draft shows the reviewer's comment in an amber note until its next save. List chip **In review {n}** (`?status=in_review`; exclusive with the kind chips, also on the server).
- Server: `sendToReview`, `requestChanges` in `src/lib/server/content.ts` and `actions.ts`; GET item adds `review` and `changesNote`; routes are replaced before the status change (the route trigger refuses changes in review). New components `ContentReviewPanel`, `PublishChecklist` (shared with the publish dialog), `ContentReviewHeader`, `ContentChangesNote`. The phone action bar wraps onto two rows.
- Reviews: security 1 blocking (Send to review was STALE on any item with routes) fixed and rechecked; edge-cases nothing blocking, 6 small items fixed (comment focus, leave guard for a typed comment, kind+status URL, card without a sender, Publish described by the checklist, `$&`-safe placeholders).
- Checks: content tests, content DB tests 7/7 rolled back, `npm test` 0 failed, typecheck and lint clean, build passed on a clean copy. Signed in: send, request changes, note, send again, stale second tab, focus, leave guard, 375/dark/Myanmar. Not live: publish from review (needs a cover, so the content bucket). The full `review:db-test` run had 4 failures outside content (area 28 long-term tests and 09.4 on students 1868 and 13: their fixtures expect states those students have moved past). Next: 30.3 website read layer.

## 2026-12-16 — Area 29 review fixes and UAT (University campus photos)

- Area review (edge-cases): nothing blocking. Fixed in `3f6678d`: photo actions return `{ ok: true } | { ok: false, error }` and no longer sign an unused link (swap is one statement, no users join); the history tint follows the current university `version` across loaded pages; a JPEG still over 2 MB after re-encoding shows `failed`, not `wrongType`. Build passed on a clean copy; tests 2211 (0 fail); held-lock DB test 2/2 rolled back.
- UAT (uat, 2026-12-16) passed: Universities list thumbnail, empty panel in the workspace shell (1280/375, English/Myanmar), upload to Cheongam College (140) → shown in UAT Student's application campus box on mobile and steady across refocus, two-tab stale refusal and refresh, remove → grey box again. 140 ends with no photo and the bucket holds only Ajou's object (old objects removed after replace/remove). History rows on 140 kept (append-only). Admin dark not re-checked in this UAT (checked in 29.1). The user skipped the iOS simulator walkthrough.
- The shared admin dev server's sign-in hung mid-UAT (stale database connections); area 28 restarted it. A production copy on :3002 failed uploads (storage settings not loaded); use the dev server for upload checks.

## 2026-12-16 — Sidebar rows 32 px so every group fits

- `AppSidebar.tsx`: nav rows `min-h-8 py-1.5` (were `min-h-9 py-2`); touch screens keep 44 px. With the Content item (area 30) the Team group had dropped below the fold at 900 px tall.
- Checks: lint. Signed in at 1280×900: English light expanded and collapsed, Myanmar dark; Staffs shows with room to spare.

## 2026-12-15 — Page header: title no longer squashed by many buttons

- `WorkspacePageHeader.tsx` (32 pages): from `xl` the title block keeps at least 16rem and the actions wrap, right-aligned, instead of never shrinking. The student detail header (seven buttons since the Message button) had squeezed the name to one letter per line at 1280 px.
- Checks: typecheck, lint. Signed in on `/students/1995` at 1280 and 1440 (buttons wrap to a second row), Myanmar dark at 1280, 375 px (unchanged), Employers (one action, unchanged) and the TOPIK long-term page on 1868 (no actions, unchanged; view only).
- Seen: the sidebar's Team group (Staffs) now sits below the fold at 900 px tall since the Content item was added; the nav scrolls.

## 2026-12-15 — 30.1 Content basics

- New sidebar item **Content** (Clapperboard, after Announcements). `/content` lists website videos, shorts and posts (kind chips with counts, search, pages, trust column, status with date; rows stack below 768 px). `/content/new` and `/content/[id]` edit one item: basics, topic and links (university, routes, goals), where it shows, trust and dates (source, consent name + date, deadline), Tiptap body for posts (H2, bold, italic, lists, links, images). Save draft, Publish (5-tick checklist), Save changes, Archive, Restore, Delete draft (never-published drafts only), History.
- Server: `src/lib/server/content.ts` (reads, writes with `FOR UPDATE` + version → `STALE`, idempotent create by `createKey` returning `created`, kind lock once published, inactive routes refused), Server Actions in `src/features/content/actions.ts`, routes `/api/content`, `/api/content/[id]`, `/api/content/options`; strict Tiptap allow-list (`tiptap-schema.ts`, own-key checks); images through a separate public R2 client (`content-images.ts`: magic bytes, EXIF/XMP refused, server key `content/<uuid>.(jpg|webp)`). Schema pulled (content lines only in this commit). Tiptap 3.35 added.
- Reviews: security 1 blocking (prototype mark names) fixed; edge-cases 2 blocking (focus refresh never fired with `staleTime: Infinity`; DB test missing trigger cases) fixed and rechecked, 10 small items fixed (edits typed during a save stay unsaved, body upload busy flag on unmount, banners for kind/checklist errors, focus after NOT_READY, Archive off while dirty, kind empty line, create retry follow-up save).
- Checks: content tests 71/71, `REVIEW_DB_TEST=1` 4/4 rolled back, `npm test` 0 failed, lint clean, build passed on a clean copy. Signed in: create, stale, deleted, NOT_READY, kind switch, focus refresh, 375/dark/Myanmar.
- Not yet checked live (no public content bucket yet): uploads, publish, Save changes, Archive, Restore; they run once `R2_CONTENT_*` is set, before the area UAT. Known gap: browser Back isn't guarded (as on every OS page). Next: 30.2 Review.

## 2026-12-15 — 02 UAT: reschedule and no-show on an app-booked call (user)

- Passed on UAT Student 5 (1995), admin on :3000, student on Expo web (:3005). No-show on the Dec 9 16:00 app booking: banner back to booking, next action Rebook consultation due Dec 16, app shows "Book again · You missed your call". The student booked Thu Dec 17 11:00 in the app; the user rescheduled it to Wed Dec 16 11:00; the app shows the new time after a reload.
- The user's first No-show save showed an error toast and wrote nothing (page open across many dev recompiles from other sessions); the same save on a freshly loaded page worked. Not reproduced. The mobile API on :3005 was down mid-check and came back; the first times load then failed once ("couldn't load the available times"), Try again worked.
- Test rows on 1995 (kept, permanent area 19 test student; this replaces the "booking left scheduled" note): booking `be46ceff` now `no_show` with outcome `34205648`; new app booking `ed630ada` (scheduled, Dec 16 11:00 Yangon) with outcome `d76cee5b` (moved Dec 17 11:00 → Dec 16 11:00). Journey next action Rebook consultation, due 2026-12-16.
- Seen, not fixed (student detail page was paused for the area 28 UAT): at 1280 px the header title on `/students/1995` squeezes to one letter per line next to the seven header buttons.

## 2026-12-15 — Sidebar: items in titled groups

- `AppSidebar.tsx`: nav items in four flat groups (no dropdowns): the daily pages untitled (Today, Students, Inbox, Consultations, Announcements), then Catalog (Programs, Routes, Universities, Departments, Employers, TOPIK calendar), Content (Task templates, Guides, Templates) and Team (Staffs). Each title is small muted text with a line under it; collapsed, a plain line separates the groups. Titles in `sidebar.groups` (en, my); each titled group is a labelled `role="group"`.
- Checks: typecheck, lint, common tests 2/2. Signed in at 1280×900 (expanded and collapsed, all items fit), Myanmar dark, and the 375 drawer.

## 2026-12-15 — 29.1 University campus photo (admin)

- Schema (SQL applied by hand, meetta-v3 `docs/sql/29.1-university-photo.sql`): `universities.photo_key`, `photo_updated_at`, `photo_updated_by` with CHECKs on the key format and the stamps; `prisma/schema.prisma` pulled (University and users photo lines only in this commit).
- University page: **Campus photo** panel (`CampusPhotoPanel.tsx`, top of the side column): upload, replace, remove (confirm); the browser re-encodes to a JPEG of at most 1600 px (EXIF orientation applied, white fill, no upscale). Server Actions `setUniversityPhoto` / `removeUniversityPhoto` (`src/lib/server/university-photos.ts`): staff only, JPEG and SOF size checks, server-built key `universities/<id>/<uuid>.jpg`, key check under `FOR UPDATE` (first commit wins, the other is `stale`), a history row per change, old object removed after the response. No `version` bump, so an open Edit dialog never goes stale.
- Universities list: 40×40 thumbnail per row, initials when none. Links signed for 24 h (`PHOTO_LINK_SECONDS`); a signing failure leaves the read at 200 with the link null.
- R2 writer: `put` (content type signed) and a 30 s timeout on `put` and `remove` (aws4fetch retried a failing put for ~100 s). The `remove` timeout also covers the 07/09 staff-upload deletes (a hung delete becomes `UNAVAILABLE`).
- Reviews: security nothing blocking; edge-cases 1 blocking (the put timeout) fixed and re-verified; ui look check passed (Remove aligned). Signed-in checks in English and Myanmar, light and dark, 1280 and 375. Ajou Motor College (174) holds its real campus photo; Cheongam College (140) stays without one (user skipped it) and holds the build's test history rows.
- Checks: typecheck, lint (0 errors), 2089 tests (0 fail), `REVIEW_DB_TEST=1` lock test 2/2 rolled back, build on a clean copy.
- Next: 29.2 mobile slots, after the area 28 UAT.

## 2026-12-15 — Inbox: header with sidebar button on phones and tablets

- `InboxView.tsx`: below `lg` the Inbox gets a header row (menu button that opens the app sidebar, "Inbox" title), like `WorkspacePageHeader` on other pages. From `lg` up it stays screen-reader only (the sidebar is always shown).
- Checks: lint, inbox tests 80/80; full typecheck only fails in another session's uncommitted `university-photos.ts`. Signed in at 375, 768 and 1280: header shows below 1024 and the menu opens the sidebar over an open chat; desktop unchanged.

## 2026-12-15 — Area 27 retro (before UAT; UAT paused)

- Keep: security and edge-cases reviewing the SQL and status table during the grill. It caught 5 blocking issues while they were still doc lines; the code then had 1 blocking finding in all (the overlapping preference saves).
- Changed: `/build-feature` phase 6: shared files (`docs/history.md`, locale and dictionary files) are committed from `HEAD` plus only our lines, never whole and never with `--amend` (a path commit here swept in another session's history entry and staged rename). Phase 3: every brief, reviewers' too, names the `UAT_*` login and test record or says "no signed-in testing", plus the scratchpad path (a reviewer couldn't test signed in; screenshots landed in the repo root).
- Grill checklist: "Device UAT setup": device, a build that talks to the dev server, test account, checked during the build (the UAT 27 sign-up never reached the dev database).
- The UAT's lessons are added when it runs.

## 2026-12-15 — Area 28 review fixes (admin)

- Edge-cases area review: 0 blocking, 10 non-blocking; fixed the ones inside area 28's files. The goals read returns `topik.canRetake` / `canHold` from the action's own rules (`retakeRefusal`, `heldAllowed`), and StepsCard uses them (it offered Retake on Upload where the server refused). One `txConflict` in `pg-errors.ts` for skip, entries and uploads (a lock timeout on skip now shows "Someone already did this"). `doneBy` gets the five mobile DB cases; inbox file-request read tested against a replacement review; `REPLACED_FEEDBACK` used in `REPLACEMENT_REVIEW`; `addBankReport` locks once; unused exports and `longTermPage.addedByMeetta` removed.
- Checks on a clean copy of HEAD plus these files: typecheck, lint, 1889 tests (0 fail), build passed; `REVIEW_DB_TEST=1` long-term db tests 16/16 rolled back.
- Next: area 28 UAT on 1868.

## 2026-12-15 — 28.3 Staff uploads (admin)

- Detail pages: Upload certificate (TOPIK) and Upload bank papers (only papers not yet approved; parent-support by the latest not-removed report; Issue date with the certificate) in `UploadDialog.tsx` (staff file field per paper, the step's types and size, snapshot at open; "{name}'s send is waiting… Upload anyway?" confirm). `staff-uploads.ts` accepts `topik:upload` / `bank-balance:upload` with the step's rules.
- Server `long-term-uploads.ts` + `uploadForStudent`: one transaction under the journey lock (replay, state, papers, issue date, files owned by the acting staff and unattached else `FILE_NOT_OWNED`); closes a waiting send's undecided papers as the replacement review (no chat line, no notification), writes the staff submission and approvals, `issued_on` on the certificate, then the review page's `settleStep`, `paper_approved` lines and one `review_approved` push. A paper set that changed since the dialog opened → `STALE`. Review page: "Uploaded by {name} · approved", replaced attempts labelled, replacement reviews flagged and skipped by paper status, the plan carry and the inbox file-request rule.
- Checks: typecheck, lint (one old warning), 1892 tests (0 fail), `REVIEW_DB_TEST=1` 6/6 on 1868 rolled back; build passed on a clean copy of HEAD plus these files. Security nothing blocking; edge-cases 1 blocking (changed papers left the dialog stuck), fixed and rechecked. Dialog flows and their look are checked live in the area UAT (1868 is not at the upload steps yet).
- Next: area 28 review, then the area UAT.

## 2026-12-15 — 28.2 Detail pages and staff entries (admin)

- New pages `/students/[id]/long-term/topik` and `/long-term/bank-balance` (`src/features/students/components/long-term/*`): header with Skip/Undo, step bar, Steps card with the current step's action (Mark study done, Record registration / Change session, Already has a certificate, Mark test taken, Record score, Retake, Confirm plan, Add report, Confirm hold), Registrations / Scores / Reports lists (shared with the Long-term goals card, whose section headers and the Documents card rows now link here). Every dialog freezes the ids it sends when it opens.
- Server: `long-term-entries.ts` + 7 Server Actions (staff only, journey lock, READ_ONLY, STALE, replay on writer and step key, ids-only log). `recordTopikStudent` fixes a registration before the test (session only). `effectOf` for retake, already-held and `step_confirmed`. Removed reports are left out of goals, the review side box and plan confirmation; Remove only for staff reports, never the last one, not after Hold. Long-term goals gain `steps` with done-by, `currentRegistrationId`, `currentScoreId`, `enteredBy`, `removable`.
- Checks: typecheck, lint (one old warning), 2021 tests (0 fail), `REVIEW_DB_TEST=1` on 1868 rolled back; build passed on a clean copy of HEAD plus these files. Security nothing blocking; edge-cases 2 blocking (Retake from Score read every cycle, open dialogs followed live ids), fixed and rechecked; ui matched the step buttons to the student page pills. Signed in on 1868: Plan confirmed, two reports added, one removed (permanent).
- Follow-up: restrict staff `topik_retake` / `topik_certificate_held` to their steps in the trigger (defence in depth). Next: 28.3 staff uploads.

## 2026-12-15 — 28.1 Skip for now (admin)

- Documents card (`StageTasksCard.tsx`): a TOPIK or Bank balance row that isn't completed has a Skip for now / Undo skip pill (pill choice `actionsFor` in `stage-tasks.ts`; Open review sits beside it when a send exists), a "Skipped for now" badge and "by {name} · {date}"; confirm dialog `SkipLongTermDialog.tsx` (its mutation lives in the file; the dialog keeps the action and event id from when it opened); Activity lines for skip and undo.
- Server: `long-term-skip.ts` + `students/long-term-actions.ts` (`skipLongTermTask`, `undoLongTermSkip`: staff only, active-checklist task of the student, journey lock, READ_ONLY for a deactivated student, replay on request id and actor, STALE on `expectedEventId`, log line with ids). `readChecklist` reads the skipped keys (the review loader now uses it); open tasks are no longer re-gated on their own prerequisites; the visa move back and every stage write go through `laterStage`. Behaviour change: a replacement plan that adds a required Documents task no longer moves a student back from Application or later (stage never moves back).
- Checks: typecheck, lint (one old warning), 1990 tests (1840 pass, 0 fail), `REVIEW_DB_TEST=1` skip test rolled back; build passed on a clean copy of HEAD plus these files. Security nothing blocking; edge-cases 2 blocking (pills hidden behind Open review, open dialog following live data), both fixed and rechecked; ui widened the action column for Myanmar. Signed-in checks on UAT Student 4 (1868): 8 permanent skip/undo rows, both tasks end un-skipped.
- Next: 28.2 detail pages and staff entries.

## 2026-12-15 — Area 27 review fixes (edge-cases area review)

- Nothing blocking. Cleanups in the area's own files: writers hand the sender every row they inserted or replayed and the sender's read (`notified`, actor, student) is the one push rule; one `push` dependency per writer (`afterPush`); `dataPushMessage` and `EXPIRY_MS` shared in `fcm-send.ts` (announcement messages unchanged); `removeGoneTokens` in new `device-tokens.ts`; `errorCodeToken` in `pg-errors.ts`; `useTaskReminderInfo` lost its unused `enabled`. Drift test: `student-push-text.fixture.json` mirrors meetta-v3 `en.json` `notifications.events` (twin test in meetta-v3).
- Checks: typecheck, lint (one old warning), clean copy of HEAD plus these files: 1951 tests (1796 pass, 0 fail), build passed; db tests 26/26 rolled back.
- Follow-ups in other areas' files are in `ROADMAP.md` Reminders. Next: area UAT on UAT 27.

## 2026-12-15 — 13.7 Reaction pill and hover bar (Inbox)

- A message's reactions are one pill tucked over the bubble's bottom edge on the side facing the middle (`ReactionPill.tsx`, replaces `ReactionChips.tsx`): the emoji, then the total above 1; a click opens a popover of who reacted ("You", student and staff names from Stream's `latest_reactions`, "+N" past them), where the "You" row removes your reaction. `messages.ts` maps `latest_reactions` to `users` per emoji (test added).
- Hover (or keyboard focus) shows a floating bar on the bubble's top edge: six reactions, Reply and ⋯ (`MessageActions.tsx`, menu opens upward). On touch screens a tap on the bubble opens the ⋯ menu and the always-visible ⋯ is gone; menu rows are 44 px there. Strings `reactionPill`, `reactionRemove` (en, my) replace `reactionLabel`.
- Checks: typecheck, lint (one old warning), 1802 tests pass. agent-browser as UAT admin on yeye's thread: 1440 px light and dark (pill, popover, bar on student and staff bubbles), iPad emulation (tap opens the menu above the bubble), iPhone 16 emulation. Nothing was reacted or sent. Build passed (shared checkout, other sessions' uncommitted edits included).

## 2026-12-15 — Area 26 follow-up: duplicate offerings in the sheet import

- The university sheet import (17.5) refuses two programs of one university on the same route and degree (no degree counts as one degree) with `DUPLICATE_OFFERING` on the second program's first row, column Degree, the same rule the offering dialog enforces (26.4). The import only creates new universities, so a clash can only come from inside the file. Copy in en and my.
- Tests: new check test; two older tests gave their second program another degree. Typecheck, lint, 1795 tests and the build pass on a clean copy (HEAD plus these paths; other sessions' inbox files were mid-edit).

## 2026-12-15 — 27.2 Remind (admin)

- The Remind pill on a student's To do task opens `RemindTaskDialog.tsx` (built like Deactivate student): the reminder text with the task title and the student's full name, the last reminder ("Last reminded … by …", Yangon time), a note when the student has Task updates off, Cancel / Send reminder (a `requestKey` per opened dialog, double-click guard). Toasts for sent and each refusal; `NOT_TODO`, `NOT_FOUND` and `STUDENT_DEACTIVATED` reload that student's checklist and detail.
- Server: `src/lib/server/task-reminders.ts` with the Server Actions `taskReminderInfo` and `remindTask` (`src/app/(workspace)/students/actions.ts`): staff only, strict zod (uuids lowercased), replay first, the task read through the page's active-checklist loader and the shared `canRemind` (also used by the pill), deactivation checked first, title and target from the database (titles cut to 200 with "…"), `INSERT … RETURNING id`, push through the 27.1 sender only for a new row, database errors as `FAILED` with code-only logs.
- Checks: typecheck, lint (one old warning), 1949 tests (1794 pass, 0 fail), db tests 3/3 rolled back; build passed on a clean copy of HEAD plus these files. Security and edge-cases nothing blocking (small fixes folded in), ui nothing. Signed-in check on student 1286 opened and cancelled only: no reminder was sent during the build (rows can't be deleted). Sent, last-reminder and notifications-off states are checked in the area UAT on UAT 27.
- Next: area 27 review, then the area UAT.

## 2026-12-15 — 27.1 Direct pushes (sender)

- New `src/lib/server/student-push.ts` (`pushStudentNotification({ studentId, notificationId, actorId })`, `deferPush`, `storedForPush`), `student-push-text.ts` (English push text per event, Yangon times; `task_reminder` ready for 27.2) and `fcm-send.ts` (batching, limits and code logging shared with announcements, which behave as before). One read: the row by id, student, actor, audience and `notified`, an active student with Task updates on, only that student's live phones; dead tokens deleted; capped at 8 s, scheduled with `after()`, never throws, logs codes and counts only.
- Writers (`student-plan.ts`, `evidence-review-actions.ts`/`-tx.ts`, `consultation-outcome.ts`, `consultation-actions.ts`, `inbox-book-call.ts`/`-sql.ts`, `notifications.ts`) take the notification id with `RETURNING` inside the transaction and push only for a row this call inserted or their own replay; a failed replay lookup skips the push without failing the retry. `postChatEvent` lines are always silent with `skip_push`; `mentionedUsers` removed (`chat-model.ts`, `stream-gateway.ts`).
- Checks: typecheck, lint (one old warning), 1932 tests (1786 pass, 0 fail), db tests 23/23 rolled back; build passed on a clean copy of HEAD plus these files (other sessions' uncommitted edits in the checkout). Security nothing blocking; edge-cases fixes folded in. No live push yet: the phone loop is in the area UAT (UAT 27).
- Next: 27.2 Remind.

## 2026-12-15 — Inbox: a staff reaction ends Waiting (small fix)

- User: reacting to a waiting student's message should take the thread out of Waiting. The thread read now carries each message's reactions (Stream's latest 10, who and when; every user's, so safe in the shared 30 s cache), and a staff reaction made after the student's newest message answers it, like a staff-caused event. The student's own reaction, a reaction made before the newest message, or one on a deleted message does not. Staff reaction events (new, updated, deleted) refresh the thread list live. Same rule feeds the bell and Today's Chat replies.
- Files: `chat-model.ts`, `inbox.ts`, `thread-list-events.ts` and their tests. Checks: typecheck, lint on the files, inbox and thread-list tests pass (full suite: 5 area 27.1 failures from another session's uncommitted work). Checked signed in 2026-12-15 (UAT admin, clean copy of `HEAD` on its own port because the shared :3000 server was down on another session's half-edit): a test message from UAT Student 3 (1288) showed in Waiting 1; a 👍 from the Inbox took it out live (Waiting empty, Today 25 → 24); removing the 👍 brought Waiting back. Test message hard-deleted; the thread is back to its last message "ok", not Waiting.

## 2026-12-15 — Checklist page: long-term progress (small fix)

- User: the student's Documents checklist showed TOPIK and Bank balance only as "Current". `ChecklistTaskList.tsx` now shows "{done} of {total} done · <current step>" under the status of a long-term task (same `taskGroup` rule and `stepsDone` copy as the stage card).
- Checked signed in on student 1285 (TOPIK 3 of 5 · Get your score; Bank balance 0 of 5 · Make a savings plan). Lint clean; typecheck's one error is in `inbox.test.ts`, another session's uncommitted edit. No data changed.
- Next (user's ask, needs a grill): staff enter long-term data for a student, and a "Skip for now" status so University application opens while TOPIK and Bank balance stay open.

## 2026-12-15 — Area 26 accepted, retro

- The user accepted area 26 (Program hierarchy) after the walkthrough.
- What happened: edge-cases found every blocking finding (3 in 26.5, 1 in the area review: the department-name limit, 120 in the dialog vs 160 on the server); security and ui found none. UAT failed 1 of 9 steps: the new Departments page lacked the workspace `layout.tsx`, which the user had already reported before UAT. The Linked universities modal took 5 rounds of user changes after the build (table, name, link button, search and connected filters, fixed size). A link test wrote to real Bucheon offerings (restored; one `updated_by/at` lost). A production build next to `next dev` crashed `/universities`. The real `metro` route had lost its program (reconnected per the data sheet).
- Kept: scratchpad clean-copy builds (now the only way to build), rolled-back Postgres tests for risky SQL kept in the repo behind an env flag, UAT writing only to records it creates. Team unchanged.
- Changed: `docs/grill-checklist.md` adds a block for each new list, modal or page (name, columns, search and connected filters, main action, size and loading, sidebar, with a quick mock); `/build-feature` builds only on a scratchpad copy, adds the rolled-back DB tests, the UAT and build test-record rule, the workspace-shell check on new pages, and "open the screen before asking the user about it"; the `ux` agent checks the shell on every new admin page.

## 2026-12-15 — Area 26 UAT

- uat agent, signed in, on records it created (program `uat26`, route `uat26_route`, two offerings at Ajou Motor College, departments "UAT 26 Dept …"): 8 of 9 steps passed (programs and route connection, grouped route universities, offering create and duplicate refusal, Program select, department add/rename/duplicate/link/unlink/delete, the in-use lock, the stale save after a rename, Myanmar dark at 375). Failed: `/departments` had no sidebar (its folder lacked the workspace `layout.tsx`); fixed and rechecked in en and my, 1280 and the 375 drawer. Also renamed the Routes list's offering count from "Programs" to "Offerings" (en, my).
- Linked universities modal (user's asks during UAT): renamed from "Where it's used"; small "Link to a university" button on the right; search plus Program, Route and Status filters, Program and Route connected; capped to the viewport.
- Test data: all UAT rows deleted (2 offerings with their history, link and program-name rows; the department; the route; the program type). 9 routes and 6 program types remain.
- Found: the real `metro` route had no program (cleared 2026-12-14 09:45 by a staff edit). Reconnected to program `metro` (Regional visa) per the data sheet's "12 Routes & money" tab (user's call); every route now matches the sheet.

## 2026-12-15 — Area 26 review fixes

- Area review (edge-cases, whole area diff `d152472..cfc228b` plus meetta-v3 `1556778`): 1 blocking — the offering dialog still capped department names at 120 while the server and Departments page allow 160 — fixed with shared constants and rechecked.
- In-area fixes: one set of shared rules in `catalog-schemas.ts` (`MAX_DEPARTMENT_NAME`, `MAX_OFFERING_DEPARTMENTS`, `DEPARTMENT_NAME_FORBIDDEN`, `programRefSchema`, `PROGRAM_TYPE_CODE_PATTERN`); `catalog.ts` split into `program-types.ts` and `offerings.ts` (tests split the same way, none dropped); the offering save retries a foreign-key race with a department delete and deadlocks; `invalidateCatalog` refreshes everything carrying a program name after a program change; ProgramTypeDialog remounts by version instead of setting state during render; `program-options.ts`, `OfferingCard`, `OfferingRows` extracted; orphaned dictionary keys and dead exports removed; the sheet import picks an exact-case department first. New rolled-back Postgres tests (`offerings`, `departments`, `program-types` `.db.test.ts`, run with `REVIEW_DB_TEST=1`): 6/6, no leftover rows.
- User request: the "Where it's used" modal is a table (University, Route, Degree, Visa, Program, Status, Unlink); links carry `visaId`.
- Checks: typecheck, lint (0 errors), 1748 tests pass; build on a scratchpad copy.
- Follow-ups (ROADMAP): indexes on `university_assignments(university_program_department_id)` and `university_program_departments(department_id)`; duplicate-offering check in the sheet import; meetta-v3 catalog import ids and case; `lower(name)` unique index on departments.

## 2026-12-15 — 26.5 Departments page, university linking, dialog and card tidy-up

- Where: new `/departments` page (sidebar after Universities): server-paged list with search, Universities / Routes / In use counts, Add, Rename (changes the name everywhere, students included), Delete only when unlinked. Clicking a row opens "Where it's used": each link as University → Route · Degree with program type, retired and in-use markers. From there staff link the department to a university's live offering and unlink any link no plan or employer uses, retired offerings included (user's added scope). The offering dialog is more compact and shows full names (opt-in `wrap` on the shared picker; its 21 other users are unchanged). University-page offering cards keep "…" on the title line, show department chips and an always-visible details grid (user's call).
- Server: `GET /api/universities/departments` keeps the plain list for the picker and pages with `page`/`pageSize`; `GET …/departments/[id]` and `…/[id]/offerings`. Actions `createDepartment`, `renameDepartment`, `deleteDepartment`, `linkDepartment`, `unlinkDepartment` (staff only; compare-and-set on the name or offering version). Rename bumps every linked offering's version so an open offering dialog saves STALE instead of undoing it. Department and link ids are random everywhere (offering save, sheet import), so a renamed department's old name can be added again. One department-name rule on every path: NFC, trim, 1–160, no control or format characters except ZWNJ/ZWJ. Link and unlink write offering history; rename writes none. No schema change.
- Checks: typecheck, lint (0 errors), tests pass; `npm run build` on a scratchpad copy. Reviews: security (no blocking; format-character rule and import ids fixed), edge-cases (3 blocking — silent re-add after rename, stale dialog undoing a rename, 120 vs 160 limit — fixed and rechecked, plus PGlite end-to-end), ui (no blocking; fixes applied). ux tested signed in, English and Myanmar, light and dark, 1280 and 375. The area paused on 2026-12-14 and resumed with fresh teammates on 2026-12-15.
- Test data: departments `UAT Dept 26.5 A`/`B` deleted; the link-testing on real offerings `bucheon-university-e7m-associate` and `bucheon-university` was undone (link removed, 7 test history rows deleted, versions back to 1, the first's updated_by/at restored from its creation row). Not restorable: `bucheon-university`'s updated_by/updated_at keep the test's time (no earlier record). Lesson: link tests use a test offering, never a real one.
- Follow-ups: a `lower(name)` unique index on departments (schema change); deadlock retry in `saveProgramRow`; NFC in the sheet import's `normalizeName`; the meetta-v3 catalog import still builds department ids from names.

## 2026-12-14 — 26.4 Route universities: department rows, no offering name

- Where: the route's Universities table shows one row per department, the offering's cells (University, Program type badge with degree, Visa, TOPIK, Deadline, Status, Last checked, menu) spanning its rows; no program-name column; search matches university and department names; default order route, university, degree level. The offering dialog drops the Program name field; an editable **Program** select comes before Route and filters the routes (user's call); Add from a route page shows both read-only, Edit keeps them editable. The university page titles offerings "Route · Degree" with program type · visa under it. Escape in an open picker list closes only the list.
- Server: offering rows carry `programType`; the save ignores `name` and builds the hidden `programs.name` as "<route English name> · <Degree word>", capped at 120 characters, on create and when an edit changes route or degree (other edits keep it). Create, or a move onto it, refuses a second live offering with the same university, route and degree (`DUPLICATE_OFFERING`), checked in one transaction under an advisory lock keyed on that triple; a unique race retries the transaction up to 3 times. The 17.5 import keeps its named-program path. Accepted: restore doesn't check duplicates; existing live duplicates stay editable.
- Checks: typecheck, lint (0 errors), 1699 tests pass; `npm run build` on a scratchpad copy of the working tree (so the build can't clash with the running dev server). Reviews: security (1 non-blocking, fixed), edge-cases (2 blocking, fixed and rechecked), ui (layout fixes). ux tested signed in in English and Myanmar, light and dark, at 1280 and 375 px, plus the first real-Postgres run of the new save: duplicate refusal, create, rename on degree change, visa-only edit keeping the name.
- Dev server: the `/universities` list crashed with a Turbopack "module factory is not available" error after production builds ran beside `next dev`; fixed by restarting with the `.next/dev` cache moved aside (to the scratchpad, not deleted). Builds now run on a scratchpad copy (`git ls-files` + changed files + `src/lib/server/generated/`).
- Test data: offerings `ajou-motor-college-d4`, `ajou-motor-college-d4-bachelor`, `baekseok-university-d4` with their links, history and program-name rows, and departments `UAT Dept 26.4 A`/`B` deleted. Left alone, not this area's: two unused program-name rows from area 24 tests (`ZZ test 24.1`, `ZZ uat 24`).

## 2026-12-14 — 26.3 Departments: the removal rule

- Where: `saveProgramRow` (`catalog.ts`) no longer silently keeps an in-use department link: removing a department linked to a student plan (`university_assignments`) or an employer (`employer_departments`) refuses the whole save with `DEPARTMENT_IN_USE` and the names; nothing is written. The FK stays the backstop (23503 → the same refusal). Offering rows carry `departmentsInUse`; the offering dialog shows those rows locked (lock icon, reason, no remove), re-locks after a refusal or a stale reload, and locks by row, not by typed value. The picker with inline "Add <name>" is unchanged (17.3).
- Case handling: a listed name keeps every linked department with the same lower-case name; an unlinked name links the exact-case department first, then the lowest id; a save never renames a global department; the dialog keeps the first-typed casing. Neon had 0 case-twin departments and 0 offerings with case pairs (counted 2026-12-14).
- Checks: typecheck, lint (0 errors), 1684 tests pass, `npm run build`; 14 real-SQL cases on a local PGlite (scratchpad only; `@electric-sql/pglite` is not a declared dependency). Reviews: security, edge-cases and ui no blocking; all non-blocking fixed except N2 (an unrelated FK error during a concurrent link could read as DEPARTMENT_IN_USE; accepted). ux tested signed in, English and Myanmar, light and dark, 1280 and 375 px, and a live stale-dialog refusal (employer link added while the dialog was open).
- Test data: offering `baekseok-university-d4-uat-26-3`, departments `uat dept 26.3` and `UAT Dept 26.3 B`, two temporary `employer_departments` rows (employer 13), their links, history rows and program-name row deleted; the orphan program-name row left by the 26.2 test also deleted.
- Next: 26.4 (grouped department rows, no offering name). Known: Escape in the department picker closes the whole dialog (fixed in 26.4).

## 2026-12-14 — 26.2 Universities under the route

- Where: route detail (`/routes/[routeId]`) gets a **Universities** section below the settings: `ProgramsView` with a required `routeId` (no Route dropdown, no Type column; search, Visa, chips, paging and URL params kept). **Add university** opens `ProgramDialog` with the route locked (read-only box); Edit can still move an offering to another route. `RoutePreview` reruns after a section write. Screens only: no server, API or schema change (`/api/universities/programs?routeId=` already filtered).
- Lead's calls: the route lock is on Add only; adding to an inactive route stays allowed (staff set up universities before activating). The server accepts any existing route on save (the lock is a convenience; every staff member may add to any route). A second offering for the same university and route gets a `-2` id, as in 24.1.
- Checks: typecheck, lint (0 errors), 1679 tests pass, `npm run build`. Reviews: edge-cases and ui no blocking; their 8 non-blocking items fixed. ux tested signed in: per-route counts sum to 151, add, edit, retire, restore, search, the university page, English and Myanmar, light and dark, 1280 and 375 px. Not run in a browser: a stale reload onto an inactive route (code-checked).
- Test data: offering `ajou-motor-college-d4-uat-26-2` and its 6 history rows deleted; `gks_g` settings saved once with no change (version bumped). The UAT admin's dev session token was printed in a review tool output, so all its sessions were deleted (user's go).
- Next: 26.3 (department picker).

## 2026-12-14 — 26.1 Program types: Programs page and route connections

- Where: `/programs` now renders `ProgramTypesView` (table, Add program, detail modal with fields, Routes section: connect, remove, move; Delete only with no routes). New `GET /api/universities/program-types` and `/[programTypeId]`; actions `createProgramType`, `saveProgramType`, `deleteProgramType`, `setRouteProgram` (`actions.ts`, writers in `catalog.ts`). Route form loses Program type (read-only program on the route page, "No program" when none); `/routes` gains a Program column; sidebar order Programs, Routes, Universities. `ProgramsView.tsx`, `ProgramDialog.tsx` and `/api/universities/programs` are unmounted, kept for 26.2. Schema: `prisma/schema.prisma` pulled after the SQL.
- What works: stale saves refused (program `version`); route moves are compare-and-set on the route's current program (`ROUTE_CHANGED`), refuse inactive targets, write `program_type_id` and `program_type` together, set the route's last editor, never bump `routes.version`; FK races map to `HAS_ROUTES` / `NOT_FOUND`; duplicate code or name (any case) refused.
- Checks: typecheck, lint (0 errors), 1817 tests (0 fail), `npm run build`. Reviews: security no blocking (401 for non-staff accepted, as on every staff endpoint); edge-cases B1–B4 fixed, non-blocking fixed (form adopts a newer version, busy no longer waits on refetch, picker disabled in inactive programs); ui no blocking (Routes table width, dialog padding and scroll fixed). ux tested signed in: both languages, both themes, 1280 and 375 px, two-tab cases. Not run in a browser: a ROUTE_CHANGED where another tab made the same change, and a create whose response was lost (code-checked only).
- Test rows `uat_prog_1`, `uat_prog_2`, `uat_route_26` created through the app and deleted after review (no references). The nine real routes were never moved.
- Next: 26.2 (offerings under the route).

## 2026-12-14 — 26 Program hierarchy: grilled and docs approved

- Where: docs only. New `docs/features/26-program-hierarchy.md`; `README.md` (Catalog hierarchy section); `AGENTS.md` feature table; `24-programs.md` (24.2 moved into 26.2).
- What: Program now means program type, a new table `program_types` (six seeded rows); one program per route (`routes.program_type_id`), connected from the program detail modal; offerings stay the route ↔ university ↔ department link; `/programs` becomes the program table and the offerings list moves under each route.
- Validation against code and the data sheet: nine routes and six types match; mobile does not read `program_type` outside the import. Approved changes: drop NOT NULL on `routes.program_type`; hard-coded `routeProgramTypes` removed in 26.1; program types keep version and last editor only (no history table); a department link used by students or employers cannot be removed.
- Next step: 26.1 (SQL and Programs page) on the user's yes.

## 2026-12-14 — 25.1 Route management: add and edit routes

- Where: `/routes` (Add route button and dialog), `/routes/[routeId]` (names, program type, degrees now editable; code read-only), new `GET /api/universities/route-names`, new Server Action `createRoute`, new hook `useRouteNames` / `useRouteOptions` (`src/features/universities/route-names.ts`). Schema: `routes.name_en`, `name_mm` and four CHECKs (SQL `meetta-v3/docs/sql/25.1-route-names.sql`, applied 2026-12-14 with the user's go).
- What works: staff add a route (code typed once, English name required, Myanmar optional, program type, degrees, all 17.2 settings and tags). A new route is always inactive, with `matching_rule` `{}`; staff switch Active on after the preview. Rename, program type and degrees edit on any route with the same optimistic version. Every place that showed a route name from the dictionary now reads the stored name first (Universities, Students, Task templates, Programs, plan editor), then the dictionary, then the code. Programs Route filter and Add program route select list routes from the database (an inactive route only on the program that already uses it; the filter lists all, marked inactive).
- Not done on purpose: Students route groups and Employers route lists (closed sets, a new route counts as Other and cannot link to employers: the DB allows four routes), catalog import settings, hard delete (deactivate instead), route code change after creation.
- Checks: typecheck, lint (0 errors), 1778 tests, `npm run build`. Review: security no blocking (N1, N2, N4 fixed, N3 audit-table follow-up for feature 15); edge-cases 1 blocking (Korean names on mobile, fixed) and 8 non-blocking (fixed or accepted); ui no blocking. Test rows `uat_route_1` and `uat_route_2`. UAT: the uat agent was stopped by the user mid-run (it had renamed `d4`; restored to the original text, version stays 6); the user ran the UAT themselves and it passed 2026-12-14.
- Follow-ups: move `catalog.route_create` to the staff audit table with feature 15; Students route groups and Employers for new routes if staff want them; wider popup for route dropdowns needs a `popupClassName` prop on the shared dropdowns.

## 2026-12-14 — Small fix: click a program to open its edit dialog

- User's ask: clicking the program on `/programs` opens its Edit dialog. The Program cell (name and degree) in `ProgramsView.tsx` is now a button that opens the same dialog as the row menu's Edit; the University link and the row menu are unchanged. Checks: typecheck, 1643 tests, `npm run build` passed. ux checked in the browser: opens the right program, Escape closes without saving, keyboard focus ring, 375 px in English and Myanmar.
- The user will send later changes to the Add program dialog (fields to add and remove); not started.

## 2026-12-14 — 24.2 Programs list, program first

- User's ask: show program data first in the Programs list, university later. Columns now: Program (degree under it), Type (program type badge, route name under it), Departments, Visa, TOPIK, Deadline, Status, University (Korean name under it, link), Last checked, row menu. Default order is route, then program name, then university (was university first). Search also matches the program name. `programType` is a new field on the list row only (from `routes.program_type`); the university page rows are unchanged. Table text and padding tightened: at 1280 px it scrolls about 203 px sideways (was about 357).
- Checks: typecheck, lint (only the old `_omit` warning), 1643 tests passed, `npm run build` passed. Browser (ui): column order, Type badge matches every route, default order, search by program name, English and Myanmar, light and dark.
- Not covered: no separate security or edge-cases pass (read-only change on the same staff-only endpoint; no new write path, no schema change); Myanmar search placeholder clips at 375 px.

## 2026-12-14 — Docs: catalog structure and 24.2 planned

- User's ask: describe the flow and database structure of programs and routes, and show programs first in the Programs list. Checked the live database and the Data Sheet (tabs 12 and 13): the catalog already matches the sheet (144 programs, nine routes); the 137 empty program bank-proof amounts are by design (route amount is the fallback) and the database has 7 extra programs.
- New `meetta-v3/docs/reference/catalog-structure.md`; new step 24.2 in `docs/features/24-programs.md`. No code changed. Next: build 24.2 after the area 25 UAT ends.

## 2026-12-14 — Retro: area 24 Programs

- Kept: the grill answers (compact columns, university picker in the dialog), edge-cases catching the stale-reload and query-layer blockers, reusing the 17.3 actions with no schema change, two sessions for areas 24 and 25 with file claims.
- Slowed us: no dev server (port 3000 belongs to an unrelated app); test rows that the app cannot delete (two retired rows removed by hand); UAT running on a tree holding area 25's half-edited files.
- Changes made (user-approved 2026-12-14): `/build-feature` phase 3 has the lead start the dev server first; ux checks a cold-load stale save and keeps query keys and hooks in `queries.ts`; the grill checklist records how undeletable test rows are removed; `AGENTS.md` adds the commit-before-UAT rule for parallel areas.

## 2026-12-14 — 24.1 Programs page

- New admin page `/programs` (sidebar item after Universities): every program across all universities, search (university name in English or Korean, or department), Route and Visa dropdowns, chips All / Needs check / No fields / Retired with counts (counts follow the dropdowns, ignore the search; All hides retired), server paging 5 / 10 / 25 / 100, row menu with Edit and Retire or Restore, and Add program with a University picker first. New read `listPrograms` and `GET /api/universities/programs` (staff only, no schema change). Add and Edit reuse `saveProgram`, retire and restore reuse the 17.3 actions and stale-version handling.
- `ProgramDialog` now takes `universityId`, `universityName` and `visas` (the university page passes its own). The programs query hook and keys live in `queries.ts`; `invalidateUniversity` also refreshes the programs list; `reloadUniversity` now fetches even when the detail was never cached (found by edge-cases: a stale Edit opened from `/programs` could never reload). Visas for the dropdown and dialog come from `useCatalogOptions`.
- Reviews: security nothing blocking; ui no blocking (table widths fixed); edge-cases 2 blocking (stale reload, query layer) fixed and re-verified. Not exercised in a browser: Add save showing in mobile Results and route counts (UAT).
- Test rows: two test programs added and deleted again ("ZZ test 24.1" with 3 history rows, "ZZ uat 24" with 4; 151 live, 0 retired afterwards); `ajou-motor-college` was retired and restored for tests and is live (version 9; its history rows stay).
- Checks: typecheck, lint (only the old `_omit` warning), 1617 tests passed, `npm run build` passed.
- Open (non-blocking): the Programs list shows other staff's changes only after a refetch (same as the Universities list); the query reads every program per request (fine at 151 rows).
- Area 24 UAT passed 7/7 (2026-12-14). Next: user acceptance, then the area 24 retro.

## 2026-12-14 — Docs: areas 24 Programs and 25 Route management drafted

- User's ask: admin has no route create and no all-programs page. Two separate features, each with its own sidebar page: Programs (`/programs`) and route add/edit on `/routes`. Program add, edit and retire already exist per university (17.3); 24 only adds the all-programs page.
- New docs `docs/features/24-programs.md` and `25-route-management.md` (grilled the same day). 25 adds `routes.name_en` and `name_mm` (user approved 2026-12-14; SQL not applied). No code changed.
- Next: your approval of the docs, then `/build-feature 24.1` and `25.1` on the user's yes.

## 2026-12-14 — Small fix: shared dropdown components replace native selects

- User's ask: make the task-templates Applies dropdown look like the Export universities button, then use it everywhere. New in `src/common/components/`: `ButtonDropdown` (outline button + menu; Export universities uses it), `ComboboxDropdown` (typeable pick list, list drawn in a Radix popover so a card or dialog cannot clip it; this also fixes the cut-off Route list in "Show for a sample plan" on `/task-templates/master`) and `SelectDropdown` (the form-field replacement). Every form `NativeSelect` (students, universities, staff, employers, TOPIK calendar, task templates) now uses `SelectDropdown`; react-hook-form fields go through `Controller`. New dictionary keys `select.listLabel` and `select.noMatches`.
- Behaviour changes: options can no longer be greyed out, so disabled hours (reschedule, walk-in) and already-mapped import columns are left out of the list; the route field in `PlanFields` lost its hover title; `h-11` fields are now `h-10`.
- Checks: typecheck, lint (only the old `chat-actions.test.ts` warning), 1605 tests passed, 0 failed. Not checked in the browser or the simulator.

## 2026-12-11 — Small fix: dates and times read in English in both languages

- User's ask: "make time and date as english only across all pages". Every date and time the admin formats (Inbox rows and threads, Ask for a file, Book a call, Today, Students list and detail, reviews, TOPIK calendar, Staffs, Guides, notifications, every date picker) now uses an English locale in Myanmar too ("9 Dec 2026", "Wed 9 Dec", "16:00", "Dec 11, 1:00 PM"). Words such as "Yesterday" stay translated, and amounts keep the language's number format. The date helpers lost their unused `locale` parameter and their callers changed with them; no new strings.
- Checks: typecheck, lint (only the old `chat-actions.test.ts` warning), 1605 tests passed, 0 failed, build. In the browser in Myanmar as `UAT_ADMIN`: Inbox, Today, Students list and three detail pages, TOPIK calendar, Announcements, Staffs and Notifications show no Myanmar digits in dates. Mobile done in meetta-v3 the same day.

## 2026-12-11 — Small fix: announcement push total-time test no longer flaky

- `src/lib/server/announcement-push.test.ts`: the "past the 60 s total" test ran on real 30 ms timers against a 45 ms total, so under a loaded full run batch 1 could answer late and the counts changed (seen in the 13.6 run). It now stubs `Date.now` (each batch takes 30 ms of stubbed time): 1000 reached, 500 skipped, 2 batches started. Test only; no code change. Full suite 1743 tests, 0 failed; ran the file 3 times.

## 2026-12-11 — 13.6 Inbox unread message counts (per staff member)

- User's ask: one student sending 10 messages still showed as one. Each Inbox thread row now shows a round count of that student's messages **you** haven't read (Stream `last_read` per staff member, student-authored, not deleted, no events or cards, newest 25 messages; no "+", user's call after the first check). The sidebar Inbox badge is your total (`counts.inboxUnread`; was Chat replies), 99+ cap (now on every sidebar count, so Today too). Notifications "{student} sent a message" rows show only while Waiting and you have unread messages from that student, so reading clears them for you (user's call). Waiting, its pill, the Today Chat replies tile and the mobile app are unchanged.
- Server: `channelThreads` reads `member_limit: 100` (Stream returns read states only with members; checked live), `ChannelThread.reads` (every member's last_read, viewer-independent, safe in the shared cache), `unreadOf` in `inbox.ts`, `showsMessage` in `notifications.ts`, dashboard Stream and Neon chat-facts reads fail separately (`inboxUnread` null only when Stream fails). New staff-guarded Server Action `chatReadChanged()` drops the shared 30 s cache after a read. Client: on `markRead` the row is zeroed at once, then one debounced refresh (1.5 s, max 5 s, `scheduleChatRefresh`) drops the cache and refreshes list, dashboard and notifications; student/staff messages and my reads in another tab use the same refresh.
- Validation: typecheck, lint (one old warning), 1743 tests with 1 failure in area 22's `announcement-push.test.ts` timing test (unchanged file; passes 3/3 alone); build passed. Signed in (UAT admin and super admin, test student 13, messages "13.6 test 1–8" sent from Expo web): row 3 then 2 with no "+", clears at once on open with no reload, Inbox and Notifications badges drop within ~5 s, a message while the thread is open stays 0; second login kept its own 3 until it opened (round 1). Desktop, 1280 and 375 px, en/my, light/dark. Security: nothing blocking. Edge-cases: B1 fixed (clear in seconds; badges rise within ~60 s on new messages, doc corrected), B2 checked live.
- Shortcuts: the cache drop is per server process and has no server-side floor (security non-blocking; the Inbox list already reads Stream live per request); counts look only at the newest 25 messages. Test data: Stream messages "13.6 test 1–8" from student 13 stay (staff can't delete student messages); a staff message from user 7 at 16:18 Yangon was not sent by the agents.

## 2026-12-11 — Small fix: Inbox conversation list opens as a drawer on phones

- Below `md` an open thread hid the conversation list and the header's back arrow cleared the thread to get back to it. The arrow is now a "Show conversations" button (`MessagesSquare`, `size-9`, 44 px on touch) that opens the same thread list in the admin's left `Sheet` (`w-80`, title and a 44 px close button). Picking a conversation, tapping outside, Escape or the close button closes it; it also closes if the window grows to `md`. `InboxView.tsx` builds the list once and shows it in the column and the drawer; `ConversationHeader.tsx`/`Conversation.tsx` take `onList`/`listLabel` instead of `onBack`/`backLabel`. Strings: `inboxWorkspace.back` replaced by `openList` and `closeList` (en/my). `md` and wider is unchanged.
- Checks: typecheck, lint (one old warning in `chat-actions.test.ts`), 1742 tests, 0 failed; typecheck on a clean copy of HEAD plus these files. Signed in as the UAT admin at 375 px (light/dark, en/my) on UAT Student 2 and 3 threads: the drawer opens, picking UAT Student 3 opens it and closes the drawer, Escape and an outside tap close it, the button is 44×44 under touch emulation; at 1440 px light/dark the layout is as before. No message sent, no data changed.

## 2026-12-11 — Small fix: Do first rows give the task column room on desktop

- `QueueRow.tsx`: the one-line desktop row (`xl`) had fixed columns of 12 + 10 + 6 + 5 + 14 rem, so at 1280 px with the sidebar the task column ("Write the plan · …") got about 50 px and broke every few letters. Now 8 + 9 + 6 + 5 + 10 rem: the task column gets 194 px at 1280 px. Long action labels ("Open in Consultations", Myanmar) wrap inside the button as before; the two-line rows below 1280 px are unchanged.
- Checks: on a clean copy of HEAD plus this file: typecheck, 1732 tests, 0 failed, build. Lint passes. In the shared checkout, typecheck and 5 tests fail in another session's uncommitted inbox and dashboard server work, not in this file. Signed in as the UAT admin at 1100, 1280 and 1536 px.

## 2026-12-11 — Small fix: Inbox groups a sender's messages, like the mobile chat

- User's ask: "i want first image from admin inbox chat to look like second grouping design for both". Bubbles from one sender, on the same Yangon day and within 2 minutes, stack as a run (the mobile `sameRun` rule; cards and events break a run): 2 px apart, the corners where they touch tighten (first flat at the bottom, middle both, last at the top, mirrored for staff on the right), and the name and time show once, under the last bubble ("Seen" keeps them). `runPlace` in `lib/messages.ts` (tested) works out each message's place once per messages array, so `Conversation.tsx` is unchanged; `ConversationMessage.tsx` and `MessageBubble.tsx` draw it. The per-message "…" menu stays on every bubble.
- Checks: typecheck, lint (one old warning in `chat-actions.test.ts`), tests: 1604 passed, 1 failed (`catalog-import.test.ts` "a 1 MB Fields item previews in under a second", 2.3 s on a busy machine, a file this change does not touch); `npm run build` passed. Signed in as the UAT admin on UAT Student's thread: two student runs at 1280 px in English light, and 375 px in Myanmar dark, 2 px apart. No UAT thread has a staff run, so the right-hand corners were not seen live (same code path, mirrored classes). No message sent.

## 2026-12-11 — Small fix: Inbox composer is one pill, like the mobile chat

- User's ask: "make the chat of the admin to send group like mobile but keep ... for more actions". `Composer.tsx` now draws attach, text, emoji and a round arrow Send inside one bordered `bg-card` pill (mobile `40255c2` one-pill composer, in admin tokens); Send is grey while disabled, a check while editing, a spinner while sending, and keeps its "Send" / "Save" / "Sending…" name as `aria-label` and title. The separate text Send button is gone, so the placeholder no longer clips at 375 px (Myanmar wraps to a second line). `EmojiPicker.tsx` button matches the pill's round 40 px buttons. The per-message "…" menu and the badge row (Ask for a file, Book a call, Share a guide, Templates) are unchanged.
- Checks: typecheck, lint (one old warning in `chat-actions.test.ts`), 1736 tests, 0 failed; `npm run build` passed. Signed in as the UAT admin on UAT Student's thread, en/my, light/dark, 1280 and 375 px: Send enables with text, "…" menu and Reply banner work, Ask for a file opens its drawer. No message sent.

## 2026-12-11 — Small fix: Today and Students board tile rings no longer cropped on top

- `SummaryMetrics.tsx` (Today tiles) and `StudentsBoard.tsx` (board tiles): the ring a clicked, pressed or focused tile shows sat 2 px outside the card, so the sticky page header painted over its top edge. The rings are now `ring-inset`, inside the card's edge, so nothing covers them.
- Checks: typecheck, lint, 1736 tests, 0 failed; build on a clean copy of HEAD plus these files; signed in as the UAT admin at 1280 px, the focused Reviews tile and the pressed Plans to confirm tile show the ring on all four sides.

## 2026-12-11 — 22.1 follow-up: the announcement sender deletes dead phone tokens

- User's ask during UAT. `pushAnnouncement` returns the tokens FCM answered `registration-token-not-registered` or `invalid-registration-token`; `sendAnnouncement` deletes their `device_tokens` rows (`removeGoneTokens`, one `DELETE … WHERE token = ANY(…)`) before storing the result. A failed delete is logged by announcement id only and changes nothing else. Without this a reinstalled or switched phone's old token counted as a failed phone on every send. Stream drops its own copy when FCM refuses it.
- Found by a per-token FCM dry run: the dead token was student 1845's old row 86 (the phone reinstalled with the new build and registered row 151), not student 1285's. Row 86 deleted through the new code; rows 85, 87 and 151 answer ok.
- UAT so far: send 2 (id 60) reached 2 of 3 tokens, send 3 (id 64) 3 of 4; both stay as test data. The real DELETE was also run with a made-up token (0 rows).
- Checks: typecheck, lint (one old warning in `chat-actions.test.ts`), 1732 tests, 0 failed; `next build` on a clean copy of HEAD plus these files.

## 2026-12-11 — Stale DB tests moved to test student 1240

- `application-records.db.test.ts`, `evidence-review.db.test.ts` and `evidence-review-papers.db.test.ts` used UAT student 13, who has moved on to the study stage (no waiting Passport attempt, no Legalized stage without attempts, application recorded). They now use UAT student 1240 (documents stage); the papers test still takes `REVIEW_DB_STUDENT`. Tests only, no product code.
- Checks: typecheck, lint, 1591 tests, 0 failed; `npm run review:db-test` 138/138, all rolled back (13 failed before).

## 2026-12-11 — 09.5 TOPIK calendar: views, delete, results from the test date, past exams

- `/topik-calendar` now has **TOPIKs** and **Students** view chips (`?view=students`, the Students page `Pill` row and table card look); header actions follow the view; "Show retired" is a chip; row actions sit in one menu.
- **Delete** a TOPIK session no `topik_registration` ever named (`deleteTopikSession`: row `FOR UPDATE`, 5 s lock timeout → STALE, `IN_USE`, `STALE_VERSION`, `NOT_FOUND`; the SQL trigger backstop raises 23001). Sessions with registrations keep Retire.
- **Enter result** and Record student with a level open on the session's **test date** (Q37), not the score date; disabled with "Certificate sent; fix it in review." once the certificate is sent.
- **Past exams** (staff only, history, changes no step): Add / Edit / Delete with an optional PDF or photo (`topik-past-exams.ts`: presigned PUT to staging, HEAD and copy before the save transaction, file rows locked first, 24 h sweep row by row with `SKIP LOCKED`, `TOO_MANY_PENDING`); Past exams card in the Students view; `GET /api/topik-sessions/past-exams`; any-student search mode `?for=pastExam`; the Long-term goals card shows them (top-level `pastExams`). `scripts/fix-pulled-schema.ts` learned the new composite FK; schema pulled.
- Reviews: security 1 blocking at the docs (mobile guard), 0 in code; edge-cases 3 blocking at the docs (result date → Q37, Long-term goals placement, file races), 0 in code; non-blocking fixed (R2 outside row locks, sweep per row, create timeout → UNAVAILABLE, stale edit closes the dialog, delete error copy, page step-back).
- Live (ux, UAT admin, en/my, light/dark, 1280/375): chips and reload; session "UAT 09.5 delete" created, edited, retired, restored, deleted; Delete hidden on a chosen session; past exams "UAT 09.5 exam A" (PDF → PNG → no file) and "UAT 09.5 exam B" on UAT student 1286, deleted through the UI; leftover pending upload `c558128b…` and two sweep-test rows removed. Both past-exam tables empty. Not seen live: the Certificate-sent state, too-large files, two-staff races (tests only).
- Checks: typecheck, lint (1 old warning), 1591 tests, 0 failed; db tests 23/23 rolled back; `npm run build` passed. Signed off by the user 2026-12-11.

## 2026-12-11 — 22 Announcements: area review fixes

- edge-cases area review (thermonuclear, both repos): nothing blocking. Fixed inside area 22: a send whose commit answer is lost now looks its key up and returns the stored result instead of FAILED (N1); the list refetches every 15 s while a row is sending (N2); signed out during a send redirects without an unhandled rejection (N3); INVALID has its own text and a fresh key (N4); the dialog's sending state is one reducer, `send-flow.ts` (N8); `list-format.ts`, inlined route helpers, `AnnouncementsLayout` name, detail dialog keeps its item while closing (N7); trimmed SQL-text tests and a test-only recipient filter so the DB test sends only to its own students (N9).
- Cross-area findings F1–F5 are follow-ups in `ROADMAP.md`.
- Checks: typecheck, lint, 1686 tests, 0 failed; `announcements.db.test.ts` 3/3 rolled back. `npm run build` passed on a clean copy of HEAD plus these files in the scratchpad: the shared tree held another session's unfinished topik-calendar work that doesn't build yet. The signed-in dialog recheck after the reducer rewrite waits for the dev server (same cause); unit tests cover it.

## 2026-12-11 — 19.3 Push reliability (built, UAT next)

- `postChatEvent` (`chat-events.ts`): the active-student and `notify_tasks` reads run before the 3 s Stream limit, with their own 8 s cap; a timeout logs and returns "failed".
- A replayed staff action re-posts its chat event with the same fixed id and the push flag the original stored (Stream drops a duplicate id, so a lost line is healed and a landed one isn't repeated), only for the same staff member and only while it is still the newest state: attempt and closing-paper decisions (`evidence-review-actions.ts`, `evidence-review-tx.ts` reads `notify_student`), outcome record and Move (`consultation-outcome.ts`; a Move retry after the new slot time now returns ok), Complete / No-show (`consultation-actions.ts`), plan send and decline (`student-plan.ts`). A same-staff resend of an identical plan returns ok; an edited one stays STALE_PLAN. Shared `storedBookingNotification` in `notifications.ts`; `latestMove` dropped for the outcome `lockBooking` already loads.
- Reviews: security nothing blocking (actor filter on the outcome replay added); edge-cases B1 (edited plan resend returned ok) fixed and re-verified; N1–N3 fixed.
- Checks: typecheck, lint (one old warning), 1686 tests, 0 failed, 128 DB tests skipped. Build passed on a clean copy of HEAD plus these files (`/private/tmp/…/scratchpad/tos-build`): area 22's uncommitted `NewAnnouncementDialog.tsx` fails typecheck in the shared checkout. Live SQL only EXPLAIN-checked (1288 has no plan). Next: Android UAT.

## 2026-12-11 — 22.1 Announcements (admin)

- New **Announcements** page (`/announcements`, sidebar item under Inbox, `Megaphone`): list of sent announcements (20 per page, no rows-per-page select; the shared `Pagination` now hides its size select when `onPageSizeChange` is absent), read-only detail dialog, and **New announcement** (Write → Confirm "Send to {n} students?" → Send). Any active staff member can send; one language; no delete.
- Server: `sendAnnouncement` Server Action (`src/features/announcements/actions.ts`, `src/lib/server/announcements.ts`): one 15 s transaction, idempotent on a per-dialog `request_key`, one 19.1 `notifications` row per active student, then FCM through `firebase-admin` (`announcement-push.ts`, `firebase-admin.ts`; `sendEach`, batches of 500, 10 s each, 60 s in all). `GET /api/announcements?page=` and `/api/announcements/recipients`. New dependency `firebase-admin` (user approved). `prisma db pull` for the 22.1 schema.
- No Firebase key yet (`FIREBASE_SERVICE_ACCOUNT_JSON`, the user's setup task): sends write the rows and report "0 of N phones".
- Live data: send 1 "UAT 22 test 1" (id 33, double-click → one row; replay with the same key wrote nothing and pushed nothing); ids 35 and 36 were sent by the user. All three stay (no delete by design).
- Review: security found nothing blocking. ux and ui tested signed in (light/dark, English/Myanmar, 1280 and 375 px); ui added the missing `announcements/layout.tsx`.
- Checks: typecheck, lint (one old warning), 1674 tests, 0 failed; `npm run build` passed. `npm run review:db-test`: 13 old failures in area 08/10 tests on student 13 (not 22.1; logged in ROADMAP).
- Open: Myanmar copy is a draft (native-speaker check); error states (`FAILED`, no answer, `ALREADY_SENT`, close warning) covered by tests only. Next: area review, then UAT with the user's phones once the Firebase key is in.

## 2026-12-11 — Small fix: Students chips by view, Message on student detail

- Students page (`StudentsToolbar.tsx`, `StudentJourneys.tsx`): Board shows the route chips and tiles, List the status chips with counts (user's two screenshots). Switching view clears the hidden group's filter. On List, Mine now shows a removable chip like the other active filters (Board shows it as the pressed My students chip), and the Filters count includes Mine. 23 doc decision 3 updated.
- Student detail header (`StudentDetailHeader.tsx`): a **Message** button beside Set next action opens the student's Inbox thread (`/inbox?filter=all&student=<id>`); reuses the existing `studentWorkspace.detail.message` copy (both languages).
- Checks: typecheck, lint, 1610 tests, 0 failed, 125 skipped. No build. Not checked in the browser (user skipped it).

## 2026-12-11 — Small fix: side padding for the admin page content

- The content column beside the sidebar gets a little more room left and right: `md:px-6 xl:px-12` (raised from `md:px-3 xl:px-6` at the user's ask, same day) on `StudentWorkspace.tsx` (18 pages), the Today page (`MyWorkDashboard.tsx`) and its `loading.tsx`, and `PageSkeleton.tsx` so loading pages line up. Phones unchanged (user, 2026-12-11).
- Checks: typecheck, lint (one old warning), 1610 tests, 0 failed. No build. Not checked signed in in the browser.

## 2026-12-11 — Small fix: error logs carry name and code only

- From the cross-area review (security, edge-cases and ux agents, read-only over `main..dev`; security found nothing blocking). Three server logs passed the whole error object, which for a Postgres error can hold row values such as an email: `long-term-goals.ts` default `logError`, `confirm-plan-endpoint.ts` default `logError`, and the catalog import failure in `catalog-import.ts`. They now log `name` and `code`, like every other server logger.
- The change-password dialog needed no fix: an unknown error key already falls back to translated copy.
- Checks: typecheck, lint (one old warning in `chat-actions.test.ts`), 1610 tests, 0 failed, 125 skipped (database tests). No build run (log lines only).

## 2026-12-11 — Orphaned admin work committed (small fixes)

Uncommitted telent-os work with no session behind it, triaged and committed in six commits (user's call, 2026-12-11):

- Sidebar and pages: Guides and Templates are their own sidebar pages (`/guides`, `/templates`; `GuidesTemplatesView` `only` prop); `/settings/guides` redirects there, and the Inbox drawers and My account link to them. Students badge dropped, badges use the primary colour, collapsed sidebar and profile avatar line up with the nav icons. 20 doc decision 6 matches.
- Today loading: the Today page moves into a `(today)` route group (still `/`) with its own `loading.tsx`, so the sidebar stays while it loads.
- Inbox restyle: rounder cards, bubbles and composer, segmented filter, solid avatar colours, no page header, time under every bubble.
- Dropdown menus: `components/ui/menu-select.tsx` (popover menu) for filters and pickers: Pagination rows per page, Legalized paper picker on phones, TOPIK students filter, Route preview, and month and year pickers on the Consultations calendar (`chooseMonth`, `chooseYear`). Form fields keep `NativeSelect`. Past days and hours on the Consultations day sheet read as unavailable.
- University date pickers and the dev-tunnel config: entries below.
- Small: Today queue buttons wrap long or Myanmar labels; skeletons shaped like the loaded page on Student detail, Legalized review and University detail.
- Dropped: a dev-server `next-env.d.ts` change, two stray screenshots, an empty `.npm-cache/`. Also removed a duplicate "Mark as completed" entry from this file.
- Validation on the full tree: typecheck, lint (one existing warning), 1610 tests run, 0 failed. Not checked in a browser except the university date pickers; build not run (runs before the next area commit).

## 2026-12-11 — 19 Notifications retro

- Keep: a reviewer recheck after every fix round and after any library or native change (caught the Android manifest color conflict before any build); security re-reads the push template whenever more text leaves the app.
- Slowed us: telent-os 19.1 sat uncommitted two days and got tangled with four other changes (hand split, three fixes committed with it); notify-kit was built and reviewed before switching to expo-notifications; the iOS path-space fix was rediscovered by failing builds.
- Changes: `/build-feature` commits a step in every repo at once when its review passes, adds the recheck rule, and skips ui when a step's only visual work is image assets; `docs/grill-checklist.md` adds "Devices and libraries" (a library already in `package.json` first, real-device checks before UAT passes, what a locked, shared or signed-out phone shows); workspace `AGENTS.md` names the two iOS scripts and the exact quoting; `ROADMAP.md` Next rewritten, reminders for the 19.2 phone checks and the orphaned telent-os work.

## 2026-12-11 — 19 Notifications: staff bell, Notify the student, pushes (admin)

- Staff bell: a Notifications row above Settings in the sidebar (unread count) and the `/notifications` page with All / Unread, a Messages section for waiting chats, Load more and Mark all as read (`src/features/notifications/`, `GET /api/notifications`, `src/lib/server/notifications.ts`). Rows go to the owner, else all active staff, read per staff (`notification_reads`). The mock header bell is gone.
- Confirm dialogs with **Notify the student** (unticked by default; push only) on Approve, Ask to fix, Mark completed, No-show and Decline, per paper too (`ConfirmDialog` tickbox slot, `components/ui/checkbox.tsx`). Plan sent, Book and Move always push.
- Writers add the student's `notifications` row inside their own write and pass `push` to `postChatEvent` after commit: plan send, evidence and paper decisions, decline change request (new `change_request_declined` chat line), book call, record/reschedule outcome (each move its own line via `moveId`), Complete / No-show. Deactivating a student removes their Stream devices and `device_tokens`. One shared 30 s Stream thread read for the bell and Today; the Inbox stays live. `prisma db pull` adds `notifications`, `notification_reads`, `device_tokens`, `user_preferences`, `notify_student`.
- Committed with it (same functions, user's call 2026-12-11): the Mark-as-completed fix (entry below), completing a call with a date and hour saved in Yangon time (`RecordOutcomeSheet`, `consultation-outcome.ts`), and Approve on a paper showing at once (`usePaperDecision`, `PaperDecisionPanel`). Left uncommitted for their own commits: the Inbox restyle, university date pickers, `next.config.ts` dev origins, sidebar restyle and badges, page skeletons, the Today / Guides / Templates routes.
- Validation on the staged tree alone: typecheck, lint (one existing Inbox warning), 1479 tests pass (131 database tests skipped without env), `next build`. Reviews and agent UAT passed 2026-12-09 (meetta-v3 history); user accepted area 19 on 2026-12-10. Mobile side: meetta-v3 `18dd552`, `5669b2a`, `f0c6ed5`.

## 2026-12-09 — Mark as completed moves the student page to Record the outcome (small fix, admin)

- Student page, Consultation card: **Mark as completed** now asks to confirm and completes the booking (`completeBooking`, `MarkCompletedDialog.tsx`), in place of opening the Record outcome sheet. Step 2 turns done and step 3 Record the outcome becomes current with its **Record** button. A booking closed elsewhere shows the existing error and refreshes (user, 2026-12-09).
- `completeBooking` lets a consultation complete before its start time (user's choice); No-show and a practice still wait for it. Consultations page: Complete unlocks before the start for consultations, and the hint names only No-show (`noShowNotStartedHint`). 02 and 03 docs updated.
- Validation: typecheck, lint (one existing Inbox warning), 1424 tests pass. On :3000 as UAT_ADMIN, test student 21 (two seeded bookings, both deleted afterwards): one past booking completed and step 3 became current, with Record opening the sheet; a cancelled-under-the-page booking showed "This booking is already closed."; a future booking completed early. Each Complete posts the normal "consultation completed" line to student 21's chat. Not run: `npm run build` (area 13 UAT on the shared dev server); the Consultations page and Myanmar not checked live.

## 2026-12-09 — Fix: date pickers in the university dialog

- `UniversityDialog.tsx` uses the shared date picker for intake milestones and Last contact, with a Date/Note switch. Saved ISO dates open in the calendar, and existing notes open as text. The switch preserves the current value until staff edit it.
- Typecheck, lint and tests passed. Chrome verified date selection, note switching and the calendar at 375 px. Browser changes were discarded without saving.

## 2026-12-09 — Fix: Server Actions failing through a dev tunnel

- `next.config.ts`: in development only, `serverActions.allowedOrigins` includes `localhost:3000`. The dev log showed 7 "Invalid Server Actions request" aborts (`x-forwarded-host` was a devtunnels.ms host, `origin` was `localhost:3000`), which makes Save on Edit name show its error. Production config is unchanged. Not verified in the browser; needs a dev server restart. A no-op name write through the same `updateMany` worked (count 1) and typecheck, lint pass.

## 2026-12-09 — 23 Students Board and List retro

- Keep: the edge-cases review of the doc before building (4 blocking count and URL gaps found on paper, none in UAT).
- Slowed us: `npm run build` failed on another session's uncommitted type errors, so the pre-commit build couldn't pass; phone toolbar height and the 1280 table fit were only caught in UAT because the grill never asked about phone density.
- Changed: `build-feature.md` (build blocked by other sessions' files: build a clean copy of HEAD plus our paths) and `docs/grill-checklist.md` (toolbars and chip rows at 375 px). 23.1 accepted by the user 2026-12-09. Not merged to `main`.

## 2026-12-09 — 23.1 Students Board and List (admin)

- `/students` has a Board (six stage columns, route and status tiles, 3 cards then "+ N more") and a redesigned List (school and route, 6-step progress, next step, turn badge, date, owner). The Board/List toggle (`?view=list`; Board is the default) switches only the data area; search, chips, Filters menu, Reload and Add student stay. Phone width: Board stages stack as collapsible sections, List rows become cards.
- Server (reads only, no schema change): list rows gain `route`, `school`, `startDate`, `contactChannel`, `planStatus` from the active plan and journey; new filters `route`, `confirm`, `deadline`; `counts` on the list and a new `GET /api/students/board` (500 cap, per-stage counts, `withoutJourney`); search also matches the journey phone and NRC (never returned). Every chip and tile count equals its filtered list (224 checks on dev data).
- Status chips are one single-select group; old `filter`+`attention` and `filter=noOne` links are normalized in the URL. Short route labels on cards (E-7-M, Root, Caregiver, Caregiver 4-year). Cut: a count on the My students chip.
- Validation: typecheck, lint (one existing Inbox warning), 1578 tests (0 fail); security and edge-cases reviews had no blocking findings (non-blocking ones fixed). Checked on :3000 as UAT_ADMIN at 375, 768, 1280 and 1440 px, light and dark, English and Myanmar. `npm run build`: our code compiled, but the build's type check failed on area 19's uncommitted files (`notification-target.ts`, two `*.test.ts` DeclineRow/DeclineOutcome types), so the build must be re-run once area 19 commits. Not yet checked: NRC search on real data (no dev student has an NRC), `confirm` and E-7-M on non-zero data.
- Next: UAT (23.1 is the area's only step), then retro.

## 2026-12-09 — Student page owner list looks like the dropdown menus (small fix, admin)

- The owner suggestions in **Set next action** and **Change owner** now match the Universities Export menu: 224 px minimum width, `p-1.5` box, `px-2 py-2 text-sm` rows, muted highlight on hover and keyboard focus (was the primary tint). `OwnerPicker` takes an opt-in `menu` prop, which `OwnerField` passes through; Add student and the Employers form keep the old look. Options, search, keyboard and picking are unchanged.
- The other lists in the student page dialogs (Record contact, Edit intake, Record outcome, Reschedule) are native `<select>`s, whose open list the browser draws, so they're unchanged.
- Validation: typecheck, lint (one existing Inbox warning), 1424 tests pass. On :3000 as UAT_ADMIN, student 21, nothing saved: owner list next to the Export menu at 1440 and 375 px, light and dark, English and Myanmar.

## 2026-12-09 — 13 Chat retro

- Keep: the area review before UAT (it caught 2 access bugs every step review missed, both from area 16 changing the deleted-student rule later); one backend per repo with the lead relaying mirrored contracts.
- Slowed us: the area review hadn't run before UAT was paused; the uat agent tried mobile web on :8081 (it signs in only at :3005); the iOS dev app predated `expo-calendar`, and local Xcode builds break on the space in `code folders`.
- Changed: `/build-feature` runs the area review right after the last step; workspace `AGENTS.md` (mobile web at :3005, rebuild the iOS dev app when a step adds a native library, the path-space note); grill checklist (a test student per flow, a clean-up path per record); the `uat` agent reads the admin server log before a server-side FAIL. Area 19's doc carries the silent-message and deleted-student rules. Team unchanged.

## 2026-12-09 — 13 Chat: area review and UAT (admin)

- Area review fixes: staff deactivate revokes tokens and deactivates the Stream user before removing memberships (8 at a time); Add staff and Reactivate add memberships 8 at a time; `ensureStudentChannel` matches the mobile rule for deleted students; the thread list refreshes only on student or staff messages (1.5 s debounce); `chat-events` recovers frozen channels like mobile and `isNotFound` reads `metadata.responseCode`.
- One Stream module `src/lib/server/stream-gateway.ts` (client, `secret()`, error predicates, shared `errorTag` that now logs HTTP status and network cause); `inbox-file-request`, `chat`, `inbox` and `inbox-book-call` split under 250 lines; `askForFile` loads every step's attempts in one query under the journey lock.
- UAT passed (see meetta-v3 history, same date). Follow-ups: split `GuidesTemplatesView.tsx`, `InboxView.tsx`, `Conversation.tsx`, `AskForFileDrawer.tsx` (over 250 lines, hold the user's uncommitted Inbox restyle); at 375 px the sidebar and profile menu aren't reachable, the composer placeholder clips, the Myanmar Waiting pill wraps.
- Validation: typecheck, lint, tests, build. Next: area 13 retro, then the area 19 grill.

## 2026-12-09 — 21 Employers retro

- Keep: edge-cases reviews the doc before building (5 blocking gaps, incl. a new FK that would break Universities program saves); security dry-runs new SQL before the user approves it; the response shapes go in the doc so backend, ux and ui build at once.
- Slowed us: four UI polish rounds after building (header jump, Retired toggle, 10-staff picker cap, table width at 1280 px); Add page became a dialog only at acceptance; another session's broken file took the shared dev server down twice.
- Changes: `docs/grill-checklist.md` adds add-flow page vs dialog, searchable capped pickers, new FKs into existing tables, and test-row names for undeletable records; `/build-feature` ui checks tables at 1280 px, one-step areas skip the separate diff review, and the lead checks staged shared files (`git show :<path>`) after partial-hunk staging (also in `../AGENTS.md` Git). Team unchanged.

## 2026-12-09 — 21 Employers (admin)

- New `/employers` list (route chips with counts, search on company and job, Retired toggle, compact fixed-width table), Add employer dialog (user's call 2026-12-09, Universities pattern), `/employers/[id]` read view with Edit in place, Retire and Restore; sidebar item between Universities and Routes. Server: `src/lib/server/employers.ts`, `/api/employers*`, `src/features/employers/**`; `catalog.ts` program saves keep a department an employer links.
- Real data only (tables `employers`, `employer_routes`, `employer_departments`, applied 2026-12-08 after the user's approval; writer trigger, no delete); no mocks.
- Validation: typecheck, lint, 1422 tests pass, `npm run build` passes; security and edge-cases: no blocking findings; area review's 9 cleanups done; agent UAT passed checks 1–9 (one width fix re-measured); user accepted 2026-12-09.
- Left: signed-in student refusal only covered by unit tests (no telent-os student login); shared `hasPgCode` in `pg-errors.ts` (follow-up). Test rows: retired employers 13–61 named "UAT Employer …".

## 2026-12-08 — Today search works like Universities (admin)

- `MyWorkDashboard.tsx`, `ActionQueue.tsx`, new `src/features/dashboard/lib/url.ts` (+ test): the Today search now filters the Do first queue in place by student name as you type (300 ms wait with a spinner, then a clear ×), kept in the URL as `?q=` alongside `?owner=me`; tiles and sidebar counts don't change; no match shows "No queue items for “{q}”.". Enter no longer opens the Students list. New `today.*` keys in both dictionaries (Myanmar drafted).
- Validation: typecheck, lint, 1370 tests pass; checked signed in at 1440 and 375 px (filter, clear, Mine and search kept together, no sideways scroll).

## 2026-12-08 — 20 Dashboard metrics retro

- Keep: edge-cases reviews the status table before the docs are shown (it caught all 3 blocking gaps: chat rows without a journey, consultation rows vs the tile, no real refresh); backend posts its zod contract first so ux and ui build against a fixed shape.
- Slowed us: sharing telent-os with area 16 (paused Students files, another session's hunks inside `inbox.ts`, a history entry committed by the wrong session, an unknown edit to the tiles mid-pass). Fix in `../AGENTS.md` Git: claim your step's files in the shared notes before building, and stage only your own hunks.
- Grill gaps, now in `../docs/grill-checklist.md`: ask for density with each screenshot (the compact request came after UAT), and map every design value to a real column ("Booked via app" had none).
- Team unchanged.

## 2026-12-08 — 20.1 Today dashboard, Do first queue and sidebar counts (admin)

- `GET /api/dashboard` (`src/lib/server/dashboard.ts`, staff only, no-store): five tiles (Reviews, Chat replies, Consultations, Plans, No next action), the Do first queue grouped Overdue / Today / Tomorrow / Later / No next action with a 2-day promise, and sidebar counts (Today = queue rows, Students, Inbox), in one read. Counts reuse the Students list SQL (`ACTIVE_STUDENT`, `WAITING_ATTEMPTS`, `PLAN_TO_WRITE`, `NEEDS_ACTION`), the Inbox's `readThreadRows` (5 s Stream limit, `chatReplies: null` on failure) and the Consultations rule (`ANY_PURPOSE_COUNTED`), so every tile equals its list. New `/students?plans=1` filter.
- Today page: All / Mine pills (`?owner=me`), Claim on unowned rows through 15.3's `changeOwner`, the compact layout the user asked for (centred tiles, one-line rows on desktop, two-line rows on phones). Sidebar badges, a dot when collapsed.
- Mocks removed: the localStorage `students-store` and its seed `students/mocks/students-data.ts` (no mock or `persist(` left in `src/features`), the empty Waiting and Activity panels, `/api/students/summary`. Inbox and Students now share 16's deactivated filter.
- Validation: typecheck, lint (one existing warning), 1368 tests pass, `dashboard.db.test.ts` 4/4 rolled back, `npm run build` passes. Security and edge-cases reviews: nothing blocking, non-blocking fixed. Agent UAT passed on test student 95 (Claim and a real stale refusal; owner back to 7; six append-only owner-history rows). Not seen live: Consultation/Outcome rows, Stream down. Next: area 20 retro.

## 2026-12-08 — 16 Account deletion retro

- Keep: edge-cases reviews the status table and stale/simultaneous cases before docs are approved; the agent UAT runs before the user's iOS walkthrough; commits stage only the area's own paths in a shared checkout.
- Slowed us: `uat-student-session` bypassed Better Auth's session hook, so restore and refusal needed a real Google sign-in (fix: the script now goes through Better Auth). Area 20 building in the same checkout blocked one full typecheck and build.
- Grill gaps, now in `docs/grill-checklist.md`: actions shown and hidden per status (two decided rules missed the screens), and copy changes list every locale file (ko was missed).
- Team unchanged. `/build-feature` area review: non-blocking fixes only inside the area's own files; cross-area refactors go to `ROADMAP.md`. Area 19's doc gains the deactivated-student rule.

## 2026-12-08 — 16 Account deletion: area review and UAT passed (admin)

- Area review fixes: reactivate parses once with options last, the shared deadlock retry, chat failures log the error name and code, one `showsAction` helper for read-only cards. UAT fixes: no walk-in Record outcome on a deactivated student; a self-deleted student offers Deactivate as well as Reactivate (so the "changed" error is reachable).
- UAT passed (agent, admin + Expo web; user, iOS). Follow-ups: fold the 13 hand-written STUDENT_DEACTIVATED catches into `refusingDeactivated` (N1) and make `guardedWrite`'s transaction boundary explicit (N5); one `npm run build` waits for area 20's build slot.
- Validation: typecheck, lint, 1365 tests pass; `student-accounts.db.test.ts` 11/11 rolled back. Next: area 16 retro.

## 2026-12-08 — Students list: Reload button matches Add student (admin)

- `StudentReloadButton`: on the Students list the Reload button now uses the default size (h-10, px-4) and the same mobile sizing as Add student; the student detail header keeps its smaller pill size beside its sibling buttons.
- Validation: typecheck, lint (one existing warning), 1354 tests pass. Not checked in a browser.

## 2026-12-08 — Inbox: staff-caused status lines end Waiting (admin)

- `threadOf` (`src/lib/server/inbox.ts`): a thread is no longer Waiting when a staff-caused event (consultation booked, moved, cancelled, completed or missed, plan sent or confirmed by staff, paper approved or fix requested; payload has `actorId`) is newer than the student's last message. `chatMessageOf` marks these with `staffEvent`. Student and system events (student booking, plan change request, paper received, introduction) and deleted events change nothing; the preview is still the last real message. The Today page's Chat replies use the same read.
- Validation: typecheck, lint (one existing warning), 1368 tests pass (new: staff event ends Waiting, newer student message restores it, deleted event answers nothing, `staffEvent` flag).

## 2026-12-08 — Sidebar: badges only where staff must act (admin)

- `AppSidebar.tsx`: the Students badge (total active students) is gone; only Today (Do first queue rows) and Inbox (Chat replies) show a count, and a zero shows nothing. `counts.students` is still in the dashboard read. 20 doc updated.
- Today badge: `counts.queue` now counts only Overdue, Today and No next action rows; Tomorrow and Later stay in the queue but not in the badge. Tests and 20 doc updated.
- Validation: typecheck, tests. Not checked in a browser.

## 2026-12-08 — 16.2 Staff deactivate and reactivate students (admin)

- Any admin or super_admin can Deactivate an active or self-deleted student and Reactivate either kind from the student page (`DeactivateStudentDialog.tsx`, actions in `students/actions.ts`, server in `student-accounts.ts`). Deactivate cancels future bookings, deletes sessions, freezes chat and revokes Stream tokens (a student with no Stream user counts as done); each action writes one `student_account_events` row. Reactivate sends the kind the page showed and returns `changed` when another staff member got there first.
- Students list: a Deactivated filter (`?deactivated=1`) lists both kinds with a badge; the default view, Mine and counts stay unchanged. The detail page shows a banner (deleted by the student, or deactivated by whom) and stays viewable, with only edit controls hidden (Record/Change, Remind, Add, Reschedule, Create plan, owner Change). Recording a past call's outcome stays.
- Validation: typecheck, lint (one existing warning), 1351 tests pass, `student-accounts.db.test.ts` 11/11 rolled back (lock order against a held mobile delete and a held 15.2 staff deactivation), build passes; security and edge-cases reviews closed; live loop on UAT Student 3 (1288). Not seen live: the button hiding on the Application, Stage tasks, Visa and Arrival cards (1288 has no checklist), and the `changed` error. Next: 16.3.

## 2026-12-08 — 16.1 Account deletion: deleted students hidden and refused (admin)

- Students list, Mine, attention, Inbox search, TOPIK rows and every count leave out students with `"deactivatedAt"` set; the detail page still opens. About 20 staff writes refuse `STUDENT_DEACTIVATED` ("This student's account is closed.", `errors.studentDeactivated`) after their journey lock, through `student-active.ts` (journeys `FOR UPDATE` then users, retried once on deadlock). Recording a past booking's outcome stays allowed and saves only the outcome. Staff chat open keeps a deleted student's channel frozen. Area 15 backstops: reactivate filters staff roles; create-staff never answers `staffDeactivated` for a student email.
- Validation: typecheck, lint (one existing warning), 1330 tests pass, `student-deactivated.db.test.ts` 13/13 rolled back, build passes; security and edge-cases reviews closed. Stream: no role may post in a frozen channel. Next: 16.2.

## 2026-12-08 — 08.4 Review Legalized papers as they arrive (admin)

- Legalized stages only: decide and reopen take the shared stage rule (`src/shared/evidence/stage-status.ts`, byte-identical copy of meetta-v3); one outcome function for 08.3 and Legalized (`evidence-review-papers.ts`, decision rules in `evidence-review-paper-decision.ts`); reopen of a paper in an open attempt → `PAPER_CHECKING`; a stage that unlocks takes the stage rule and completes on through if all approved (`settleStep`); carry-over takes the stage rule and keeps a stage behind an uncompleted one locked (`plan-confirmation.ts`); `pickStage` by open attempt; Documents to review counts any open attempt on a Legalized stage (prefix constant).
- Review page: rail lists every paper (Checking, Fix needed, To do "Not sent yet", Approved "v{n} · OK"), header "<stage> · stage n of 4 · v{n}", Compare uses each paper's versions; `PAPER_CHECKING` notice (en/my).
- Validation: typecheck, lint, tests 1294 pass; `npm run build` passed; rolled-back papers DB test 9/9 on test student 1286 (13 as the other student); UAT passed 2026-12-08.
- Follow-up: the Legalized stage chip reads "Not sent" while some papers are Checking.

## 2026-12-08 — Area 10 small fix: turn pill on staff steps

- The student page's stage card shows Meetta's turn on a current task whose open steps are all staff's or the school's (application sent, the school's result, the certificate), from the new `actor` field on checklist steps (`task_steps.actor`, read in `student-checklist.ts`; rule `staffTurn` in `stage-task-subtitle.ts`, unit-tested).
- Decided (user, 2026-12-08): the Myanmar admin keeps English dates. Chrome has no Burmese date data, so every `my-MM` formatter falls back to English app-wide; no own formatter.
- Validation: typecheck, lint, tests (1297 pass, 0 fail), build. Not seen live: no test student has a staff-only open task right now.

## 2026-12-07 — 12 Arrival, study & career retro

- Keep: a rolled-back dry run before every SQL apply; the agent UAT before the user's check, on a reset test student; commits that stage only the area's own hunks in shared files (history, locales).
- Slowed us: another area's freeze forced a rollback and re-apply of ux's mobile work; the arrival upload steps had no `formats`/`maxFileBytes`, so 12.1b SQL and an unplanned template-editor fix were needed (rev 8 still waits). Change: `docs/grill-checklist.md` (Template content) now checks each step's live config on the master and the checklist copies.
- iOS walkthrough skipped: the simulator was signed in to another account. Change: `/build-feature` phase 5 has the lead screenshot the simulator and name the account to switch to before handing over.
- Team shape kept (backend per repo, ux, ui, security, edge-cases, uat).

## 2026-12-07 — 12 Arrival card: UAT passed

- Agent UAT on student 13 (admin + Expo web): 10/10 pass. Staff and student flight details both ways, STALE on a save from an older view, View ticket/contract/ARC read-only, ARC due date matches mobile, en/my, light/dark.
- UAT fixes: the Flight details badge says "Saved" only when the latest itinerary has a field (a blank `{}` row keeps the waiting badge); `arrival-case.ts` shows a step's latest attempt only when the step is submitted or completed, so a reset step shows no old file. Tests added for both.
- Not checked by hand: the admin card in English dark mode on desktop (the user skipped the manual walkthrough). Next: area 12 retro.

## 2026-12-07 — 10 University application retro

- User iOS walkthrough of student 13 passed (view-only; student 13 belongs to area 12), so area 10 is accepted.
- Keep: one backend per repo; the live loop on the UAT student doubles as the UAT (it caught the failed-upload lock, the "Not sent yet" subtitle and the check-count copy).
- Changed: the grill checklist asks how UAT tests each time-gated action and what a failed upload blocks in each form. Team size unchanged.
- Slowest: real students read during testing (fixed by naming allowed ids in every brief), R2 CORS and the 8081 Metro going away, the time-gated practice Complete (untested live), student 13 passing between areas mid-test.
- Open small fixes: the turn pill reads "Student" on staff-recorded tasks; some dates show in English in the Myanmar admin. Handed over: fix-chip carry into the fix dialog (area 09, student 1240); three info child steps left `current` under the completed application task (area 11).

## 2026-12-07 — 12.1 Arrival card

- Student page shows an Arrival card once the visa is Issued (rows: Flight ticket, Flight details, Before you fly, Arrived, Dorm + school, ARC), read from `GET /api/students/[id]/arrival` (`studentKeys.arrival`). View opens the ticket, contract and ARC read-only (registry `arrival-ticket`/`arrival-contract`/`arrival-arc`, `decide: false`). Staff add or change flight details through `recordStepOutcome` (`arrival_itinerary`, the only `GENERIC_SHARED` kind; `STALE`, `STEP_NOT_OPEN`; save sends `studentId`). ARC due from `src/shared/arrival/dates.ts`, parity-tested against meetta-v3.
- Validation: typecheck, lint, tests; `arrival-case.db.test.ts` 2/2 rolled back on 1111 (staff note, `LOCKED_AFTER_ARRIVAL` after an itinerary row); signed-in check on student 13 (desktop + 375 px, light + dark, en + my). Next: 12.2 (mobile only).

## 2026-11-27 — Docs baseline

- Created `docs/features/01`–`06` (proposed drafts), `docs/design-system.md`, and this log. No code changed.
- The app is fully mock: zustand store persisted to `localStorage` (`students-store.ts`, `universities-store.ts`) plus `mocks/` fixtures; mock login in `src/common/auth/mock-auth.ts`. No server code, database client, env, or route guard.
- Validation: docs checked against the code and `meetta-v3/prisma`. No tests run.
- Next: feature 01 admin foundation + staff login (grill first).

## 2026-11-30 — 01.1 Admin sign-in and server layer

- Real server layer: zod-validated env, Prisma client on the shared Neon DB (Neon adapter, one client per dev process), Better Auth email/password with sign-up disabled, `meetta-admin` cookie prefix, and a session-create hook that refuses non-staff users. `requireStaff()` / `requireSuperAdmin()` re-read the role on every call and run in the workspace layout, every workspace page, and every server layout; a test fails if one is missing. `src/proxy.ts` redirects signed-out requests to `/login?next=…`.
- Works: sign-in with one generic error (separate messages for rate limit and network/server failures), return to the requested page (off-site `next` values go to `/`), real name and role in the profile menu, sign-out that clears the query cache, and `npm run staff:create` for the first super admin and password recovery (rerun resets the password and ends sessions; student emails refused). Root 404/error pages render without the shell; workspace 404/error keep it. `npm run db:pull` = `prisma db pull` + a fix for three misread composite relations.
- Mocks removed: `mock-auth.ts`, demo credential buttons, forgot-password button, root `loading.tsx`. The Inbox "Mine" chip is hidden until the inbox feature. Everything else still runs on the zustand mock store.
- Validation: typecheck, lint, 51 tests (`npm test`), build. Security and edge-case reviews closed 2 blocking findings (open redirect through `next`; pages rendering without the guard on client navigation) and the non-blocking ones. UAT passed with the owner's super admin account.
- Next: 01.2 Staff list at `/staff`. Before hosting: trusted client-IP header and database rate-limit storage (see ROADMAP reminders).

## 2026-11-30 — 01.2 Staff list

- `/staff` (super admins only; admins go to `/`) lists every super admin and admin from Neon via `listStaff()`: super admins first, then by name, with a "You" badge, role badge and added date (Asia/Yangon). Only id, name, email, role and date reach the client. A "Staff" sidebar item shows for super admins.
- The guard test now requires `requireSuperAdmin` on every page under `staff/`.
- Validation: typecheck, lint, 54 tests, build. Security and edge-case reviews: no blocking findings; fixed a time-zone hydration mismatch, a sidebar flash while loading, and the guard-test gap. Signed-in checks are part of the area 01 UAT.
- Next: 01.3 Add staff.

## 2026-11-30 — 01.3 Add staff

- "Add admin" on `/staff` opens a dialog (name, email, password, role). The `createStaff` Server Action runs `requireSuperAdmin()` first, re-validates with the shared rules in `src/lib/staff-schemas.ts`, creates the account, revalidates `/staff`, and returns `staffExists` / `emailUnavailable` / `invalid` instead of throwing. A database duplicate-email race maps to `staffExists`. Each successful create logs `staff.create actor=… target=… role=…` (audit table deferred to feature 15).
- Validation: typecheck, lint, 67 tests, build. Reviews: no blocking findings; added the audit log line, moved shared field rules out of the feature folder, matched sibling dialog styling, and fixed a stale pending guard. Signed-in checks are part of the area 01 UAT.
- Next: 01.4 Change own password.

## 2026-11-30 — 17 Catalog management steps rewritten (docs only)

- From the area 14 grill: 17.1 read-only catalog, 17.2 route matching settings editor with preview, zero-routes warning, and MMK rate, 17.3 university and program editing. The one-time seed moved to mobile 14.1.
- `02-students.md` step 02.2 now includes saved universities (university + route). No code changed.
- Docs approved by the user. Next: 17 follows mobile 14.

## 2026-11-30 — 01.4 Change own password

- `/settings` is My account (name, email, role) with a Change password dialog (current, new, confirm). The server requires a staff session, the current password, `revokeOtherSessions: true`, and the shared password rules; the caller keeps a fresh session and other devices are signed out. Each change logs `staff.password_change actor=…`. The Better Auth handler now serves only email sign-in, sign-out, get-session and change-password; everything else is 404. `PlaceholderPage` is removed.
- Validation: typecheck, lint, 72 tests, build. Reviews: no blocking findings; added the forced session revocation and the endpoint allowlist, cleared the cache on a revoked session, and removed unused copy. Signed-in checks are part of the area 01 UAT.
- Next: 01.5 Super admin resets a staff password.

## 2026-11-30 — 01.5 Super admin resets a staff password

- Each Staff row except your own has Reset password; your own row opens Change password. The `resetStaffPassword` Server Action runs `requireSuperAdmin()` first, refuses your own ID (`self`) and non-staff or unknown targets (`notFound`), replaces the hash, ends all of the target's sessions (the actor's stay), and logs `staff.password_reset actor=… target=…`. A shared `FormField` now renders the fields of all three staff dialogs. Unused copy keys removed.
- Validation: typecheck, lint, 79 tests, build. Security found nothing; edge-case fixes: user ID upper bound, safe name interpolation, toast plus refresh when the target no longer exists. Signed-in checks are part of the area 01 UAT.
- Area 01 is built; next: area 01 UAT, then the retro.

## 2026-11-30 — Table headers, toasts and dialogs restyle (small fix)

- Shared components only, no behaviour change. `table.tsx`: smaller tracked header labels (`text-xs`, `h-11`), body-row hover. `dialog.tsx`: `DialogTitle`/`DialogDescription` carry the default type styles, new `DialogFooter` (tinted action band), open/close fade + zoom, blurred overlay, larger close button with focus ring; `ConfirmDialog` reuses the same overlay, panel and footer. Toasts: sonner now follows the app theme and is styled from tokens in `globals.css` (card surface, coloured icon per type, red border on errors, close button inside the toast); new `--success` token.
- Call sites: dialog title/description class repeats removed and `DialogFooter` used in the inbox, university, plan, student action and review-fix dialogs. The staff and settings dialogs were left untouched because another session was editing them; they get the shared styles but not the footer band yet.
- Validation: typecheck, lint, 79 tests, build. Not checked in a browser (no staff session available).

## 2026-11-30 — Area 01 Admin foundation: UAT and retro

- UAT changes: the staff page moved to `/staffs` ("Staffs"); every staff member can view the list (admins read-only); Add admin and Reset stay super-admin only; super admin passwords can't be reset from the app (`protected`, checked inside the reset transaction; the `staff:create` CLI is the recovery path); the table paginates with the shared `Pagination`.
- Works: real staff sign-in and sign-out, Staffs list, Add admin, My account with Change password, Reset password, audit log lines for create/reset/change. All admin mocks for auth and Settings are gone.
- Validation: typecheck, lint, 80 tests, build; security and edge-case reviews on every step; owner UAT passed.
- Retro: keep the area-wide grill, back-to-back steps, one UAT per area, and per-step security review. The grill now always asks list screens about per-role access, route and label, pagination/search/filters, and protected rows. ux owns new screens end to end; ui owns shared components and reviews visuals.
- Next: area 02 Students.

## 2026-11-30 — Staffs list on TanStack Query with a table skeleton

- `AGENTS.md` "Data fetching" now sets the admin caching rules: server data through TanStack Query with one key factory per area, `staleTime: Infinity` so page switches reuse the cache, no server prefetch, refetch only when empty, after a write invalidates, or on reload; skeletons render the real table with visible column titles.
- Staffs: `GET /api/staff` (staff only, 401 JSON otherwise, no-store), `staffKeys` + `useStaffList`, Add/Reset invalidate the list, shared `TableSkeleton`. The proxy answers signed-out `/api/*` with 401 JSON instead of a redirect.
- Validation: typecheck, lint, 99 tests, build. Not yet checked signed in in a browser.

## 2026-11-30 — 17.1 Catalog read-only

- Universities now show the real catalog from the shared database. `/universities` (search by name, Korean name or city; chips All / Needs check / No fields), `/universities/[universityId]` (facts and a programs table: route, degree, departments, fields, TOPIK, bank proof with the route's regional amount as fallback, deadline, confirmed / needs check, last checked, source, note), and a Routes tab `/universities/routes` (per-route counts; inactive or empty routes flagged as hidden on mobile). View only for every staff member; no edit controls.
- Server: `src/lib/server/catalog.ts` (three read-only queries, strict zod parsing, dates kept as stored), guarded GET handlers under `src/app/api/universities/` (`catalog-routes.ts`: 401 for non-staff, 404 for bad ids, `no-store`). Client: `queries.ts` (`universityKeys`, `staleTime: Infinity`), guard-only pages, `TableSkeleton` loading, no route-level `loading.tsx`. `prisma/schema.prisma` re-pulled (area 14 columns; no schema change).
- Mocks removed: `mocks/university-data.ts`, `stores/universities-store.ts`, `university-record.ts`, `UniversityDialogs.tsx`, `UniversityStatus.tsx`, and their dictionary keys.
- Validation: typecheck, lint, tests (catalog, routes and date-format tests included), build. Security: nothing found (two passes). Edge cases: one blocking date-format bug fixed, plus small fixes. Signed-out redirects checked with curl; signed-in screens were not checked in a browser (agents had no staff login) and move to the area 17 UAT.
- Next: 17.2 Route matching settings.

## 2026-11-30 — Mock screens: page shell first, region skeletons

- Students list, student detail, plan, document review and Inbox no longer replace the whole page with a skeleton while the mock store rehydrates: the shell (header, titles, filters, buttons) renders at once and only data regions show skeletons (students table via `TableSkeleton` with real column titles; shared `RegionSkeleton`). `notFound()` still waits for hydration.
- Validation: typecheck, lint, 99 tests, build. Not checked in a browser.

## 2026-11-30 — Tables: one page per request, rows per page, flush cards

- `AGENTS.md`: tables page on the server (`?page=&pageSize=` → `{ rows, total, page, pageSize }`, sizes 5/10/25/100, default 10, page and size in the query key, previous page kept on screen); tables sit flush in their card; rows use the shared table styles.
- Shared `Pagination` gained a rows-per-page select (`PAGE_SIZES`, `DEFAULT_PAGE_SIZE`, required `pageSize` / `onPageSizeChange` / `totalRows`) and pads its own row; `TableSkeleton` draws up to 10 rows.
- Staffs: `GET /api/staff` pages on the server (400 for other sizes); Students list and documents page in the browser with the same control; all three tables are flush.
- Validation: lint, staff tests (8), typecheck clean outside the Universities files another session is editing; full build waits on that session. Not checked in a browser.

## 2026-11-30 — 17.2 Route matching settings

- Routes tab: route names open `/universities/routes/[routeId]`, a form for active, education levels, min TOPIK, boost goals and fields, min grades, sort order and tags (EN, MM, tone), with a live Preview of what a student would get with the unsaved form and coverage warnings (an education level left with zero routes; staff can still save). An MMK rate card with an Edit dialog sits above the table. All staff can edit; each save records the editor and time and logs one line (`shortcut:` until feature 15 adds an audit table).
- Server: `src/features/universities/actions.ts` (`saveRouteSettings` with a version check in one SQL statement, tags replaced atomically, `STALE_VERSION` / `INVALID` / `NOT_FOUND`; `previewRecommendations`; `saveCurrencyRate`), GET `/api/universities/routes/[routeId]` and `/api/universities/rate`. The matching code is a byte-identical copy of `meetta-v3/shared/matching/` in `src/shared/matching/`, checked by `src/lib/server/matching-sync.test.ts` and kept out of Prettier. `prisma/schema.prisma` re-pulled for `routes.version`, `updated_by`, `updated_at`.
- Also folded in from the user's table rules: default page size 5, skeleton on uncached pages with the exact row count, 1.8 s search debounce with a spinner in the search box.
- Validation: typecheck, lint, 138 tests, build. Security: nothing blocking (added the save log and a rate minimum). Edge cases: one blocking matching bug fixed (routes whose programs all miss the student stayed visible), plus small fixes (Myanmar-day timestamps, grade options per education, no-rate state). The save SQL ran against a throwaway local Postgres (stale save, unknown route, empty arrays, rollback) and was only planned on Neon; the first real save happens at UAT. Not checked in a browser.
- Next: 17.3 University and program editing.

## 2026-11-30 — Catalog table skeleton rows (small fix)

- Universities and Routes skeletons draw `rows={pageSize}` on every page, per the updated table rule; `skeletonRows` removed from `format.ts`. Validation: typecheck, lint, 138 tests, build.

## 2026-11-30 — 17.3 University and program editing

- Universities tab: "Add university" (duplicate names rejected case-insensitively). University page: Edit facts, Add program, per program Edit and Retire (confirm) or Restore, a Retired badge, "Last changed by" lines. The program dialog covers name, route, visa, degree, departments (free text, linked to `departments` by name), fields, TOPIK, KRW amounts, deadline, rounds, selection, source, note, confirmed and checked date (ticking confirmed fills today's Myanmar date). All staff edit; saves are version-checked single statements that record the editor and log one line.
- Server: `saveUniversity`, `saveProgram`, `retireProgram`, `restoreProgram` in `src/features/universities/actions.ts` (logic in `src/lib/server/catalog.ts`). Retired programs are left out of the list, route and preview counts but stay on the university page. New program ids are stable slugs; department and link ids follow the import's hash scheme. A department link used by a plan's assignment stays linked (`shortcut:` until 04). `prisma/schema.prisma` re-pulled.
- Validation: typecheck, lint, 159 tests, build. Security and edge cases: nothing blocking; fixes for client/server limits, a stale re-edit after our own save, retire-twice, and concurrent department creation. The real save SQL ran against a throwaway local Postgres for every case (stale, invalid writes nothing, link ids kept and matching the import, retire/restore, in-use departments). Not checked in a browser; covered by the area 17 UAT.
- Area 17 is built; next: the area UAT, then the retro.

## 2026-11-30 — Area 17 UAT fix: detail-page and preview loading

- University and route pages render their shell at once and show skeletons shaped like the loaded content (facts rows, programs `TableSkeleton` with real column titles, route form fields and preview card), with `aria-busy` and loading text. The route preview shows route-row skeletons on first load and keeps the last result dimmed with an "Updating preview" spinner while a new one loads. Validation: typecheck, lint, 159 tests, build; not checked in a browser.

## 2026-11-30 — Area 17 UAT fix: program dialog, department suggestions, select arrows

- New shared `src/components/ui/native-select.tsx` (native select with a lucide chevron, Input-matched look); every select in the admin uses it (catalog, Staffs, Students, Inbox, Pagination, the latter four handed over by the other lead for this change) and `selectClassName` is gone.
- The program dialog is wider with a fixed header and footer, sections (Program, Departments and fields, Requirements, Costs, Application, Check and source), ₩ prefixes and field toggle chips (`CheckboxGroup`, also used by route settings and the preview).
- Department rows use `DepartmentCombobox`: suggestions from `GET /api/universities/departments` as staff type (case-insensitive, up to 8, matches in bold, rows already chosen excluded), keyboard support, and "Add … as new".
- Validation: typecheck, lint, 164 tests, build. Not checked in a browser; the user checks it in the UAT.

## 2026-11-30 — Area 17 UAT: university page layout, Routes in the sidebar

- University page follows the user's layout (`meetta/image.png`): header with a verified badge and Edit; Programs (name, route · visa, visa · length, seats, student count, actions menu, details disclosure), Intake (empty until 17.4), Requirements (TOPIK, bank proof with ≈ MMK, application fee from the programs; documents and legalization in 17.4); side column Students (students who saved the university: name and route only), Contacts (empty until 17.4) and History (last change until 17.4). The detail API adds `length`, `seats`, `studentCount`, `verified` and `students`.
- Routes is its own sidebar item at `/routes` (settings at `/routes/[routeId]`); the Universities | Routes tabs are gone. The page moves landed in acdb1f6 (picked up by another session's commit); links, sidebar and copy land here.
- Step 17.4 (university page data: intake dates, documents, legalization, contacts, guideline link, history) added to the roadmap.
- Validation: typecheck, lint, 169 tests, build; security approved the students data and the `/routes` guards. Not checked in a browser (the UAT login values in `.env.local` are empty).

## 2026-11-30 — Catalog table state in the URL (UAT)

- Universities and Routes keep page, page size, search text and filter in the URL (`?page=&pageSize=&q=&filter=`, parsed with the list API schemas, defaults omitted, `router.replace`), so Back after opening a university restores the list. New `src/features/universities/table-params.ts` + test. Validation: typecheck, lint, 172 tests, build; not checked in a browser.

## 2026-11-30 — Area 17 UAT and retro (17.1–17.3)

- UAT passed after fixes: detail and preview skeletons, a shared `NativeSelect`, the program dialog redesign (three rounds), department suggestions, the university page in the user's layout, Routes at `/routes`, and table state in the URL. Step 17.4 (university page data) was added from the layout.
- Retro lessons: grills ask only what needs the user, one at a time, and always get a screenshot or description of each screen before building, a search-with-suggestions input for anything that adds data, and a worked example for every rule change. ui and ux sign in with agent-browser and test after building, before review (the `UAT_*` logins must be filled; the build stops if they're empty). Each step gets a fresh team. Commit only your own paths and never format files you don't own.
- Applied to `.claude/commands/build-feature.md`, `.claude/agents/ui.md`, `.claude/agents/ux.md`, the workspace `AGENTS.md` (Git), `ROADMAP.md` reminders and the 17.4 doc.

## 2026-11-30 — 17.4 University page data

- One Edit button opens one compact university dialog (University, Intake, Requirements, Contacts with an office-only hint, Guideline link). The university page shows the intake ("<label> intake", the application window with a "by <date>" chip, five notes), documents and legalization, internal contacts, an "Open guideline PDF" button for https links, and a History card: newest first, 10 per page with "Show more", "field: before → after" in the dialog's order, Created / Retired / Restored, program names on program rows.
- Server: `saveUniversity` takes the 14 page fields (one `PAGE_FIELDS` table drives the schemas and SQL); every university and program save, retire and restore writes one `university_histories` row (`before` NULL on create, explicit column lists, `changed_by` from the session) in the same statement; `GET /api/universities/[id]/history?page=`; history code in `src/lib/server/catalog-history.ts`, Postgres error helpers in `pg-errors.ts`. `prisma/schema.prisma` re-pulled.
- Also: Save stays disabled until a dialog has changes (no empty history rows); the date picker shows "1 Nov 2026" app-wide; the Universities search label no longer includes the spinner text.
- Validation: typecheck, lint, 201 tests, build. Security approved (https-only link, text-only history rendering). Edge cases: blocking https mismatch between zod and the CHECK fixed; the real save SQL ran against a throwaway local Postgres (9 groups) and real university and program history rows exist on Ajou Motor College from the agents' signed-in tests. ui and ux tested signed in with agent-browser in both languages and themes before review.
- Open: the dialog still lists the 14 fields itself (not from `PAGE_FIELDS`); "Show more" across two real pages is untested (no university has 11 rows yet).

## 2026-11-30 — University dialog uses PAGE_FIELDS (small fix, 17.4 retro)

- `UniversityDialog.tsx` builds its 14 page fields' rules, defaults and save mapping from the server's `PAGE_FIELDS` (`pageFieldMap`), so limits can't drift from the server again (the cause of the 17.4 https bug). Net 35 lines fewer. The https rule and its message stay in the form (the server's schema isn't exported). Validation: typecheck, lint, 201 tests, build; tested signed in on Ajou Motor College (values put back).
- Area 17 retro (17.4): security reviews SQL during the grill; one rule source per validation rule; backend posts response shapes first; one editor per file; screenshots on real data only; agents test on one named record and put values back. Applied to the build command and the ui and ux definitions.

## 2026-12-01 — 18.1 Task templates: list and read-only detail

- New "Task templates" sidebar item. `/task-templates` lists the master (v1 · 11 tasks · 46 steps · 51 papers · published 27 Nov 2026); drill-down tables: master → Tasks table (stage, task, who, completion, steps, applies to) → task page with a Steps table (sub-steps numbered 1.1 and indented, kind icons, paper counts) → step page with a Papers table (group, requirement, front/back slots, minimum files). "Applies to" shows each step's or paper's applicability (route, visa, university · program; "All students" when empty; "Not found" for missing ids); a task's combines its top-level steps, as the mobile `selectTemplates` does. Content follows the admin language with English fallback; `{{level}}`-style placeholders show as chips (`TemplateText`).
- Server: read-only readers in `src/lib/server/task-templates.ts`, guarded GET routes under `src/app/api/task-templates/**`; a shared `src/lib/server/staff-json.ts` (401 first, 404 on null, no-store) now also serves the catalog routes. No schema change.
- Validation: typecheck, lint, 215 tests, build. Security approved. Edge cases: one blocking fix (task and step pages stuck on skeletons when the API failed; errors now reach the error page and Retry refetches) plus small fixes; the final re-check of the fixes was still running at commit time (user asked to commit). ui and ux tested every page signed in on real data, in both languages and themes, at 1440 and 390.
- Decided at the 18.1 grill: the master is copied into a student's tasks at plan confirmation, only the matching parts, by the admin backend called from the Expo server with `ADMIN_CONFIRMATION_TOKEN` — built in area 05.
- Next: 18.2 edit wording and papers in a draft (needs a draft-storage schema decision).

## 2026-12-01 — 18.2 Task templates: new layout, draft, text editing

- The master page follows the aligned plan: a Stage list → Items table → Sub-items table, selection in the URL (`?stage=&item=`, Back works), items without sub-items open their dialog; a pencil beside every title (hover, focus, always on touch) opens the one text editor, owned by `MasterTemplateView`. `NodeDialog` shows details and papers; `TextEditDialog` edits title, description and guidance in English and Myanmar side by side. 18.1's task and step pages redirect into the layout; their views, API routes, readers and schemas are removed.
- Draft: `startDraft` (copies the latest published tree, idempotent, says when it joined an existing draft), `discardDraft`, `saveText` (version-checked single statements on `task_template_revisions`, versions drawn from the table's sequence so a discarded draft's clients can never write into a new one; editor from the session; codes `STALE_VERSION` / `INVALID` / `NOT_FOUND` / `NO_DRAFT`). A strict `templateTreeSchema` validates the whole tree on every save; placeholders (`{{name}}` only) must be kept per language, an empty Myanmar falls back to English. The Draft card shows "Draft · edited by <name> on <date>"; the list shows a Draft badge from the summary.
- Validation: typecheck, lint, 244 tests, build. Security approved. Edge cases: three blocking fixes (Back, empty Myanmar rejected, rows stuck after a draft vanished mid-edit) and small fixes, re-verified with two signed-in sessions; no draft left on Neon, live master still revision 1. The writer SQL was checked by hand against PGlite and exercised live by the agents.
- Open: `getTemplatePage` returns a 500 if a stored tree were ever corrupt (low).
- Next: 18.3 add, delete and reorder.

## 2026-12-01 — Area 13 split and chat grill (docs only)

- `13-inbox-dashboard-catalog.md` split into `13-inbox.md`, `19-notifications.md` (staff bell) and `20-dashboard-metrics.md`; `AGENTS.md` table and the doc 10 link updated. Chat decisions live in `meetta-v3/docs/features/13-chat.md` (13.1).
- New rule in `docs/design-system.md`: every new or changed admin screen works at phone width (375 px); the Inbox gets its phone layout in 13.1. No code changed.

## 2026-12-01 — 18.3 Task templates: add, delete, reorder; papers; inline sub-items

- Structure editing in the draft: Add item per stage (five kinds; in Documents a new task with its first step, elsewhere a new step), Add sub-item, Move up/down within siblings (swaps two order values), Delete with its children (confirm). Papers on upload steps: add, edit (title en/my, group, requirement, front/back slots, minimum files, fresh-issue and reuse-evidence flags), move, delete (`PaperDialog`). All 11 current tasks, 46 steps and the 5 visa papers the app branches on are protected (`PROTECTED_KEYS`): no delete, no new sub-items, key/kind/completion fixed. Keys are unique slugs ≤ 100 characters. Size caps (40 tasks, 400 steps, 1000 papers, 800 KB). Codes `PROTECTED`, `TOO_LARGE`, `REFERENCED`, `LAST_ITEM` with their own messages (`draftErrorMessage`).
- Page (user requests): sub-items expand inline under their item (`?item=` = expanded, Back works); every row menu has Open details; a UX pass (stage cards with counts and empty states, live vs draft note, sticky actions, word-wrapping titles at 768–1280); the pencil icon now shows (a 32 px button kept `px-4`). A stale screen never joins someone else's draft blind. The pure tree edits live in `src/lib/server/task-template-edits.ts`; `StageItems.tsx` holds the rows.
- Validation: typecheck, lint, 270 tests, build. Security approved (protection holds against crafted Server Action calls). Edge cases: two blocking fixes (narrow-layout table collapse; over-long generated keys) and small fixes, re-verified with two signed-in sessions; no draft left on Neon. Not browser-verified after the last fix: deleting down to one sub-item no longer pops the item dialog (UAT).
- Next: 18.4 Applies to.

## 2026-12-01 — 18.4 Task templates: Applies to

- "Where is it used" on items (row menu, item dialog, Add item) and papers (paper dialog): conditions of route, visa, university and program, picked from the live catalog with search suggestions (`AppliesPicker`; only active routes, visas and non-retired programs suggested). Rule: all parts of a condition must match, any condition is enough, empty = all students, papers only narrow their item, a university covers all its programs including future ones. Stored in the existing `applicability` field with a new `universityId`; a Documents item writes onto every top-level step, sub-items copy their item. Saves check every id against the catalog (missing, inactive or retired → INVALID); papers save fields and conditions in one call.
- `selectForPlan` (client-safe `select.ts`), the function area 05 will use to copy, is tested on the user's worked example. Warnings on the page: a paper that can never show, and inactive, retired or missing references. A "Show for a sample plan" preview (route and visa, optional program; flags a program that doesn't fit). Catalog options and preview are staff-only GET routes; the Applies-to server code lives in `task-template-applies.ts`.
- Validation: typecheck, lint, 298 tests, build. Security approved. Edge cases: two blocking fixes (Enter in a picker field saved a wider scope; the two-call paper save) and small fixes, re-verified signed in on real catalog ids. Not testable live: invalid-condition errors (no inactive or retired catalog entries exist).
- For 18.5 (user's call): Publish refuses a draft where a locked item, locked paper or depended-on step does not apply to all students.
- Next: 18.5 Publish and history.

## 2026-12-01 — 17.5 Bulk university upload and export

- Universities page: "Upload universities" opens a three-stage dialog (File, Match columns, Preview) for staff's own csv, xlsx or json files (2 MB, 1,000 non-blank rows, 100 columns; raised from 500 after review, user's call). Headers are pre-guessed and the mapping is remembered per browser; rows of the same program merge their departments and fields; lists split on new line or `;`. Blocking errors (existing university name in any case, duplicate program or department rows, conflicting facts, unknown route/visa/field with a hint, invalid values) keep Upload disabled; new departments are warnings. The write is all or nothing in 8 set-based statements, insert-only, with one Created history row per university and program; programs start as Needs check. "Export" downloads the whole catalog in the same shape (csv with BOM and a formula prefix the reader strips again, xlsx, json). Example files come from the same column list (`import/columns.ts`).
- Library: ExcelJS from npm (user's call; the SheetJS tarball is blocked by npm `allow-remote`). csv/xlsx parse in a child process (128 MB heap, 10 s kill, no secrets in env, at most 2 at once → `BUSY`); `serverExternalPackages: ["exceljs"]`; Server Action body limit 3 MB. Search on the list moved to the filter row so the new buttons fit.
- Validation: typecheck, lint, 391 tests, build. Security: one blocking finding (small files could exhaust server memory) fixed and verified. Edge cases: four blocking (silent row loss on blank lines, a 500-row write timing out, export prefix not round-tripping, list splitting breaking real names) fixed and verified; the new writer was run on PGlite against the live schema shape. Nothing written to Neon by agents.
- Open: the final Upload has not been clicked against Neon (no delete); first real upload at UAT. `shortcut:` a department or program id created by another save mid-upload fails the upload (retry by hand). Preview and upload are not tied to a file hash. `next` 16.3.0 has pre-existing npm audit advisories (separate task).
- Next: area 17 UAT, then retro.

## 2026-12-01 — 18.5 Task templates: publish and history

- Publish on the Draft card opens `PublishDialog`: problems first (`ProblemList`, each with Open when the item is on the page; Publish disabled while any exist), then `ChangeSummary` (added / changed / removed items, sub-items and papers; a pure reorder shows one line), then a confirm. `publishDraft({ version })` runs in one transaction under the template advisory lock: master `WHERE revision = <last checked>`, draft `WHERE revision IS NULL AND version = v`, then the three live template tables are replaced from the published tree. Results are codes only (`PUBLISH_BLOCKED`, `STALE_VERSION`, `NO_DRAFT`, `INVALID`); a lost race or vanished draft closes the dialog with a toast.
- History card lists revisions (v1 "seeded", publisher name, date, change count). `?revision=N` shows the same page read-only with "Start a draft from this revision"; `startDraft({ fromRevision, replace, version })` asks before replacing an existing draft (`DRAFT_EXISTS`). New routes: `master/publish-check`, `history`, `history/[revision]` (staff check first, no-store).
- New keys skip every key used in any published revision. One validation (`publishProblems` in `publish.ts`) serves the dialog and the server. Rules in decision #10 of `18-task-templates.md`.
- Validation: typecheck, lint, 324 tests and build on a clean copy of 18.5 (the working tree also holds another session's in-progress universities import). Publish SQL was exercised by hand on in-memory PGlite with copies of the live rows: clean publish, blocked draft, mid-transaction failure, stale version, discarded draft, restore revision 1, two publishes of one draft. No committed PGlite test (it would need a new dependency). Neon untouched: live revision 1, no draft left.
- Security: no blockers; fixed the revision guard, Postgres errors mapped to codes, route param read after the staff check. Edge cases: fixed the list page staying stale after publish or discard (`refetchOnMount`), phantom lines in the change summary, dialog recovery when the draft is gone, paper titles looked up within their own step, one scroll area.
- Open: the first real publish (on Neon, over the WebSocket transaction) happens in the user's UAT. History loads every published tree (`shortcut:` note, revisit past ~50 revisions). New Myanmar text (problems, changes, publish, history) needs native review. Task-level changes outside Documents don't appear in the change summary.
- Next: area 18 UAT, then retro.

## 2026-12-01 — Template source references point at revision-1.json (docs and comments)

- meetta-v3 deleted `server/task-templates/` and seeds from `prisma/task-templates/revision-1.json`. Comments in `tree-schema.ts` and `task-template-edits.ts`, and docs 05, 06, 07, 08, 09, 11 and 18 now name revision 1 / the JSON (05 names `selectForPlan` as the selection rule). `10-university-application-review.md` still names the old path (another session has it open). No behavior change.

## 2026-12-01 — Area 18 UAT: Myanmar optional, English required

- Publish no longer blocks on missing Myanmar: `MISSING_MYANMAR` is removed from `publishProblems`, the problem codes, `describeProblem` and both dictionaries. English stays required for every title, description, guidance line and paper title (`tree-schema.ts`); an empty Myanmar shows English in the admin, and the app must do the same (decision #11, `06-checklist-process-view.md`).
- Validation: lint, 369 tests. Not rechecked in the browser (UAT step 5).

## 2026-12-01 — Area 18 Task templates: UAT and retro

- UAT passed, including the first real publish on Neon. One UAT change: English required, Myanmar optional with English fallback (`MISSING_MYANMAR` removed).
- Keep: agent-browser self-tests before review, edge-cases and security on every step, risky writes proven on a throwaway local database with the user doing the first real one.
- Lessons, applied to `meetta/AGENTS.md` and `/build-feature`: parallel lead sessions each use their own worktree and branch (shared checkouts caused index races, a lost staged rename and a build blocked by another session's unfinished files); grills settle an editing area's whole screen hierarchy and its required fields and languages before step 1 (18.1 was re-cut, and Myanmar-required was a lead's call reversed at UAT); teammate reports list the files they wrote and the lead checks `git status` (the 18.5 backend agent stopped twice without code).
- Open: native review of the new Myanmar text (ROADMAP reminder); `MasterTemplateView.tsx` is 872 lines (thermonuclear review, not split).

## 2026-12-01 — Master task template page UI pass (small fix)

- `/task-templates/master`: Draft badge sits beside the title; the revision badge and live-revision banner are gone. Edit (no draft) or Discard/Publish with "edited by" (draft) sit in the header's top-right; the Draft card is removed.
- Side column is narrower (18rem) with compact cards and sticky from 2xl; the Stages card is sticky from xl. History shows the last 4 revisions with a "View all" dialog.
- Table: Applies-to column removed (still in the item dialog and "Where is it used…"). The chevron expands sub-items; the title always opens the dialog; titles line up whether or not a row has a chevron.
- Unused strings removed (`revisionBadge`, `liveBanner`, `draftCard.title/none`); added `master.history.viewAll` in en and my.
- Validation: typecheck, lint, 391 tests, build; checked in the browser at 1600px.

## 2026-12-01 — Master task template page UI pass 2; collapsible sidebar (small fix)

- Items table uses a fixed layout, so expanding a row no longer shifts the columns. The Completion column is hidden (it's still in the dialog), sub-item rows are indented further, and the titles show a pointer cursor.
- History moved under Stages in a compact left column that stays in view from xl. The right column (Revision, sample plan) shows only for the live view. The draft banner is removed (`draftBanner` string dropped).
- `ConfirmDialog`'s confirm button is solid red-600 in both themes, because the dark theme's `--destructive` is a pale pink.
- App sidebar: a collapse button sits beside the logo. Collapsed, it shows icons only (active one tinted, counts as dots, labels as tooltips) and the profile avatar. The state lives in `app-shell-store`, so it isn't kept across reloads.
- Validation: typecheck, lint, 391 tests, build; checked in the browser at 1600px (column widths unchanged on expand).
- Follow-up: the Who column is replaced by Requirement (a Required/Optional badge). Stages and History use a compact list card (a small uppercase label, rows close to the edge). Sub-item rows are indented more (`ms-14`). Unused `columns.who`/`columns.completion` strings were dropped and `columns.requirement` was added in en and my.
- Follow-up: several items can stay expanded at once (`?item=a,b`). Expanding one no longer collapses the others, and Back still undoes each toggle.
- Follow-up: the item dialog has a kind-icon header with a Protected badge and a monospace key, a facts strip (Kind, Who, Completion, Requirement), Applies-to in a tinted row, guidance as a two-column checklist (`TemplateTextCard` is no longer a card), a paper count, and a dashed empty state. Stages are numbered journey steps with count pills, and History is a timeline (the live revision has a filled dot). New strings `dialog.facts.*` and `dialog.protectedBadge` were added in en and my.
- Follow-up: History lists every revision in a scrolling area (max 18rem). The "View all" dialog and its `history.viewAll` string are removed.

## 2026-12-01 — 03.4 Consultations page (read-only)

- New sidebar item **Consultations** at `/consultations` (all staff): a month calendar with a booking count per day (Monday-first, Yangon today marked; fully blocked days hatched, part-blocked days marked), and a right-side day sheet listing 09:00–20:00 with booking cards (student name, mode, status, meeting link). **Show cancelled** and **Refresh** in the header; month, day and the toggle live in the URL. Month and weekday names come from the dictionaries (browsers may lack Myanmar date data).
- Reads: `GET /api/consultations/month` and `/day` (`src/lib/server/consultations.ts`, staff check first, zod params with years 2000–2100, `no-store`). Yangon day boundaries in SQL; the month counts only grid hours, so it matches the day sheet; meeting links are returned only when `https://`. The day query refetches whenever a day opens because bookings come from the mobile app (everything else keeps `staleTime: Infinity`). Prisma re-pulled with `consultation_blocks`.
- Removed the Inbox mock call booking (`InboxCallSheet`, `isCallSlotTaken`, its store code and test). Old call messages saved in the browser still render.
- Validation: typecheck, lint, 398 tests, build. Security: no blockers. Edge cases: focus returns to the day cell when the sheet closes (was blocking), cancelled-only hours show "Open", the sheet keeps its date while closing, part-blocked marker on phones, Yangon helpers in `lib/yangon.ts`; all verified signed in. Built in a worktree, merged into `dev` (`8ff7448`), finished in the main checkout.
- Open: the part-blocked marker wasn't seen on screen (no blocks exist yet; 03.6).
- Next: 03.5 Staff actions and the dashboard tile.

## 2026-12-01 — 03.5 Staff actions and the dashboard tile

- On each open booking card in the day sheet: **Delayed** (scheduled only), **Complete** and **No-show** (enabled once the call has started, with a hint before; both confirm "can't be undone"), and for online bookings a **Meeting link** field (https only, Save/Clear). Completed cards show "Completed by <name> at <time>". After any result, ok or not, the card's queries refresh, so a stale sheet closes itself; focus returns to the opening button or moves to the card.
- Server Actions in `src/app/(workspace)/consultations/actions.ts` → `src/lib/server/consultation-actions.ts`: staff check first, strict zod, each one conditional `UPDATE … RETURNING`; repeats return the same booking; a 0-row update is re-read to pick the code (`NOT_FOUND`, `BOOKING_CLOSED`, `NOT_STARTED`, `NOT_ONLINE`, `INVALID`, `FORBIDDEN`). `completed_by` comes from the session. Links must start with `https://` (≤ 500). Every UPDATE was proven against Neon in a rolled-back transaction. Completing creates no plan, checklist or task rows.
- My Work: the "consultations" tile is real — today's open bookings in the Yangon 09:00–20:00 grid (`GET /api/consultations/today`), refetched after 60 s and on focus because bookings come from the mobile app — and links to `/consultations?day=<today>`. Mock tile entry removed.
- Validation: typecheck, lint, 406 tests, build; flows checked signed in (super admin) on test-student bookings that were all cancelled afterwards. Security: no blockers (link prefix tightened). Edge cases: two blocking fixes (tile staleness, stale card after a failed action) and smaller ones (focus, dialog title, link resync, aria-disabled hint, form split), re-verified.
- Open: the Complete confirm button is red because the shared `ConfirmDialog` has no variant (raise with its owner); only Complete records who and when (No-show and Delayed don't; needs a column later).
- Next: 03.6 Block times.

## 2026-12-01 — 03.6 Block times

- Staff block a **slot** (Block on an open hour), a **day** (Block day in the day sheet) or a **date range** (Block dates… above the calendar: from/to and an optional staff-only note ≤ 500). Blocked hours show a distinct hatched, dashed row with a lock (`BlockedSlot`): the full label ("Blocked", "Blocked: whole day", "Blocked: 12–18 Dec"), the note and **Unblock** on the first hour of a block, a compact row on the rest; bookings already in a blocked hour stay and show inside it. Fully blocked days are hatched on the calendar; part-blocked days get a lock marker (also on phones).
- Server Actions `createBlock`/`removeBlock` (`src/lib/server/consultation-blocks.ts`): staff check first, strict zod (slot hour 9–20, day, range ≤ 366 days, years 2000–2100, note trimmed), Yangon boundaries in SQL, a block that already ended is refused, CHECK violations → `INVALID`, unblock is a soft delete (`removed_at`, `removed_by`), repeats → `NOT_FOUND` (treated as done). One shared SQL fragment derives slot/day/range. A block never changes bookings; mobile availability hides blocked hours and booking one returns the plain `SLOT_UNAVAILABLE` (proven in a rolled-back transaction; mobile test `0f7ed12`).
- `ConfirmDialog` gained an optional `tone` (default destructive, so existing callers are unchanged): Complete and Unblock use the neutral tone, No-show stays red. A failed confirm returns focus to its button.
- Validation: typecheck, lint, 414 tests, build; flows checked signed in (super admin) with real blocks that were all unblocked afterwards. Security: no blockers.
- Accepted as is (edge cases): a newer block lying entirely inside an older one shows only after the older one is unblocked (the day sheet shows the oldest block per hour); a retry after a lost response, or a stale sheet, can create an overlapping duplicate block (staff unblock twice); a booking can land in an hour at the same moment it is blocked (Decision 4 allows existing bookings in blocks).
- Next: area 03 UAT, then the retro.

## 2026-12-01 — Area 03 Consultation booking: UAT and retro

- UAT passed (user). Area 03 is done: journey on onboarding save, demo login removed with a dev test-student session script, book and cancel on real data, admin Consultations page, staff actions with the real My Work tile, and block times.
- Keep: new SQL reviewed by security during the grill; every write rule proven on Neon in a rolled-back transaction before the commit; edge-cases re-verifies blocking fixes.
- Lessons, applied to `meetta/AGENTS.md` and `/build-feature`: read env files only through `node --env-file` (the database URL showed in teammates' tool output twice); put back every test row you create, also when stopped early, and one teammate per test login (shared test-student bookings collided and stopped teammates left completed and no-show rows); grills now settle how screens refresh when the other app writes their data, a worked example per record status, and dark mode plus dev tools lost with mocks; server-only steps use backend, security and edge-cases; only blocking fixes get a re-review; push `dev` after every commit, never `main` without a go-ahead. Mid-area the work moved from worktrees back to the main folders (user's call).
- Open: meetta-v3 has no git remote (its commits are local only); rotate the Neon password; Myanmar dates on a real device; cancel and no-show record no who and when.

## 2026-12-01 — 02.1 Students list on real data

- `/students` lists every `role = 'student'` user from the database (`GET /api/students`, `src/lib/server/students.ts`): staff check first, zod params (page, page size 5/10/25/100, `q` ≤ 100 with no control characters, `turn`), parameterized SQL with literal `%`/`_`/`\` search on name or email, the active journey and its owner joined, newest first; a page past the end returns the last page. Rows: name, email, Google photo (only `https://*.googleusercontent.com`), sign-up status ("Not signed up yet" for staff-created rows until claimed, else "Signed up <date>"), stage dots, next action, whose turn, next check, owner; missing values "—".
- Page: search debounced 1.8 s with the spinner only while a search is pending, NFC-normalized, pasted tabs become spaces; whose-turn pills; paging; state in the URL; no retries on 4xx; empty state replaces the table; live region announces the count. Header now "All students, newest first." Add student is off the list until 02.2; the Students sidebar count is gone (was a fake 24). Prisma re-pulled with SQL D's `createdById`/`claimedAt`.
- Validation: typecheck, lint, 422+ tests, build; signed-in self-test and screen review in English and Myanmar, light and dark, desktop and 375 px. Security: no blockers (photo allowlist; Better Auth `/update-user` to be closed on mobile in 02.2). Edge cases: two blockers fixed and re-verified (101-character search stuck on an error screen; a fake "24 on a route" header).
- Open: only 3 real students, all "No one" turn, so the Meetta/Student/Office filters and multi-page paging were exercised by tests only; the student detail stays mock (404 for real ids) until 02.3.
- Next: 02.2 Add student and claim on Google sign-in.

## 2026-12-01 — 02.2 Add student and claim on Google sign-in (admin)

- **Add student** is back on the Students list (and on My Work): name, Gmail typed twice, owner (search with suggestions from real staff), contact channel, next action, due date. `createStudent` (`src/lib/server/student-intake-actions.ts`) inserts the student row (`role 'student'`, email lowercased, `emailVerified false`, `createdById` from the session) and its active journey in one statement; the owner must be staff inside the same insert. An existing email returns `STUDENT_EXISTS` (with the student id and whether they signed up) or, for a staff email, `EMAIL_IN_USE`. Students not signed up yet get a pencil **Edit** for name and Gmail (`updateUnclaimedStudent`, re-checked unclaimed in the same statement, logged `student.unclaimed_updated`). Owner picker: `GET /api/staff-options`. The old intake form, duplicate-contact matching and `intakeOwners` are gone.
- Validation: typecheck, lint, tests, build; dialogs checked signed in, English and Myanmar, light and dark, 375 px. Security: no blockers. Edge cases: no blockers; non-blocking fixes applied (dashboard button, close before refetch, all errors in one pass, stale Enter in the owner picker, name-only edits don't need the Gmail again, "already added" copy).
- Test data: one real staff-created student kept, users.id 21 "UAT Added Student" (`@meetta.test`, unclaimed, no owner); 02 has no delete.
- Next: 02.3 Student detail.

## 2026-12-01 — 02.3 Student detail on real data

- `/students/<users.id>` shows the real student (`GET /api/students/[id]`, `src/lib/server/student-detail.ts`; strict id parsing, students only, 404 otherwise): header with photo or initials, sign-up badge, email and the 02.2 Edit pencil; journey progress; the now/next card; **onboarding answers** from the latest submission with admin labels in English and Myanmar ("—" when empty, unknown codes shown raw); **saved universities** with route names; case details (owner, whose turn, contact channel).
- **Set next action** writes for real (`setNextAction`): one conditional update on the student's active journey with its revision (a second tab gets "someone else changed this" and the page refreshes), an owner required for Meetta's turn and checked as staff inside the statement, past dates refused, an audit line with turn and owner. List and detail refetch after saves. Shared next-action fields with Add student.
- Hidden until their areas: documents, goals, history, messages, file requests, and the plan/review pages (which now return 404 for every id). The mock detail components and their dictionary keys are deleted.
- Validation: typecheck, lint, tests, build; checked signed in on all four students, English and Myanmar, light and dark, 375 px. Security: no blockers (audit line has turn/owner). Edge cases: one blocker fixed and re-verified (the list stayed stale after a save).
- Data: test student 21's next-action fields were set and put back (revision moved; it can't be reset).
- Next: 02.4 Real dashboard shell.

## 2026-12-01 — 02.4 Real dashboard shell

- My Work keeps its layout with only real numbers: **Consultations today** (03.5) and **No next action** — active journeys with no next action or an overdue next check (`GET /api/students/summary`, the same SQL as `/students?attention=1`, so the tile and the list always match; refreshed after 60 s and on focus). The tile opens the Students list with a removable "Needs a next action" chip. The action queue, waiting and app-activity panels show empty states until later areas add items. The header search goes to `/students?q=`. Mock tiles, dashboard mocks, the fake "Today 7" sidebar count and the mock Inbox badge are gone.
- Validation: typecheck, lint, tests, build; checked signed in, English and Myanmar, light and dark, 375 px. Security: no blockers.
- Area 02 is built; next: the area UAT, then the retro.

## 2026-12-02 — Area 02 Students: retro (UAT pending)

- Area 02 built (telent-os `632c237`, `e61822f`, `659239e`, `edf68cb`; meetta-v3 `37bb556`); the user runs the UAT next (`telent-os/docs/uat/02-students.md`). Retro held first at the user's request.
- Keep: security reviewing new rules and SQL during the grill (it found the implicit email-linking gap before any code); proving SQL on Neon in rolled-back transactions (found the Neon adapter's `P2010` unique-violation shape, which also affected bookings, a SQL typo, and the Yangon-midnight edge); re-reviewing blocking fixes only.
- Lessons, applied to `meetta/AGENTS.md` and `/build-feature`: work only in the existing repos (no worktrees, no copies — teammates had built from scratch copies); teammates reuse the running dev server and never start, stop or build, the lead runs one build before each commit, never `pkill` (teammates had killed two other sessions' servers and a build rewrote `.next` under running servers); screenshots and scripts only in the scratchpad; scripts never print env values or emails; grills settle how anything staff create is undone and which list each tile opens (the `attention` filter appeared mid-build; test student 21 is permanent); ui joins only for new screens or layout changes; security starts as soon as backend reports.

## 2026-12-02 — 04.1 Onboarding and consultation status; Record consultation

- The Students list and the student detail show **Onboarding** (an onboarding submission exists) and **Consultation** (a completed booking on the active journey) as done / not yet, computed in SQL — no new columns.
- **Record consultation** on the student detail (walk-ins): date and hour on the 09:00–20:00 grid (Yangon, not in the future) and office or online; one insert of a completed booking on the student's active journey (`completed_by` = session staff, students only). Refused when there is no journey, an open booking (the hint links to that day on the Consultations page), or a completed consultation already (final, as in 03); a repeat of the same time returns ok. It shows on the Consultations page like any completed booking and unlocks the plan (04.2). No note (nothing stores journey history yet).
- Validation: typecheck, lint, tests, build; checked signed in on the shared dev server (no copies), English and Myanmar, light and dark, 375 px. Security: no blockers (role filter added). Edge cases: no blockers; non-blocking fixes applied. Accepted: two identical submits at the same instant could still save twice (no unique index for completed bookings).
- The real record on test student 21 is left for the user's UAT.
- Next: 04.2 Plan form.

## 2026-12-02 — 04.2 Plan form on real data

- `/students/<id>/plan` (all staff; linked from the student detail) is the existing editor + phone preview on real data (`GET /api/students/[id]/plan`, `src/lib/server/student-plan.ts`). A new plan prefills route and program from the student's first saved university and the visa from the program when the catalog has one (none today). Staff pick route → program (searchable, filtered by route) → visa, and fill start, TOPIK target, why (one reason per line), up to 2 backup programs, switch-if and a note to the student. Unsent input stays in the browser per student with a restore note; the student never sees it. The preview (`PlanPreview`) shows the student's exact plan; their Confirm / Request buttons are shown inactive.
- **Send plan** (`sendPlan`): one statement on the student's active journey, needing a completed consultation, a non-retired program on an active route, active backups and an active visa; saves v1, then v2… while the plan is `sent` (version-guarded, `STALE_PLAN` keeps the typed input), refuses a plan the student has answered; stores label snapshots, ids, `sent_by`/`sent_at`, the latest completed booking and the backups in `plan_details`; never writes checklists or tasks. Proven on Neon in rolled-back transactions; no real plan was sent.
- Mock plans, `savePlan`, `createPlan`, `planIsReady` and the old preview's change dialog are deleted; Inbox no longer reads mock plans.
- Validation: typecheck, lint, tests, build; checked signed in on the shared dev server, English and Myanmar, light and dark, 375 px. Security: no blockers.
- Not testable yet: a real send (no student has a completed consultation; the user does it in UAT after recording one).
- Next: 04.3 Student sees the plan (mobile).

## 2026-12-02 — 05.1 Plan confirmation service

- New `src/lib/server/plan-confirmation.ts`: one transaction (journey row lock → plan row lock → template advisory lock, `lock_timeout` 5s) confirms the sent plan version and copies the published template (revision 6: 11 tasks, 46 steps, 51 papers) through `selectForPlan` into a new student checklist; initial statuses per the doc (consultation completed; a prerequisite the plan leaves out counts as met; children parents open on their own prerequisites). Idempotent per `(journey, version)`; a replacement keeps the previous checklist as `previous_checklist_id`.
- Callers: `POST /api/internal/consultation/confirm-plan` (Bearer `ADMIN_CONFIRMATION_TOKEN`, constant-time, checked before the body; proxy skips only that exact path; `confirm-plan-endpoint.ts`) and the staff **Confirm for student** action + dialog on the plan page (required "agreed in person" tick, shows the version, closes on a stale version, disabled with a hint while there are unsent edits or a change request is open). Shared `sql.ts` (`RunSql`/`dbTransact`) now used by the publisher and catalog history.
- Offering check: program not retired, route matches and active, plan visa active; a program's own visa, when set, must match (none set yet).
- Validation: typecheck, lint, 505 tests, build; rolled-back Neon proofs for copy, retry, refusals, replacement and forced failure. Security: no blocking (fixed N1 inactive journey, N2 app log). Edge-cases: 2 blocking UI findings fixed and re-verified (stale-version confirm, confirm with unsent edits). Not proven live: two concurrent Neon confirms; the confirmed/hint states in a browser (no sent plans exist) — UAT.
- Next: 05.2 mobile Confirm plan.

## 2026-12-02 — 05.2–05.4 Plan confirmation completed

- 05.2/05.3 (mobile) use the 05.1 endpoint and create change requests; no admin code changed for them.
- 05.4: the plan page shows any pending change request (reason, message, backup, version, time) with **Decline** (a required "Message to student", ≤ 500, shown in the app) and **Prepare replacement** (with Cancel and draft restore). `sendPlan` takes `replace`: a plain send needs a `sent` plan (`PLAN_CONFIRMED` otherwise), a replacement needs `confirmed`; a send clears the `confirmed_*` fields and approves any pending request with `promoted_plan_version`. The legacy `changeRequested` plan status is gone. My Work **Change requests** tile = `/students?changes=1` total. Error logs hold only the error name and code.
- Validation: typecheck, lint, 522 tests, build; rolled-back Neon proofs for decline, replacement, stale sends and confirm. Security: no blocking. Edge-cases: 1 blocking fixed and re-verified (a stale page could replace a just-confirmed plan). Accepted: in the exact send-vs-confirm race staff may see STALE_PLAN instead of PLAN_CONFIRMED (plan stays confirmed).
- Not seen in a browser: the request box, Decline dialog, replacement and confirmed states (no plans exist in the dev data) — UAT: `docs/uat/05-plan-confirmation.md`.
- Next: area 05 UAT (with 02 and 04), then 06 Shared checklist.

## 2026-12-02 — Area 05 Plan confirmation: retro (UAT pending)

- Area 05 built (telent-os `81daa45`, `e841888`, `b67060a`; meetta-v3 `141d364`, `20b5af8`, `2674dc8`); the user runs the UAT next (`telent-os/docs/uat/05-plan-confirmation.md`). Retro held first at the user's request.
- Keep: rolled-back Neon proofs of every SQL path; the edge-cases review (all 6 blocking findings, each a stale page or version); the area grill settling the big rules first (staff confirm, a fresh checklist on replacement).
- Lessons, applied to `/build-feature` and `edge-cases.md`: the doc's visa check refused every real program (none has a visa), a change request relocked a confirmed plan's tasks, and sending over a confirmed plan was undefined until review. Grills now run every rule against real rows, make a status table (each status against student and staff) that edge-cases reviews before the docs are shown, and settle per action what happens on a stale page or a simultaneous action. The 06 docs open the carry-over question.

## 2026-12-02 — 06.2 Confirm sets the journey's current stage

- `confirmPlan` computes `current_stage` from the copied rows (first stage with a required task not completed, else `study`; `stageSchema`) and sets it in the existing final `UPDATE student_journeys` (no new statement or lock). Retries don't touch it; a replacement recomputes it. The student list and detail now show Documents after a confirm.
- Plan form TOPIK hint is now "e.g. 2" (en/my), so the checklist title reads "TOPIK Level 2".
- Validation: typecheck, lint, 523 tests, build; rolled-back Neon proof (0 rows left). Security: no findings.
- Next: 06.3 admin checklist page.

## 2026-12-02 — 06.3 Checklist page (active and previous)

- `/students/[studentId]/checklist` ("Checklist" next to Plan in the student header): read-only, looks like a published task template — stage nav (`?stage=`, opens the first stage with tasks), tasks → steps → sub-steps → papers with status badge, due date and completed date; Active / Previous switch (`?view=previous`, Previous read-only); empty states "Plan not confirmed yet" / "No active journey"; refetch on open and focus.
- `GET /api/students/[id]/checklist?view=` (`student-checklist.ts`): `getStaff` → 401; student role only (404); bad view 400; newest active journey; pointer via SQL `CASE`; three reads through `student_checklist_tasks` scoped by checklist and journey; title-only content, placeholders filled like mobile; key-only error log. The unused `studentTabs` dictionary block is deleted.
- Validation: typecheck, lint, 538 tests, build; reads proven read-only on Neon (0 checklists). Security: no findings. Edge-cases: no blocking; fixed first-stage fallback, switch with a dangling active pointer, shared schemas instead of copies, trimmed contract. ui: breadcrumb name, description, dashed empty state.
- Not seen with data: rows, badges, Previous (no checklist in the dev data) — UAT after your 05 confirm: `docs/uat/06-shared-checklist.md`.
- Next: area 06 UAT (with 02, 04, 05), then the 06 retro.

## 2026-12-02 — Consultations: student name opens the student (small fix, UAT)

- `BookingCard` turns the student name into a link to `/students/<id>` (same style as the Students table; cancelled stays struck through). UAT request. Underlined with a pointer cursor on hover (UAT follow-up).
- Validation: typecheck, lint, 538 tests. Build skipped: the user's dev server was running for UAT.

## 2026-12-02 — Booking actions refresh student data (small fix, UAT)

- `useStaffAction` (every Consultations action: complete, cancel, no-show, delay, meeting link, block dates) now also invalidates `studentKeys.all`, so the Students list, student detail ("Consultation done", Record consultation hint) and My Work update at once instead of after a reload. Record consultation already refreshed Consultations the other way.
- Validation: typecheck, lint, 538 tests. Build skipped: the user's dev server was running for UAT.

## 2026-12-02 — Next step after a completed consultation (UAT)

- Consultations: a completed booking card shows **Write plan** → `/students/<id>/plan`.
- Student detail: once the consultation is done and no plan has been sent, **Plan** is the primary button and the hint adds "Next: write and send the plan." The detail read gains `planSent` (a non-draft `student_plans` row on the active journey); sending a plan already invalidates `studentKeys.all`.
- New keys `consultations.writePlan`, `students.recordNextPlan` (Myanmar needs a native read).
- Validation: typecheck, lint, 538 tests; `planSent` read proven on Neon (read-only). Build skipped: the user's dev server was running for UAT.

## 2026-12-02 — Back button on detail pages (small fix, UAT)

- `WorkspacePageHeader` takes `back={{ href, label }}`: a ghost arrow link before the title ("Back to <label>", `sidebar.backTo`). Used on the student detail (→ Students), plan and checklist (→ the student), document review, university detail (→ Universities), route settings (→ Routes) and the master template (→ Task templates). Always the parent page; keeping the Students list filters on Back would need a history tracker (not done).
- Validation: typecheck, lint, 538 tests; checked in the browser on six pages (en/my, dark, 375 px). Build skipped: the user's dev server was running for UAT.

## 2026-12-02 — 02.6 Add student intake and contact history grilled (docs only)

- From `meetta/student-adding.png`: the dialog gains phone (optional), contact person, came in by and heard from, and loses next action and due date; Gmail stays required, typed twice. A name or Gmail match opens "Possible existing record" (save as new needs a reason; never for a Gmail match); Open record → Record this contact. Contact history is a new staff-only, append-only table. Written into `docs/features/02-students.md` §02.6; builds after 02.5. No code changed.

## 2026-12-02 — 02.5 Student detail layout (added during the 02–06 UAT)

- Student page rebuilt from the user's design (`meetta/student-detail.png`), real data only: header with status badge, contact line (channel · phone · added by / signed up), pill Overview/Profile tabs (`?tab=profile`), numbered 6-stage stepper whose stages are clickable tabs (`?stage=`; Consultation card, or that stage's tasks from the active checklist), one-state banner (`lib/detail-banner.ts`, unit-tested, doc table order), Consultation steps, Contact and intake, Next action, Plan summary.
- `GET /api/students/[id]` adds `openBooking`, `lastCompleted`, `lastClosed`, `plan` summary, `changePending`, `addedBy` (one query, read-only; `planSent` and `openBooking` subquery duplicate removed). Mark as completed on the banner reuses `completeBooking` (server refuses before start time; a booking already completed elsewhere returns success and refetches).
- Removed `JourneyProgress.tsx`, `CaseDetails`, the `planNext` hint and unused `students.*` keys.
- Validation: typecheck, lint, 552 tests; security and edge-cases reviews with no blocking findings; live on :3000 for students 6, 9, 13, 21 in en/my, light/dark, 375 px; Mark as completed tested live on a seeded booking for student 13, then deleted and the journey checked identical. `npm run build` not run (user's dev server on :3000).
- Not seen live: plan sent, change requested, no-journey banners (no dev rows). Myanmar strings need a native read.

## 2026-12-02 — 02.5 follow-up: shared stage card, sticky tabs (UAT)

- Every stage tab but Consultation now shows one shared `StageTasksCard` from the active checklist: Document · App shows · Whose turn · Due, grouped Checking / To do · student / Long-term (TOPIK and Bank balance by task key, plus goal or milestone steps, with a step bar) / Later / Done (`lib/stage-tasks.ts`, unit-tested). Stepper pill fully rounded with stage dates; tabs and stepper sticky.
- Validation: typecheck, lint, 564 tests; live on students 9 and 21 in en/my, light/dark, 375 px. Myanmar strings need a native read. No due dates in dev data yet, so Due shows —.

## 2026-12-02 — 07 doc: files on the student stage card

- `docs/features/07-passport-review.md` 07.2 gains the user's request from 02.5: the student page stage card (`StageTasksCard.tsx`) shows each task's uploads under its row (image thumbnails, file chips, labelled by paper type) and opens them through short-lived signed URLs; one acceptance check added. Docs only; lands with the first file storage in 07.

## 2026-12-02 — 02.5 follow-up: next action card and pill buttons (UAT)

- Set next action opens a floating card (Radix Popover, no overlay) from the user's picture: segmented whose-turn pills (Meetta, Student, Office / university, No one), WHAT with quick chips (fill the text and set the turn; client-only), owner and next-check pill fields, Cancel/Save pills; outside clicks don't drop typed changes. Header buttons are pills. Save logic unchanged (zod, STALE/NOT_FOUND, owner rule, past date). `OwnerPicker` and `DatePicker` gained optional style props; Add student and Record consultation look unchanged. Stepper current stage shows only its date line.
- Validation: typecheck, lint, 564 tests; live on student 21 in en/my, light/dark, 375 px, including one real Save, then the journey restored to its exact values (custom_action, next_actor, next_check, owner_id, revision 14) and re-read.

## 2026-12-02 — 07 Passport: area grill

- Grill decisions recorded in `docs/features/07-passport-review.md` (full list and 07.1 in the mobile doc). Review queue and decisions see only the active checklist; Request a new copy is the one exception to a single decision. 07.1 adds carry-over to the confirm service here.
- `.env.example`: R2 variables (Object Read only token, same bucket). No code changed.
- Next: 07.1 build (mobile + carry-over here), then 07.2 Passport review.

## 2026-12-02 — 02 UAT checklist covers the 02.5 page

- `docs/uat/02-students.md`: the old 02.3 detail section is replaced by checks for the 02.5 layout (header, Overview/Profile, clickable stepper and stage card, banner states, Mark as completed, cards); notes that 02.6 lines come after it is built. Docs only.

## 2026-12-02 — 02.5 UAT: row click, header buttons, back link, consultation card

- Students list rows open the student on click; detail header buttons are Plan, Record consultation, Set next action (Checklist button removed, banner and stage tabs cover it); `WorkspacePageHeader` shows a small "← Back to …" link above the title instead of breadcrumbs + icon on every detail page; Consultation card has numbered green/blue/grey circles. Not built yet (with their areas): Open review/View/Ask for a file (07–11), Remind (19), Message (13), Record the outcome (new step 02.7).
- Validation: typecheck, lint, 571 tests. Not checked in a browser (needs a signed-in session).

## 2026-12-02 — Plan page: Send plan and Confirm for student in the header (UAT)

- `PlanSendBar` and `PlanConfirmBar` take `part="actions" | "notes"`: buttons sit top right in the sticky page header (badge, Confirm for student, Cancel when replacing, Send plan / Prepare replacement last, pill style); send errors show under them; hints and notes sit above the form; "Confirmed by …" is a green status box.
- Validation: typecheck, lint, 573 tests. Visual polish waits for a signed-in browser check.
- Follow-up: the "What the student sees" preview is sticky from xl (`top-40`, scrolls inside when taller than the screen), same pattern as the task template page.

## 2026-12-02 — 07.1 carry-over in the plan confirm

- `src/lib/server/plan-confirmation.ts`: a replacement confirm copies, per task key + step key, `submitted` or `completed` steps (status, times, recorder) and their latest attempt as attempt 1 with its files (`carried_from_id`, new `request_id`); parents and tasks recomputed bottom-up (a task with only completed/submitted required steps becomes `submitted` or `completed`); then the 05.1 initial-status rule (only `completed` satisfies prerequisites) and `current_stage`. `changes_requested` steps and submitted steps without an attempt start fresh. Old rows never change.
- Validation: typecheck, lint, 573 tests, build; rollback proofs on Neon (Checking and Approved scenarios, no rows left).
- Next: 07.2 Passport review.

## 2026-12-02 — Students list: red dot for a pending change request (UAT)

- List rows carry `changePending` (same SQL rule as `?changes=1`); a red dot after the name links to the plan page, with a hover/focus tooltip "<name> asked to change the plan" (existing en/my copy).
- Validation: typecheck, lint, 573 tests. Not seen in a browser (pane not signed in).

## 2026-12-02 — Area 06 retro

- Keep: UAT run as one chain (02 → 04 → 05 → 06) on one test student.
- Slowed: designs arrived during UAT (the 02.5 student page), not in the grill. Docs differed from the build: the 06.3 Checklist button was dropped and the stage tasks moved onto the student page; design buttons (Open review, Remind, Message) belong to later areas.
- Change: `/build-feature` grill now asks for designs of existing screens where the step's data shows, maps every design button to the area that builds it, and settles where each new page lives. Team and reviews unchanged.

## 2026-12-02 — 02.7 Consultation outcome: grill and docs approved

- Grill (user) from the designs `meetta/consultation-steps.png`, `consultation-banner.png`, `record-outcome.png`, `outcome-saved.png`: staff reschedule an open booking themselves; one Record outcome sheet (Completed / No-show / Moved) replaces Record consultation for walk-ins; every outcome sets a next action (Not eligible clears it); outcomes re-recorded with history, notes staff-only; Program interest is a route picker that prefills the plan; Activity card from existing rows.
- 02.7 section written in `docs/features/02-students.md` with an additive SQL (`consultation_outcomes`, append-only; nullable `booking.created_at`). Security (no blocking, 4 tightened) and edge-cases (6 blocking fixed: banner order for old bookings, change after a plan, retries on an append-only table, undated cancels, guards, inputs) reviewed before approval. User approved docs and SQL. No code or schema changed yet.
- Next: 02.6 build, then 02.7.

## 2026-12-02 — Area 08 grilled, 08.3 docs approved

- 08.3 Per-paper review written in `docs/features/08-photo-legalized-papers-review.md`: Photo and Application form on the Passport review page; Legalized Approve or Fix per paper with check-line reasons, close rule, reopen while the stage is open, placeholder filling for review labels. Paper-scope carry-over in the 05.1 confirm is part of 08.2.
- No code changed. Next: 08.1 (mobile) after 07.3.

## 2026-12-02 — 07.2 Passport review

- Real Passport review at `/students/[id]/review/passport`: files from R2 through 5-minute view links (`r2.ts`, `aws4fetch`), the student's ticked lines, 4 checks, staff note, Approve / Ask to fix / Request a new copy (`decideSubmission`, `expectedSequence`), attempt history with Compare.
- Queue: Documents to review tile and `/students?review=waiting` filter. Student detail Documents card: Open review on Checking and Fix needed rows, View on Approved, Remind (logs only until 19), long-term rows open the checklist at that task.
- Carry-over status rules shared in `checklist-status.ts`. Passport mocks (`decidePaper`, `updatePaper`, review reasons) deleted; other documents stay mocked until 08–09.
- The admin R2 token is read and write (staff will upload for students later, user's call).
- Validation: typecheck, lint, 634 tests, `review:db-test` 5/5, build. Myanmar text needs a native review.
- Next: 07.3 correction and resend (mobile), then the area 07 UAT.

## 2026-12-02 — 02.6 Add student intake and contact history

- Add student (design `meetta/student-adding.png`): name, Gmail twice, phone, contact channel (Viber/Phone/Facebook), contact person, came in by, heard from, owner; next action and due date left the dialog. Server duplicate check (Gmail first, no override; then exact name, case/space-insensitive, students only) with the Possible existing record dialog: Open record, or a reason that unlocks Save as new student (the server writes "Not <name>: <reason>" as the first history note). User, journey and first contact entry are one statement.
- Contact history (`student_contacts`, staff-only, append-only): Record contact for every student (request id makes retries no-ops; failed save locks the form), Open record → Record this contact with a required confirm checkbox and toast. Detail: Contact history card and Contact and intake rows (contact · channel · person, came in by = the edited value, else "App sign-up" for app sign-ups, else the oldest entry; heard from). Intake pencil for any student with a journey (stale-checked by revision); name/Gmail edit unchanged for unclaimed students. Record consultation dialog untouched (02.7).
- Lead calls: one name match shown (oldest) when several share a name; a staff-added student from before 02.6 shows "—" as came in by; app sign-ups always read "App sign-up".
- Validation: typecheck, lint, tests, build pass. Security (no blocking; SQL-guard tests and staff-Gmail check added) and edge-cases (1 blocking fixed: app sign-up label; 6 non-blocking fixed) reviewed. Checked signed in: en/my, light/dark, 375 px.
- Test rows (permanent by design): student 95 "UAT 02.6 Test" (staff-added; intake 09 000 000 095 · Viber · Guardian, came in by Facebook, heard from TikTok; 3 contact entries: Phone, Facebook with a long note, Viber) and one Office visit entry on student 13 "UAT Student".
- Known gaps: two staff adding the same name at the same moment can both pass; the mobile guard test no longer catches a Prisma read of the journey phone.
- Next: 02.7.


## 2026-12-02 — Area 07 retro

- UAT passed with no problems in 10 guided steps. Kept: agents run the real cross-app loop on the UAT test records before UAT, and the user is walked through UAT one step at a time.
- Grill gap: the 07.2 review page and Documents card were rebuilt after the build. Every grill now lists each changed admin and mobile screen and gets a picture (or "lead decides") before the docs are approved.
- Team sized to the step: screen-only steps use ui, ux, edge-cases and a short security check, with no backend. Teammates report to the lead, who relays between them.
- Changes applied to `meetta/.claude/commands/build-feature.md`.

## 2026-12-02 — 02.7 Consultation outcome, reschedule and Activity

- Student page: the Consultation card shows four steps from real rows (booked, call with Reschedule / Record the outcome, outcome with View notes, plan). **Record outcome** (header, banner, step 2) opens one sheet: Completed (outcome, route, notes, next action preview), No-show, or Moved (date + hour picker). A student with no booking gets a walk-in (completed booking at that hour plus its outcome). **Reschedule** moves an open booking to any future whole Yangon hour 09:00–20:00. **View notes** lists every outcome row; **Change outcome** adds a new row. A new **Activity** card lists bookings, outcomes and contacts. The status badge and banner follow the outcome.
- Server: `src/lib/server/consultation-outcome.ts` (`recordOutcome`, `changeOutcome`, `rescheduleBooking`, `recordWalkIn`), every write in one transaction against the expected booking state (stale page → `BOOKING_CHANGED`, slot taken → clash message, retry within 60 s with the same input → same result). Each outcome sets the journey's next action per the doc table; after a plan was sent, Completed and No-show saves keep it. The plan form starts with the latest completed outcome's active route. Shared rules live in `src/features/students/lib/consultation-outcome.ts`.
- Mocks removed: `RecordConsultationDialog` and `consultation-record.ts` (replaced by the outcome sheet and walk-in).
- Validation: typecheck, lint, 679 tests (674 pass, 5 skipped), build. Security: no blocking findings. Edge-cases: no blocking; 11 non-blocking fixed (walk-in retry match, No-show exception after a move, frozen reschedule target, route kept while options load, one target rule for header and banner, shared slot rules, logging after commit). Checked signed in: en/my, light/dark.
- Test rows (permanent, append-only): student 95 "UAT 02.6 Test": a walk-in completed booking, two outcome rows and the Check back next action. Student 21: hand-inserted booking A (no_show; two moved rows and one no_show row; its start was moved by hand to 13:00 Yangon after seeding, so the last moved row's 19:00 doesn't match it) and booking B `fac78212` (completed, one completed outcome with care route, Ready for a plan, next action Write your plan due 2026-12-04).
- Known gaps: the header and banner Record outcome paths were checked by tests and typecheck only after the last fix pass (both test students already had outcomes); `RecordOutcomeSheet.tsx` is 600 lines; Myanmar strings need native review.
- Next: area 02 UAT (02.6–02.7), then the retro.

## 2026-12-02 — 15.1 Change a staff member's role

- Staffs: super admins get a **Change role** button on every other staff row (left of Reset password) and a small dialog with a role select; the toast names the person, every result refetches every cached staff page (create and reset dialogs too). Admins see no new button.
- Server: `changeStaffRole` Server Action (`change-staff-role.ts`) over `changeStaffAccountRole` in `staff-accounts.ts`: one `dbTransact` locks every super admin plus the target in id order, re-checks the caller (`forbidden`), refuses self, non-staff targets (`notFound`) and a demotion leaving no super admin (`lastSuperAdmin`); asking for the current role is a no-op. Sessions are not revoked (no cookie cache; a test guards that).
- Audit: new append-only `staff_audit_events` (schema in meetta-v3). Create, reset (admin and `npm run staff:create`, actor NULL for the CLI), role change and own password change each write a row; create, reset and role change in the same transaction as the write (raw SQL on `dbTransact`, Better Auth's hasher), password change best effort in the after-hook. Reset now sets a 5 s lock timeout. The CLI prints ids, never emails.
- Test data: permanent test admin (user 200, `UAT_ADMIN_*` in `.env.local`); audit rows 38 (its CLI create), 63 and 64 (UAT promote and demote) stay by design.
- Validation: typecheck, lint, 709 tests (688 pass, 21 DB tests skipped there), `npm run review:db-test` 21/21 (rolled back), build. Security and edge-cases reviews: no blocking findings; non-blocking fixes folded in (dialog notFound/forbidden handling, refetch on every reset result, reset lock timeout, cookie-cache test, adapter-bypass comment). Browser-checked in en/my, light/dark, phone width.
- Next: 15.2 Deactivate staff.

## 2026-12-03 — 08.2 Legalized papers (carry-over)

- `src/lib/server/plan-confirmation.ts` + new `plan-confirmation-papers.ts`: plan replacement carries paper-scope attempts (papers mapped by `paper_code`, file sides kept), recomputes the step status from the new papers, and skips an attempt left with no papers (attempt numbers may then skip). `LATEST_PAPER_REVIEWS` is the one admin copy of the latest-review chain query; 08.3 reuses it.
- `prisma/schema.prisma` pulled for the 08.2 tables; `scripts/fix-pulled-schema.ts` handles `submission_file_paper`.
- Validation: typecheck, lint, tests, build; a rolled-back replacement on the UAT journey copied attempt 1 with 9 papers and 12 file links, and nothing persisted.
- Next: 08.3 per-paper review (journey lock, then `reviewed_at = clock_timestamp()`).

## 2026-12-03 — 15.2 Deactivate staff

- Staffs: super admins get **Deactivate** on other active rows (confirm dialog) and **Reactivate** on deactivated ones; deactivated people stay in the list after active staff with a grey Deactivated badge and no other actions. Toasts name the person; every result refetches staff and student caches. Row actions wrap so three buttons fit at 1280 px.
- Server: `deactivateStaff` / `reactivateStaff` (`deactivate-staff.ts`, SQL in `staff-accounts.ts`): one transaction locks the active super admins and the target (`FOR NO KEY UPDATE`, retried once on deadlock), refuses self, a non-active caller (`forbidden`), non-staff (`notFound`) and the last active super admin; deactivate sets `users."deactivatedAt"`/`"deactivatedById"`, deletes the person's sessions (mobile too), clears `owner_id` on their journeys (revision bump) and writes an audit row; reactivate clears the columns and deletes sessions again. Change role, reset (now on the same lock) and create refuse deactivated people; the CLI refuses to reset one.
- Sign-in: Better Auth `additionalFields.deactivatedAt` (input off); the session-create hook, `getStaff()` and change-password refuse deactivated users. Owner writes (intake, Set next action, consultation outcome) lock the owner row `FOR SHARE` and refuse a deactivated owner with `OWNER_UNAVAILABLE`; the owner picker lists active staff only. `listStaff` is one SQL query.
- UAT finding: the first live deactivation deadlocked (`FOR UPDATE` blocked the key-share lock of inserts referencing staff, e.g. evidence rows another session's tests wrote); fixed with `FOR NO KEY UPDATE` plus one retry. The running `next dev` keeps the auth instance on `globalThis`, so a change to Better Auth config needs a dev-server restart; sign-in refusal was verified on a fresh production build.
- Test data: test admin 200 deactivated and reactivated twice (ends active Admin); journey `1c5441ea…` (UAT student) owned by 200 then cleared, ends unowned with `next_actor` unchanged and `revision` 3; audit rows for those changes stay.
- Validation: typecheck, lint, 785 tests (738 pass, 47 DB tests skipped there), `npm run review:db-test` 47/47 (rolled back), build. Security and edge-cases reviews: no blocking findings; non-blocking fixes folded in. Browser-checked in en/my, light/dark, 375 px.
- Next: 15.3 Assign students and the "Mine" filter.

## 2026-12-03 — 08.3 Per-paper review

- Review read and decide generalized to a shared document registry (`src/features/students/review-documents.ts`): Passport, Photo × 2 and Application form on the 07.2 page (`/review/passport|photo-x2|application-form`), Legalized papers paper by paper at `/review/legalized-papers?stage=`. One API route `api/students/[id]/review/[document]` replaces the passport route.
- Server (`evidence-review.ts`, `evidence-review-papers.ts`, `evidence-review-tx.ts`, `evidence-review-actions.ts`): per-paper Approve / Ask to fix / Reopen with `intent`, `expectedPaperCount` (ALREADY_DECIDED, idempotent retry), close rule written once, `stageComplete` as the one completion rule (also used by carry-over), reopen while a newer attempt is open writes the review only, STALE_ATTEMPT / STAGE_COMPLETED / PAPER_NOT_IN_ATTEMPT / PAPER_SCOPE_MISMATCH. Every review takes the journey lock, then `reviewed_at = clock_timestamp()`. Placeholders filled by the shared `fillPlaceholders`. Carry-over closes a carried attempt whose papers are all decided.
- Page (`components/legalized/*`): stage switcher pinned in `?stage`, paper rail (select on phone), NRC front/back slots, Other files, Compare with the real previous version, Fix dialog with stage check reasons, history. Student page Checking rows link to each review page; the documents tile and `?review=waiting` count all four.
- Mocks removed: `paperKeys`, legalized/photo/application parts of the students mock data and store, Inbox father-NRC fixture and its paper paths (Inbox "Open review" for Legalized hidden until 13).
- Live loop on UAT student 13 (permanent, accepted test data): Originals attempt 1 — 8 approved, Mother's NRC asked to fix; attempt 2 (`4ad829b1…`) approved → Originals completed, Notary current. Photo fix → attempt 2 approved. Application form approved. Passport attempt 2 still waiting. The two resends went through the student API (headless picker limit); a real file pick is left for UAT.
- Validation: typecheck, lint, `npm test` (738 pass), `npm run review:db-test` (now one file at a time), build. Security and edge-cases: no blocking findings; non-blocking fixed. Left: `evidence-review.ts` (411), `evidence-review-papers.ts` (302), `evidence-review-tx.ts` (272) over 250 lines; no DB test for two concurrent closing decisions (append-only rows can't be cleaned; lock test + live loop cover it). Myanmar review copy needs a native check.
- Next: area 08 UAT, then the retro.

## 2026-12-03 — Fix: "1 papers" in Legalized history

- Area 08 UAT found the attempt header read "1 papers". `LegalizedHistory.tsx` now uses the new `papersSentOne` key (en "1 paper", my matching) when an attempt has one paper.
- Validation: typecheck, lint, tests (753 pass).

## 2026-12-03 — Area 08 retro

- UAT passed (accepted by the user). A new `uat` tester agent ran admin and Expo web steps; it found "1 papers" (fixed `a4f9aef`). The user found the iOS-only `toSorted` crash (fixed meetta-v3 `f2e0bd3`).
- Keep: the live loop before UAT, and the UAT helper running steps before the user checks the picker and the iPhone.
- Changes: ux opens every new mobile screen on the iOS simulator; the grill now asks about half-done uploads and badges/labels per state; UAT steps name the login; other sessions pause shared-screen edits during UAT (`AGENTS.md`, `build-feature`, `agents/ux.md`, new `agents/uat.md`).

## 2026-12-03 — 15.3 Assign students and the Mine filter

- Student page: a Change link next to the owner opens a Change owner dialog (active staff only, Unassign with an inline confirm). Every staff member can change an owner; only `owner_id` and the revision change, so open Set next action cards go stale.
- Every owner change (intake, Set next action, consultation outcome, deactivation, Change owner) writes one row to the append-only `student_owner_changes` table, from `RETURNING old.owner_id`, only when the owner really changes. Activity shows "Owner: {from} → {to}"; a deactivation reads "Unassigned (staff deactivated)".
- Students list: Mine and Unassigned pills (`?owner=me|none`; `me` is the session user on the server; Unassigned = active journey with no owner), with their own empty states.
- `NextActionDialog` keeps the revision it opened with. Mock `OwnerAvatar` deleted.
- Validation: typecheck, lint, 754 tests, `review:db-test` 59/59, build. Security: 1 blocking (mobile guard missed the Prisma relation names), fixed. Edge-cases: none blocking; 8 non-blocking fixed (helper moved to `owner-history.ts`, sort column dropped, FORBIDDEN copy, toolbar spacing, safe name replacement). ux and ui tested on UAT student 13 in en/my, light/dark, 375 px; 6 permanent history rows listed in the feature doc.
- Noted, not changed: a walk-in consultation recorded by a super admin can deadlock with a deactivation of the journey's owner (pre-existing; the walk-in shows a network error).
- Next: area 15 UAT, then the retro.

## 2026-12-03 — Area 15 retro

- UAT passed (accepted by the user): the `uat` agent ran role change, assign, stale save, deactivate, reactivate, Mine/Unassigned and Myanmar/dark on test admin 200 and UAT student 13, all 7 steps passing. Permanent rows from it: staff audit 415–418; owner history `f88d4dd2`, `c5379655`, `d04e1821`, `8610ab07`. End state: 200 active Admin, student 13 unowned.
- Keep: security and edge-cases review new SQL and rules during the grill (15.3's build review then found 1 blocking issue); rolled-back dry runs on Neon before applying; the `uat` agent running the whole area.
- Changes (in `/build-feature`): every new row lock is tested against a real concurrent write before review, and the lead asks for a dev-server restart after any auth config change (15.2 deadlock, stale `next dev` auth instance); grills name the reused component for each new dialog and quote the exact copy; a second backend only when the second repo has real server code.
- Reminder added to ROADMAP: a pre-existing walk-in vs deactivation deadlock, to fix before launch.

## 2026-12-03 — 02 UAT fix: banner after outcomes other than Ready for a plan

- The 02.6–02.7 admin UAT (`uat` agent, test students 1111 and 1112) passed; it found the banner still said "Write your plan" after Not eligible or Needs help choosing. Now only a latest outcome of Ready for a plan shows "Write your plan" / Open plan editor / Plan to write; any other outcome shows "Consultation done for <name> · <outcome>", no button, badge Consultation done, and step 4 stays grey (user's call).
- Files: `lib/detail-banner.ts` (+ test), `StudentDetailView.tsx`, `detail/ConsultationSteps.tsx`, `detail/StudentStatusBadge.tsx`, `detail/DetailBanner.tsx`, two keys in en/my.
- Validation: typecheck, lint, 808 tests; checked live on student 1112.
- Left for the user in 02 UAT: reschedule and no-show on an app-booked call, the "booked"/"moved" Activity lines, mobile responses.

## 2026-12-03 — Agent docs compaction

- `AGENTS.md`: "Current state" updated to the areas now on real data; the data-fetching and table rules moved to `docs/data-fetching.md` with a short summary left in place; build runs before a commit (teammates only when the lead asks).
- Workspace side (in `meetta/`, not in this repo): shared teammate rules in the root `AGENTS.md`, `/build-feature` compacted with the grill checklist in `meetta/docs/grill-checklist.md`, agent definitions trimmed, findings routed through the lead, thermonuclear review once per area, roadmap log moved to `ROADMAP-log.md`.
- Validation: docs only, no code changed.

## 2026-12-03 — 13.1 Group text chat (Inbox)

- Inbox is real: `GET /api/inbox/threads` (Waiting / All / Mine, name search, keyset paging, every student from Neon joined with Stream) and `/api/inbox/threads/[studentId]` (step, university, next action; ensures the channel), staff token route `GET /api/chat/token`, browser Stream client with a per-channel outbox. Thread list, conversation with sender names, reactions, quote replies, emoji picker, edit, delete own (with confirm), Seen, side panel with Open review, phone layout (list → conversation → details sheet).
- Staff chat membership follows the staff actions: Add staff adds, Deactivate removes and revokes Stream tokens and deactivates the Stream user, Reactivate adds back, Add student creates the channel; Stream failures are logged and never undo the action. Dependencies: `@stream-io/node-sdk` (server), `stream-chat` ^10 (browser).
- Mocks removed: `inbox-data.ts`, inbox fixture keys and branches, the `messages` slice of `students-store.ts`. The file, call and guide sheets stay unmounted for 13.3 and 13.4; the sidebar Inbox count waits for area 20.
- Validation: typecheck, lint, `npm test` (821 pass, 0 fail), `npm run build`; security and edge-cases reviews with no blocking findings left; signed-in test with `UAT_ADMIN_*` at desktop and 375 px, light and dark, English and Myanmar.
- Next: 13.2 Images, video and stickers.

## 2026-12-03 — Table column alignment

- `table.tsx`: `TableHead` and `TableCell` take `numeric` (right-aligned, tabular digits); `TableSkeleton` columns take it too. Text and text-with-number columns stay left.
- Right-aligned the pure-number columns: Task templates (tasks, steps, papers), Routes (min TOPIK, programs, universities, needs check), Universities (programs, needs check), the papers table in the task dialog (minimum files), and the upload preview's row numbers.
- Rule recorded in `docs/design-system.md` (Tables) and the `ux` agent.
- Validation: typecheck, lint, tests; checked signed in on Task templates, Universities and Routes.

## 2026-12-03 — 13.2 Images and files (Inbox)

- Staff attach up to 5 photos or files per message (picker or drag and drop; refused files named in one message), with per-file progress, cancel, Not sent · Retry (only failed uploads, one send) and "This file type can't be sent" for Stream refusals. Image grid with thumbnails, full-screen preview (arrows, swipe, pinch, Esc) and Download (fetch to file; new tab on iPhone/iPad); PDF opens in a new tab with a fresh link, Office files download. Thread list previews "📷 Photo", "📷 N photos", "📄 name", "📎 N attachments"; attachment-only student messages count for Waiting.
- Staff delete their own photo or file messages through the `deleteStaffAttachmentMessage` server action (`src/lib/server/chat-attachments.ts`): files removed first, then soft delete. Attachments render only from Stream's CDN (`lib/attachment-rules.ts`, mirrored from meetta-v3), closing a `javascript:` link that could run script on the admin origin.
- Phone and tablet (user's call): touch "…" menu on every message, Enter = new line on touch keyboards, composer above the on-screen keyboard, 44 px touch targets, no sideways scroll from 375 to 1440 px; "Open student" is icon-only at tablet width.
- Validation: typecheck, lint, `npm test` (959 pass, 0 fail), build; security and edge-cases reviews with no blocking findings left; signed-in tests with the UAT admin on student 13 at desktop, 375 px and iPhone/iPad emulation, both themes and languages; test messages deleted. Not run: a real on-screen keyboard (area UAT).
- Next: 13.3 Custom cards.

## 2026-12-07 — 09.0 Shared foundation (areas 09–11)

- Schema comes from meetta-v3 09.0 and 09.0b; `prisma/schema.prisma` was updated by `db:pull`. Template revision 7 is published.
- Shared modules: `src/shared/**` are byte copies of meetta-v3 `shared/`, guarded by `shared-sync.test.ts`. `checklist-status.ts` re-exports them.
- Server:
  - `step-records.ts` and the `recordStepOutcome` Server Action: the staff record core, every per-kind effect, replay matched on writer, kind, outcome and details, and `latestRecord` and `applicationStartSql` scoped to the same-program run.
  - `staff-uploads.ts`: two-step uploads. R2 errors return `UNAVAILABLE`, and more than 10 pending uploads return `TOO_MANY_PENDING`.
  - Review: the registry (`review-documents.ts`), `review-side.ts`, `visa-papers.ts` (uses the shared reuse rule), the issue date on bank papers (a conflicting date returns `ISSUE_DATE_INVALID`), `NOT_REVIEWABLE`, and the parent-support decision read from the saved requirement.
  - `plan-confirmation.ts` `copyRows` carry rules 1–4:
    - only a reached Score or Save carries as completed;
    - with no MMK rate, the bank steps keep their state;
    - an approved TB is exempt;
    - paper attempts and the saved parent-support decision carry only onto steps that carry.
  - `student-plan.ts` `withdrawPlanReplacement` writes a `plan_withdrawals` row in the same statement, shown as "Plan withdrawn" in Activity (staff only).
  - Booking purpose: on every read and update, with a scan-based guard test.
- UI: the review side box, the issue-date dialog, "Opens {date}" on stage tasks, staff-upload failure handling, the per-area dictionary split, and seed stubs for the 10 and 11 cards.
- Mocks removed: the `topik`, `bank` and `tb` fixtures, the `longTerm` status, and the temporary copy file.
- Validation: typecheck 0, lint 0 errors (3 warnings in seed stubs), `npm test` 994 pass, 0 fail, 66 skipped (the db tests), `npm run build` passes. Every blocking security and edge-case finding is fixed. Security has not yet re-checked the last carry fix (a locked Score or Save). No test rows left.
- Next: 09, 10 and 11 in parallel sessions. 13.3 adds its `postChatEvent` calls through those sessions.

## 2026-12-07 — 09.1 TOPIK calendar page

- New page `/topik-calendar` (sidebar item after Routes): staff add, edit, retire and restore TOPIK sessions (`topik_sessions`). Table with Session, Register by, Test, Score, Picked by and Status; phone width uses stacked cards with a row menu. Edit shows only on upcoming sessions no student has picked; past rows can only be retired, retired rows restored.
- Server: `src/lib/server/topik-sessions.ts`, `GET /api/topik-sessions` (`?retired=1`), Server Actions in `src/features/topik-calendar/actions.ts`, zod rules in `schema.ts`. Every route and action calls `requireStaff()`; writer ids come from the session. Update locks the row first, then checks "ever chosen" in a separate statement (security: one statement read a stale snapshot), then the version; a lock timeout maps to `STALE_VERSION`. "Picked by" counts only a current registration (a later retake drops it).
- 09.0 follow-up: the retake carry test in `plan-confirmation.test.ts` now asserts the exact locked steps.
- Validation: typecheck 0, lint 0 errors, `npm test` 1113 pass, 0 fail, 73 skipped, `npm run build` passes; DB tests rolled back. Security: 1 blocking (update snapshot) fixed. Edge-cases: none blocking; dialog refetch and stale close fixed. Row-lock live test: an update waits behind the student send's `FOR SHARE` (rolled back).
- Test sessions on Neon: "UAT 09.1 A" (re-dated for a test, restored to test 2026-12-07, score 2026-12-08) and "UAT 09.1 B" (version 2) stay active for area 09 testing and get retired after the area UAT; "UAT 09.1 dup edited" and "UAT 09.1 past" are retired.
- Myanmar text is on the review list. Next: 09.2 bank balance (mobile).

## 2026-12-07 — 11.2 Visa review and result

- Student page Visa card (`VisaCard.tsx`, rows in `visa-card-rows.ts`) on `GET /api/students/[id]/visa` (`getVisaCase`, staff only, this student's active checklist, `no-store`): embassy details, TB, visa papers counts with reused, hand-in, result; actions Add/Change embassy details, Open review/View, View receipt, Record/Change result. `EmbassyDetailsDialog` and `VisaResultDialog` (Issued, More documents with paper checklist and message, Refused, staff note) save through 09.0's `recordStepOutcome`; field rules in `lib/visa-records.ts`. Warnings: bank certificate outside the new window (completed papers), and a More documents correction after a resend asks again.
- Shared fixes (09.0 files, cleared by the 09–11 lead): `recordStepOutcome` refuses More documents codes that aren't the step's papers (`INVALID`); the record replay also matches staff note and file ids (`REQUEST_REUSED`); `INSERT INTO step_records AS r` alias (lead's fix: staff inserts failed on the real database); new `visa-papers.test.ts` (latest More documents row wins).
- No mocks in these files. Myanmar dictionary holds English text until translated.
- Validation: typecheck clean, full `npm test` green, `npm run build` before commit. Signed-in check on test students 1111 and 1112 (no Visa case, card hidden). Populated card, dialogs, saves and the review pages wait for the area UAT after 09.3 and 10.2 (no student has an open Visa case yet).
- Next: chat events (13.3 `postChatEvent` in the review decision path) when 13.3 commits; area 11 UAT.

## 2026-12-07 — 10.2 University application review (admin)

- Student detail shows an Application card (above `StageTasksCard`) read from `GET /api/students/[id]/application`: the five application steps with their latest records, signed file links, the interview practice, and Earlier applications. Staff record Application sent, School interview, Result (Accepted writes the result and the tuition invoice in one transaction), Change invoice, and the Certificate of Admission through five Server Actions on 09.0's `recordInTx`, with replay by `requestId`, `STALE`/`RECORD_LOCKED`/`PLAN_PENDING` guards and `expectedInvoiceId`. A locked acceptance-tuition step takes a staff upload only while the result step is current. Booking cards mark interview practice and use its own Complete copy.
- Mocks removed: none left for this card (it never read the zustand store).
- Validation: typecheck, lint, 1121 tests pass (0 fail), rolled-back db tests on student 9 (row counts unchanged), build. Edge-cases: 1 blocking finding (step 5 showing while tuition was locked) fixed and re-verified; non-blocking findings fixed. Not yet seen on screen: no test student has an application task until UAT student 13.
- Next: live loop and area 10 UAT on student 13, then the retro.

## 2026-12-07 — 13.3 Chat cards (admin)

- `src/lib/server/chat-events.ts` (`postChatEvent`, same contract and ids as meetta-v3) with calls in `student-plan.ts` (plan sent, staff confirm for the student) and the consultation actions (completed, no-show, rescheduled; walk-ins post completed; interview practice posts nothing). Review decisions go in with 11.2 (09–11 handoff).
- Inbox: event pills with the staff name from Neon (`ThreadEvent`, `EventPill`, `event-text.ts`), a read-only booking card with Open in Consultations (`GET /api/inbox/bookings/[id]`, staff only, https links only), events never become the preview, make Waiting or move a thread in the sort (`chatMessageOf` uses `isMeettaEvent`). Image grid no longer overflows at 375 px.
- Validation: typecheck, lint, tests (1121 pass) and build clean. Security and edge-cases: no open blocking finding; live checks on the UAT student, all test data removed.
- Next: 13.4 Ask for a file and Book a call.


## 2026-12-07 — Plan withdraw retry fix (found in the 10.2 edge-case review)

- `student-plan.ts`: a withdraw retry at expected + 1 returns ok only when a `plan_withdrawals` row restored the current plan version; a plan confirmed by the student at that version now gives `STALE_VERSION` instead of a false ok.
- Validation: typecheck, lint, `student-plan.test.ts` 51/51, rolled-back `student-plan.db.test.ts` 3/3 (counts unchanged), build. Commit `4a6aee2`.

## 2026-12-07 — 09.4 Staff TOPIK roster and results (admin) + 09.2 MMK-rate warning

- `/topik-calendar` Students section: table (session filter incl. retired, Level, Total, Passed / Below target, Entered by, Recorded, 50 per page), Record student (server search, any session, level once results are out) and Enter result (hidden once the certificate is sent; "Results open on {date}" before). Server Actions `recordTopikStudent` / `recordTopikResult` in `topik-sessions.ts`: journey `FOR UPDATE` then session `FOR SHARE`, rules re-checked after the locks with the Yangon date, Study marked done if needed, Q29 override re-locks Upload, `requestId` replay, `STALE` via `expectedLatestId`. `step-records.ts` accepts the shared TOPIK kinds only with the `sharedKind` opt-in; `record-kinds.ts` copy in sync with meetta-v3.
- 09.2 admin: `MmkRateWarning` on the student plan page when the MMK rate is missing (link to `/routes`).
- Mocks removed: none (new feature).
- Validation: typecheck, lint (0 errors), tests pass in area 09 files (failures only in other sessions' in-progress files at the time), rolled-back db tests 11/11 (including held-lock and FOR SHARE concurrency), build. Security: no blocking finding; edge-cases: 1 blocking (mobile old slip), fixed. Live on UAT student 13 (permanent): staff registration on "UAT 09.1 A", Level 1 then Level 2, certificate and bank papers approved; "UAT 09.1 A" dates shifted and restored.
- Next: 09.3 Long-term goals card, then the area 09 UAT.

## 2026-12-07 — Admin primary color

- Set the shared admin primary to `#0686EF` in both themes. Matched the chart, hover, and tint colors to the new blue and used dark text on primary fills for contrast.
- Typecheck and lint completed (one unrelated lint warning). Tests: 1,150 passed and 81 skipped. The primary fill and text have a 5.44:1 contrast ratio. An in-progress Inbox change caused a local build error during the browser check.

## 2026-12-07 — 13.4 Ask for a file and Book a call (admin)

- Inbox composer gets a badge row. **Ask for a file** opens a drawer: the student's current papers to send or fix on top, **Other file…** searches the rest of the journey (paperless uploads count as one file), disabled rows say why, due chips from the server's Yangon today, three checklist ticks, a message, and a Student sees preview. Send writes the step's `due_at` under the journey lock, then posts a staff-authored card (`custom.meetta_action`, HMAC id). Undo for 10 s (author only, compare-and-set restore).
- **Book a call** books a real consultation from the 03 slot rules (mirror `consultation-slots.ts`), refuses open/completed bookings and deactivated students, and posts the 13.3 booked line with the staff actor.
- **Share a guide** and **Templates** use sample content (`src/features/inbox/mocks/composer-mocks.ts`, user's call): a template fills the composer, a guide posts plain staff text. 13.5 makes them real.
- Thread preview shows "📎 <title>" for a card; cards never make Waiting. `InboxFileSheet` / `InboxActionDialog` and their keys deleted.
- Validation: typecheck, lint clean; 1211 tests pass, 0 fail; build run before commit. Security: no blocking finding (3 small ones fixed). Edge-cases: blocking items fixed. Live on UAT student 13, cleaned up.
- Open: follow-ups in `meetta-v3/docs/features/13-chat.md` §13.4. Next: 13.5.

## 2026-12-07 — 09.3 Long-term goals card (admin)

- Student page gets a **Long-term goals** card (shown when the active checklist has `topik` or `bank-balance`), read from `GET /api/students/[id]/long-term-goals` → `getLongTermGoals` (`src/lib/server/long-term-goals.ts`, staff session, 5-minute signed slip links).
- TOPIK: target and its source, current step badge ("Opens <date>" for a gated locked or current step), current session (Retired badge), "Certificate held", registrations (slip vN or "Added by staff", Retake), scores (Passed / Below target), certificate review link.
- Bank: target in KRW and about MMK ("MMK rate not set" when missing), latest report with Below target, report trend (change, "No change", "Lower than last report", first 5 then Show all), "Hold confirmed below target" judged by the report that stood at confirm, papers review link.
- The retake rule (`currentRegistrations`) moved to `src/lib/server/topik-current-registrations.ts` and now also feeds the student checklist session.
- Validation: typecheck, lint clean; 1216 tests pass, 0 fail; db test 2/2 on UAT student 13 (read-only, counts unchanged); build run before commit. Security: no blocking finding. Edge-cases: B1 (Opens badge) fixed and re-verified. ui: one Myanmar badge wrap at 375 px fixed.
- Open: unseen card states (Opens, No change, Show all, Retired, Certificate held, error) go to the area 09 UAT. Next: area 09 edge-case review, UAT, retro.

## 2026-12-07 — Area 10 UAT (live loop on UAT student 13) and fixes

- UAT on student 13, both apps: steps 1–11 pass (writing review with one Fix needed and attempt 2, application sent, practice booked and shown on Consultations with the purple badge, school interview, Not accepted then Accepted with invoice, receipt completes without review, certificate opens Visa, History names and times, no staff note on mobile). Practice Complete not testable (time-gated: unlocks when the call starts); the practice was cancelled. Look checks: en/my, light/dark, desktop and 375 px.
- Environment: R2 bucket CORS now allows `http://localhost:3000` (owner, 2026-12-07); before that every admin staff upload failed.
- Fixes `d59a70d`: `StageTasksCard` shows step progress for a current task with no student papers (new `stage-task-subtitle.ts`); review copy uses the real checks count; a failed staff upload disables only Save (it used to lock the whole Record sheet). The db test moved to student 13 in `32a748d`.
- Open: the Fix-chip carry into the fix dialog (to try on area 09's student 1240); the turn pill still reads Student on staff-recorded tasks; Myanmar admin shows some English dates.

## 2026-12-07 — 13.5 Guides and templates (admin)

- `/settings/guides` (linked from My account as "Guides & templates"), any active staff: Guides and Templates tabs, Active/Archived filter, search, 30 per page, all in the URL; table at 1024 px and up, cards below. New/Edit dialog with English required and Myanmar optional; a stale version shows "Someone else changed this; reload"; Archive (with confirm) and Restore, no delete. Save is locked while saving.
- Server: `src/lib/server/chat-content.ts` (one engine for both tables), `chat-guides.ts`, `chat-templates.ts`, GET `/api/guides` and `/api/reply-templates`, Server Actions in `src/features/chat-content/actions.ts`.
- Inbox: Share a guide drawer (`shareGuide`, HMAC id `action-guide-<requestId>`, retry-safe, `STUDENT_DEACTIVATED`/`ARCHIVED`/`NOT_FOUND`/`CHAT_FAILED`), guide card in the thread, Templates ▾ fills the composer.
- Mocks removed: the 13.4 `mocks/composer-mocks.ts`, `MockDrawer.tsx` and the `inboxWorkspace.action.mock.*` keys.
- Validation: typecheck, lint (one existing warning), 1237 tests pass, 0 fail, `chat-content.db.test.ts` 6/6 rolled back, build. Security: 2 minor fixed. Edge-cases: 2 blocking fixed and re-verified; accepted items in `meetta-v3/docs/features/13-chat.md` §13.5. ui: the 768 px clipping fixed.
- Next: area 13 UAT, then the retro.

## 2026-12-07 — 11 Visa area UAT fixes (admin)

- `recordStepOutcome` refuses More documents with `PAPERS_WAITING` ("Review the student's new papers first.") while `visa-papers` is `submitted`: a correction used to reopen the step under an undecided resend, so the student's next send orphaned the open attempt (found in UAT step 7). Mobile also refuses a second attempt while one is `submitted` (meetta-v3 `c33ba83`). Area 10's `application-records.ts` maps the new code to `INVALID` (cleared with area 10).
- B1: paper-scope chat events post only when the decision closes the attempt, one line per paper from its final review; a reopen after the close posts none (accepted).
- Reused papers on the 08 rail show no Request a new copy; the read-only embassy receipt reads "Handed in" (badge and history).
- Repair on UAT student 13 (user and 09–11 lead approved; dry run rolled back first; the decide transaction's own code; no chat event): `submission_reviews` 191168a7… (attempt 3 `90cee744…`, bank-statement, changes_requested, "Superseded by attempt 4."); submission `90cee744…` → changes_requested; visa-papers step `b7bfe7d9…` → completed; Visa task `0d135f50…` → completed; journey `1c5441ea…` current_stage → arrival.
- Validation: typecheck, lint clean; 1243 tests pass, 0 fail (new: PAPERS_WAITING both ways, decided case still records, four B1 cases); `application-records.test.ts` 19/19. UAT steps 1–6, 8, 9 pass; step 7 rerun after this commit.

## 2026-12-07 — Inbox loading and look polish (user request)

- The Inbox frame (tabs, search, conversation header, composer, side panel) stays on screen while data loads. Only thread rows, messages and the side panel show matching skeletons, also when switching tab or chat.
- Starting tab: Waiting when at least one thread waits, otherwise All. A tab in the URL wins, and clicking a tab always writes it.
- Tabs use the dark pill of Guides & templates, with a Waiting count badge and hover and focus states.
- Avatars: the student's Google photo (`users.image` through `googleImage()`, added to the inbox thread read; no schema change). Without one, the initial on one of 8 soft tones chosen by student id, in light and dark.
- Phone: 44 px touch targets on the tabs and load-more.
- Validation: typecheck, lint, 1243 tests pass, build. Checked in the browser at 375/768/1440 in English and Myanmar, light and dark, on test students only. Not seen yet: the Waiting badge (no waiting thread), the iPhone keyboard.

## 2026-12-07 — 09 area review fix: card slip links

- `useLongTermGoals` refetches every 4 minutes, so the card's 5-minute signed slip links never expire on screen (area 09 edge-case review, finding 1). The other review findings are non-blocking refactors, listed under "Area review follow-ups" in `docs/features/09-topik-bank-balance-review.md`. Validation: typecheck, lint, build.

## 2026-12-07 — Area 09 retro (TOPIK and bank balance)

- UAT accepted on new test student 1240 (permanent test data). Lessons: reserve one untouched test student per area until its own UAT (student 13 was spent on a handover); the top lead owns shared dev servers and a build-slot queue (the mobile server died 3 times mid-UAT); the grill checks that template content an area reads exists (missing step guidance left the fix dialog with only "Other" and an empty "How to prepare" card); every teammate, reviewers included, tests only on the named test records.
- Open: hide the empty "How to prepare" card (after the shared-screen freeze); TOPIK and bank guidance lines (user's content list); deferred refactors in `telent-os/docs/features/09-topik-bank-balance-review.md` "Area review follow-ups".

## 2026-12-07 — White text on primary buttons

- Restored the shared primary foreground to white in both themes. Verified the Add student button in the browser and checked the shared token in the loaded CSS.
- Typecheck passed. Lint reported one Inbox test warning. The full suite missed the catalog import timing threshold, and the timing test passed on its own.

## 2026-12-07 — 11 Visa retro

- Keep: one-off data repairs run as a dry run first through the app's own code and need the user's yes; the agent UAT runs before the user's checks.
- Changed: the grill checklist asks for a design of every screen state (locked included) and for how each staff correction behaves while the student's send waits. edge-cases gets a staff × student state cross-check (the line was handed to the user, since this session couldn't edit `.claude/agents`). The user will add web test logins for students 1111/1112/1240 (ROADMAP reminders).
- Slowest: the permission-check outages, slow Neon and build pauses; no agent login for a locked-stage student.
- Leftovers (N1, N3–N9, the warning beside PAPERS_WAITING, the receipt header count, legacy visa files) run in their own session.

## 2026-12-07 — 11 Visa leftovers (admin)

- Result dialog: the "already sent new papers" warning now comes from the server (`visaResult.resent` in `visa-case.ts`) and is hidden while visa papers wait for review (the save fails `PAPERS_WAITING` then). Read-only review pages (`decide: false`, the Embassy receipt) drop the "1 paper · 0 OK" count and the paper status (`ReviewPapers` `readOnly`).
- Area review: the visa case reads run in parallel and the embassy attempt count reuses the latest-attempt read (N3); save outcomes (toast, close, reload on `STALE`) live in `useVisaRecord` (N5); the card's detail line is `detailText` with the Yangon date helpers (N6; dates now show the weekday like the embassy date); `resentSinceMoreDocuments` moved to the server (N7). Skipped N4: reusing the `queries.ts` fetch helpers means exporting them from a shared file other areas are editing. The duplicate result/appointment/papers reads inside `loadVisaFacts` stay (shared 09.0 module, other callers).
- Validation: typecheck, lint (one existing Inbox warning), tests 1262 pass / 0 fail, build.

## 2026-12-07 — 02.7 Consultation call outcome shortcut

- After an open call starts, **Mark as completed** on the student’s Consultation call row opens **Record outcome** with Completed selected. Saving uses the existing outcome flow.
- Typecheck passed, lint had one existing Inbox warning, and 1263 tests passed. In Chrome, the shortcut was hidden on both completed test records. The open-call click-through is pending an eligible test booking.

## 2026-12-07 — Reload on Students and Student detail

- Added header reload buttons. The list reloads its current query, and detail reloads the current student's data. Both keep the current URL and show progress while fetching.
- Verified in Chrome with the list search and page size set and with the Profile tab selected. Typecheck and 1263 tests passed. Lint reported one existing Inbox warning.

## 2026-12-07 — Pointer cursor on admin controls

- Added a shared cursor rule for enabled buttons and tabs, including the student detail tabs and journey stepper.
- Verified the compiled CSS. Typecheck and 1264 tests passed. Lint reported one existing Inbox warning. The browser could not start in the workspace sandbox.

## 2026-12-08 — Consultation step buttons and header button size

- Consultation card on the student page: step 2 always shows **Mark as completed** next to Reschedule while a booking is open; before the start time it is greyed out with "Opens when the call starts at <time>" (the server still refuses before start). Step 3 shows **Record** while it is the current step (call completed, no outcome) and opens Record outcome. Step 4 shows **Create plan** (the plan page) while it is the current step.
- Reload, Plan, Record contact, Record outcome, Set next action and the step buttons share one size (`pillActionClass`: 36 px, rounded, 14 px text). The Students list Reload keeps its own size.
- Validation: typecheck, lint (one existing Inbox warning), 1330 tests pass. Signed in on test student 21 (Create plan; every header and step button 36 px) in en light, my dark and 375 px. Not seen live: the open-call and Record states (no test student has an open booking or a completed call without an outcome).

## 2026-12-08 — Compact stage tabs on the student page

- The six stage tabs (Consultation … Study & career) are smaller: each pill fits its label on one line (no wrap), 24 px number circle, sub-line in 12 px, tighter padding; height 84 → 54 px on desktop. Narrow screens still scroll sideways.
- Validation: typecheck, lint; tests pass except `booking-purpose.test.ts`, which flags another session's uncommitted `student-accounts.ts`. Checked on test student 21 in en light, my dark and 375 px.

## 2026-12-08 — Stage tabs: equal pills (user)

- The six stage tabs are now equal-width pills with equal gaps across the full width, content centred, each with a light outline (selected: blue border on a light blue tint); the strip is fully rounded from `sm` up. A long label wraps to two lines inside its pill. Checked on test student 21 in en light, my dark and 375 px.
