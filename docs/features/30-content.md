# 30 — Content

Docs review 2026-12-15: security 3 blocking + 10 non-blocking, edge-cases 3 blocking + 17 non-blocking, all folded in; reviewers rechecked the blocking fixes; SQL dry runs rolled back (nothing kept).

Platform: Admin (`telent-os`) + Web (`meetta-landing`) · Website side: [web 30](../../../meetta-landing/docs/features/30-content.md) · SQL: [`meetta-v3/docs/sql/30.1-content.sql`](../../../meetta-v3/docs/sql/30.1-content.sql)

## Goal

Staff write the website's videos, shorts and posts in a new **Content** page in the OS sidebar, check them against trust rules (official source, student consent, deadline), optionally send them to review, and publish them. The website (areas 32 and 33) shows only published items: Stories & Guides, the home page feature, and onboarding results. Grilled 2026-12-15 (13 questions). Designs: `landing-page-images/os/` CNT-01 (list), CNT-02 (create and edit), CNT-03 (review and publish), built in the current OS look (Q11).

## Current state (from code)

- No content tables, page or editor. The OS has chat **Guides & templates** (`/settings/guides`, area 13.5): plain text for chat, unrelated to the website; kept as is.
- One private R2 bucket (`R2_*` in `.env.local`), files reached by short signed links (`src/lib/server/r2.ts`). No public storage.
- No rich-text editor in any repo. Tiptap is new (approved in the grill, Q4).
- meetta-landing reads the same Neon database; its old `sthl-posts` branch builds posts from markdown files in the repo (not used; Content replaces it).

## Steps

| Step | Scope | Repos |
|---|---|---|
| 30.1 Content basics | SQL (three tables, view, triggers), sidebar item, list, create and edit page with Tiptap, image upload to the public content bucket, Save draft, Publish with the checklist dialog, Save changes, Archive, Restore, Delete draft, History | meetta-v3 (SQL, Prisma models, docs), telent-os |
| 30.2 Review | Send to review, review page with the checklist, Request changes with a comment, In review filter and count | telent-os |
| 30.3 Website read layer | Remove migrations and migrate scripts, `prisma db pull`, read-only published-content queries with tests, `typecheck` script | meetta-landing |

Prerequisite for 30.1 building: the public content bucket and its URL from the user ("Reminders for you" in `ROADMAP.md`).

### 30.1 Content basics

**Base commits:** meetta-v3 `af27f79`, telent-os `d186f5c`, meetta-landing `e426bf6` (`dev`, 2026-12-15; the HEADs when building started).

#### Who

Any active staff member (`admin` or `super_admin`) reads, writes, publishes, archives and restores (Q1). No new role. Every read and action calls `getStaff()` first; `created_by`, `updated_by`, `published_by` and event actors always come from the session. A student session gets 401. The database triggers refuse a writer who isn't active staff.

#### Sidebar

**Content** (`Clapperboard` icon from lucide) directly under **Announcements**, no count badge (the In review count sits on the list's filter chip, 30.2).

#### Content list (`/content`, CNT-01)

- Laid out like Programs and Employers: `WorkspacePageHeader` "Content", description "Videos, shorts and posts for the website.", action **Create content**.
- Toolbar: search ("Search title, university or route": title, university name, route name; debounced, in the URL as `?q=`), and filter chips **All {n} · Videos {n} · Shorts {n} · Posts {n}** (30.2 adds **In review {n}**). Counts come with the page and ignore the chip but follow the search. At 375 px the chips are one line that scrolls sideways, under the search.
- Table in a card (shared `Pagination`, 20 per page, newest `updated_at` first, `TableSkeleton` while loading); stacked rows below 768 px like Employers.

| Column | Value |
|---|---|
| Title | title (bold, one line); muted line "{Kind} · {Category} · {Language}" |
| Where it shows | "Featured" while featured, else "Stories & Guides"; muted line: "Results · {route names or goals}" when it has routes or goals, else "—" |
| Trust | first that applies: "Source missing" (warning text, any item without `source_url`), "Consent ✓" (student shown and consent date), "Deadline {date}" (Yangon), "Closed" (deadline passed); else "—". Muted line: the last editor's name |
| Status | badge Draft (grey) · In review (amber) · Published (green) · Archived (grey outline); muted line: last update date |
| Action | **Edit →**; "★ Featured" label beside it while featured |

- Empty: "No content yet" / "Create a video, short or post for the website." Search with no match: "No content matches "{q}"." Error: "Couldn't load content." + **Try again**.
- Refresh: on load and window focus; every write invalidates the list and the item.

#### Create and edit page (`/content/new`, `/content/[id]`, CNT-02)

A full page (not a dialog: the form is long), one card with the design's sections, current OS inputs (`FormField`, `Input`, `Select`, `Textarea`), two columns from 1024 px, one column below; on phones the action buttons sit in a bar fixed to the bottom.

Header: "Create content" / "Edit content", kind switch **Video · Short · Post** (segmented, as CNT-02). Video ↔ short keeps the link with no confirm; a switch to or from Post confirms "Switch to {kind}? The {video link | post body} will be removed." and clears it. Once an item has ever been published it can't switch to or from Post (the switch shows only Video · Short, or only Post; the trigger refuses it too). Buttons by status (status table below).

| Section | Field | Rules |
|---|---|---|
| Basics | Title | required, 1–140, one line |
| | Language | required: Burmese (default) · English · Korean (Q3) |
| | Summary | optional, ≤300; shown on website cards and under the title |
| | Cover image or thumbnail | upload (JPEG/PNG/WebP picked, resized in the browser to JPEG ≤1600 px like area 29, ≤2 MB after resize); shows the file name, a preview and **Replace**; required to publish a post, and a video or short whose link is not YouTube (Facebook, TikTok and short links give no thumbnail of their own); optional for a YouTube video or short, which the website shows with the YouTube thumbnail (user, 2026-12-17). The SQL CHECK requires it only for posts; the not-YouTube rule is the app's (`publish-rules.ts`), and the form marks the cover "Required to publish" in both cases |
| | Video link | videos and shorts: a `https://` YouTube, Facebook or TikTok link (Q5); required to publish. Under the field, the player the website will show (same embed rules as meetta-landing `video-embed.ts`, without autoplay; `video-embed.ts` here), or "No preview for this link" for short links and pages that aren't a video (user, 2026-12-17). TikTok uses TikTok's Embed Player (`player/v1/<id>?rel=0`); TikTok limits embeds per domain, and a limited player shows its own "Watch this video on TikTok" card (seen on localhost, 2026-12-17) |
| | Length (minutes) | videos and shorts, optional, 1–600 |
| Topic and links | Category | required: Student stories · Career paths · Scholarships · Life in Korea · Study guide · Learn Korean · Inside Meetta |
| | Related routes | optional, several, searchable multi-select of active routes (name_en); an inactive route already linked shows "{name} (inactive)" and stays unless removed |
| | Related university | optional, searchable select of the 81 universities, "Any" when empty |
| Where it shows | Show in results for | optional tick list of onboarding goals: Degree · Job · Scholarship · Fast start · Family (labels from the onboarding goal copy) |
| | Next-step button | required to publish: Find my path · Check my scholarship options · Learn Korean with HiSeya · Book a free consultation |
| | Featured until | optional date; featured on Stories & Guides and Home while today (Yangon) ≤ this date |
| Trust and dates | Official source link | `https://` link; marked **Required to publish** for every item (user, 2026-12-17; before: only Scholarships, Study guide or a date set) |
| | Applications open | optional date |
| | Application deadline | optional date, not before Applications open; the page shows the status the website will show: Upcoming · Applications open · Closing soon (7 days before) · Closed |
| | Published | read-only: "On publish" or "{date} by {name}" |
| Student consent | Student shown | optional name, ≤80 (Q7); staff only, never on the website |
| | Consent signed on | date; required to publish when a student is named |
| Body (posts only) | Tiptap editor | toolbar Bold · Italic · H2 · Bullet list · Link · Image (StarterKit subset, Link, Image, FileHandler); images upload like the cover and go in at the cursor; links `https://` only; required to publish; ≤256 KB stored |

- No field is checked against today: a past featured-until means not featured, a past deadline shows Closed; both are allowed at save and publish (edge-cases B3).
- **Deadline status** (one shared function, Yangon dates; the website uses the same rules): Closed when today > deadline; Closing soon when deadline − 7 ≤ today ≤ deadline; Upcoming when today < applications open; Applications open when open ≤ today, or no open date and a deadline; none when no dates.
- **Published** row: drafts (also a restored one) show "On publish"; an earlier publish stays in History.
- **Uploads:** Save, Publish and Save changes are off while an image upload runs; an upload finishing after a save marks the form unsaved.
- **Paths fields (area 31):** a "Home page" section under Featured with a **Show in Paths** tick and two one-line fields, "Was considering" (`pathBefore`) and "Found with Meetta" (`pathAfter`), 1–80 characters each. The tick needs both lines and a Summary (`required` / `requiredForPaths`). Rules, errors and the website side: [meetta-landing 31, 31.1](../../../meetta-landing/docs/features/31-website-shell.md#311-paths-fields).
- **History** (below the card, collapsed on phones): one line per event, newest first: "{Action} by {name} · {date time}" and a requested-changes comment in a quote.
- Leaving with unsaved changes asks "Leave without saving?". Only link clicks and closing the page are guarded; the browser Back button isn't (known gap, as on every other OS page).
- `/content/new` shows **Save draft** only; **Publish** appears once the draft exists (lead decision, edge-cases N10).
- **Archive** is off while the form has unsaved changes.
- Unsaved new item: nothing is stored until **Save draft** (Q8: no autosave). A failed image upload blocks only its field ("Couldn't upload the image. Try again."); the rest of the form stays usable.

#### Publish checklist (Q10)

**Publish** (from a draft, or 30.2 from review) opens a dialog "Publish to the website?" with five lines; Publish stays off until all are ticked:

1. Student consent checked (auto-ticked and locked when no student is named or a consent date is set; otherwise unticked and locked with "Add the consent date first")
2. Thumbnail and title follow the style guide (manual)
3. Next-step button set (auto, from the CTA field)
4. Facts checked against the official source (manual)
5. No fees or promises the team hasn't agreed (manual)

Before the dialog the form is validated against the publish rules; a missing field is named inline ("Add a cover image to publish."). The ticks are stored on the `published` event. Publishing an archived item isn't possible (Restore makes it a draft first).

#### Status table

| # | Status | Staff (any admin) sees | Website | Can still do |
|---|---|---|---|---|
| 1 | Draft | Edit page; **Save draft**, **Publish**, (30.2) **Send to review**, **Delete draft** (only if never published) | nothing | edit, publish, delete for good if never published (a restored item keeps its publish history; security N2) |
| 2 | In review (30.2) | Review page: read-only form, checklist, comment box; **Request changes**, **Publish** | nothing | request changes (→ Draft with comment), publish |
| 3 | Published | Edit page; **Save changes** (rules and checklist rechecked: a save that breaks a publish rule is refused, no checklist again), **Archive** | shown; edits live on save (Q8) | edit, archive |
| 4 | Archived | Read-only page; **Restore** | removed | restore (→ Draft) |

Worked examples: (1→3) Hsu Wai writes "GKS scholarship 2027", sets the source and CTA, ticks the checklist, publishes: version 2, on the site. (3) She fixes a typo with **Save changes**: version 3, live at once, `updated` event. (3, refused) She clears the source link and saves: "Add an official source link to publish." (3→4→1) She archives it after the deadline; later **Restore** brings it back as a draft, published again only through **Publish**.

#### Stale and simultaneous actions

Route links are written only inside `saveContent` / `publishContent`, in the same transaction as the item update that bumps `version` (security N3). Every write sends the item's `version`; the server locks the row (`SELECT … FOR UPDATE`) and refuses a different version with `STALE`: "Someone else changed this. Reload to see the latest." (the form keeps its input; **Reload** replaces it). Create sends a `createKey` (uuid made when the page opens): a double click or retry returns the same item. Delete of a draft that someone moved on meanwhile: `STALE`. Two publishes at once: the second is `STALE`. Every save, publish and archive updates the `content_items` row (`version = version + 1`), even when only routes changed; routes are replaced in the same transaction after `SELECT … FOR UPDATE` on the item (edge-cases B2). Create: `INSERT … ON CONFLICT (create_key) DO NOTHING RETURNING id`; on no row, return the existing id only when its `created_by` is the session user (else `INVALID`), and write the `created` event only for a real insert. An item deleted in another tab: `NOT_FOUND` "This item was deleted." + **Back to Content**.

#### Server

| Action / read | Input | Result |
|---|---|---|
| `GET /api/content` | `?page&q&kind` | `{ total, counts: { all, video, short, post, inReview }, items: [ListItem] }` |
| `GET /api/content/[id]` | — | `{ item: Item, history: [Event] }` |
| `GET /api/content/options` | `?item=<id>` | `{ routes: [{ id, name, active }], universities: [{ id, name }] }`: active routes plus the item's linked ones |
| `createContent` | `{ createKey, ...fields }` | `{ id, version }` or `{ error }` |
| `saveContent` | `{ id, version, ...fields }` | `{ version }` or `{ error }` (draft and published) |
| `publishContent` | `{ id, version, checklist, ...fields? }` | `{ version }` or `{ error }`: from `draft` it saves the form and publishes in one transaction; from `in_review` (30.2) it takes `{ id, version, checklist }` only and publishes the stored row (fields → `INVALID`; edge-cases B1) |
| `archiveContent` / `restoreContent` | `{ id, version }` | `{ version }` or `{ error }` |
| `deleteContentDraft` | `{ id, version }` | `{ ok: true }` or `{ error }` |
| `uploadContentImage` | `FormData { file }` | `{ key, url }` or `{ error }` |

As built: actions take the form values nested as `fields` (`saveContent({ id, version, fields })`); results are `{ ok: true, … }` or `{ ok: false, error, fields? }` with `fields` mapping a field (or `checklist`) to a `content.errors.*` key; the list also returns `page`, `pageSize` and each row's `universityName`. Errors: `UNAUTHORIZED`, `INVALID` (with field names; without = wrong status), `NOT_READY` (publish-rule keys), `STALE`, `NOT_FOUND`, `FAILED` (also when the content bucket env is unset). Extra refusals: an empty Tiptap body counts as no body; WebP with EXIF refused; a newly linked route must be active (`routeInactive`); `publishContent` from `in_review` already built here.

```json
{ "id": "12", "kind": "post", "status": "published", "language": "my", "category": "scholarships",
  "title": "GKS scholarship 2027: who can apply and how", "updatedAt": "2026-12-15T04:00:00Z", "updatedByName": "Hsu Wai",
  "featured": true, "routes": ["GKS-U full undergraduate scholarship"], "goals": ["scholar"],
  "trust": { "kind": "deadline", "date": "2027-03-01" }, "version": 3 }
```

- The server checks the body's JSON byte length ≤ 262144 before the database (the SQL size check measures the compressed size), refusing with `INVALID` "The post is too long."
- One zod schema per form in `src/features/content/schemas.ts`, shared by form and actions; the publish rules live in one function `publishProblems(item)` (`src/features/content/publish-rules.ts`) used by the form, the actions and the tests, mirroring the SQL CHECK.
- Tiptap JSON is checked strictly on the server: only the listed nodes (doc, paragraph, heading, bulletList, listItem, text, image), marks (bold, italic, link) and attributes (`link.href` starting `https://`, `image.src`/`alt`, `heading.level = 2`); anything else is `INVALID`. Image `src` must equal `R2_CONTENT_PUBLIC_URL + '/'` + a key matching the `cover_key` pattern (no prefix-only match). In the editor, Link allows `https` only (`protocols` / `isAllowedUri`) and Image has `allowBase64: false` (check option names with Context7 when building). (security B3)
- Images: `uploadContentImage` checks the staff session, then reads the file's first bytes: JPEG (`FF D8 FF`) or WebP (`RIFF….WEBP`) only, never the browser's `file.type` or file name; ≤2 MB; a JPEG carrying an EXIF (APP1 `Exif`) segment is refused (the browser resize strips it; this keeps phone GPS data out of the public bucket). It writes `content/<server uuid>.<jpg|webp>` (extension from the bytes) to `R2_CONTENT_BUCKET` with `Content-Type` `image/jpeg` or `image/webp` set by the server and `Cache-Control: public, max-age=31536000, immutable`, and returns the key and public URL. SVG, HTML and anything else is `INVALID`. (security B2, N5)
- `R2_CONTENT_*` uses its own R2 token scoped to the content bucket only; the content writer is a separate client in `content-images.ts` that takes only generated `content/` keys, so a private student file can never be written to the public bucket. (security N6)
- Replaced or removed images are left in the bucket (shortcut: no cleanup job; revisit if storage grows). If a student withdraws consent, the lead deletes that item's image objects by key by hand. (security N7)
- Logs: ids, action and error code only.

#### Files (one editor each)

| Files | Editor |
|---|---|
| meetta-v3: `docs/sql/30.1-content.sql` (applied by the lead after approval), `prisma/content.prisma` (models mirroring the result), `docs/database.md`, `server/staff-only-intake.test.ts` (content tables forbidden in mobile code; no file in any repo's `src/` or `server/` mentions `content_cleanup`), `npm run db:generate` | backend (meetta-v3) |
| telent-os: `src/lib/server/content.ts` (+ tests, + `content.db.test.ts` behind `REVIEW_DB_TEST=1`), `src/lib/server/content-images.ts`, `src/lib/server/r2.ts` (content bucket client), `src/app/api/content/**`, `src/features/content/{actions,schemas,publish-rules,tiptap-schema}.ts` (+ tests), `package.json` (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-image`, `@tiptap/extension-file-handler`; check current names with Context7), `.env.example` (`R2_CONTENT_BUCKET=`, `R2_CONTENT_PUBLIC_URL=`), `npm run db:pull` | backend (telent-os) |
| telent-os: `src/features/content/queries.ts`, `components/ContentView.tsx`, `ContentEditor.tsx`, `ContentBodyEditor.tsx`, `PublishDialog.tsx`, `ContentHistory.tsx`, `src/app/(workspace)/content/**`, `AppSidebar.tsx` | ux (flows, states, queries) and ui (layout, look) |
| telent-os: `en.json`, `my.json`: `content.*`, `sidebar.content` | ux |

#### Acceptance checks

- [ ] Content sits in the sidebar under Announcements, highlighted on `/content`, `/content/new`, `/content/[id]`; the 375 drawer opens.
- [ ] Create a post, a video and a short ("UAT 30 …" titles); Save draft; reopen shows every field as saved; a double-clicked create makes one item.
- [ ] Publish is refused with named fields for each missing rule (cover for posts and for videos or shorts whose link is not YouTube, CTA, body or video link, source, consent date); the checklist dialog needs all five ticks; the `published` event stores them.
- [ ] Save changes on a published item updates it at once; a save that breaks a rule is refused; Archive hides it from `published_content`; Restore returns it as a draft.
- [ ] Delete draft removes a never-published draft with its history; a published, archived or restored-after-publishing item can't be deleted (button hidden, action and trigger refuse).
- [ ] Upload: an `.html` file renamed `.jpg` with `type=image/jpeg` is refused; a WebP is stored as `.webp` with `image/webp`; a JPEG with EXIF is refused.
- [ ] Two tabs: the second save gets `STALE` and keeps its input.
- [ ] Tiptap: bold, italic, H2, bullets, https link, pasted and dropped images upload to the content bucket and show; a `javascript:` link or a foreign image src is refused by the server.
- [ ] Image upload: a 6 MB photo is resized and uploads; a failed upload blocks only that field.
- [ ] Search by title, university and route; chips and counts match the rows; pagination.
- [ ] A student session gets 401 on every route and action.
- [ ] Dark mode, Myanmar, 1280 px (table fits its card) and 375 px (chips scroll, stacked rows, fixed action bar).
- [ ] SQL: `REVIEW_DB_TEST=1` tests every trigger rule rolled back (non-staff writer, stale version, each status move, frozen content in review and archived, publish CHECK, draft-only delete, cleanup setting only on "UAT 30" rows), a direct history delete or truncate refused while deleting a draft removes its events.

### 30.2 Review

Base commits: telent-os `fd1e423` (meetta-v3 `bade91d`, no change expected: the 30.1 SQL already allows `in_review`, `sent_to_review` and `changes_requested`). No grill: every rule below was decided in the area grill.

- Request changes is the only way out of review (any admin, comment required); there is no separate Back to draft.
- Edit page of a draft gains **Send to review** (same publish-rule validation, no checklist): status In review, `sent_to_review` event.
- `/content/[id]` of an In review item is the review page (CNT-03): amber card "Sent by {name} · {date} · {Kind} · {Category} · {Language}", **Before you publish** with the five lines (same rules as the publish dialog, ticked here instead of in a dialog), comment box "Comment to the editor (shown with "Request changes")", then the read-only form. Buttons **Request changes** (comment required, 1–1000: status Draft, `changes_requested` event with the comment) and **Publish** (all ticks). When Publish finds a publish rule broken (the form is read-only here), a red notice above the review card lists what is missing and points to Request changes (area 30 review N3).
- Any admin may review, including the writer (Q2: review is optional, not two-person).
- List chip **In review {n}**; the draft's edit page shows the latest `changes_requested` comment in an amber note above the form while the item's `version` equals that event's `version` (so it disappears on the next save).
- Server: `sendToReview`, `requestChanges` (`{ id, version, comment }`), `publishContent` from `in_review`.
- Acceptance: the DB test adds in_review → published (unchanged content) against the trigger; publish from review with changed fields → `INVALID`; send, request changes with a comment (shown on the draft), send again, publish from review; stale review actions refused; the In review chip count matches.

### 30.4 University photos to the public bucket (user's ask 2026-12-16)

Repos: telent-os, meetta-v3. The public content bucket is `meetta-website-contents` (user's choice 2026-12-16); campus photos move there from the private student bucket, because they are public anyway and the website (area 33) will show them.

- OS: the Campus photo panel uploads through the content R2 client (`R2_CONTENT_*`) under the existing key format `universities/<id>/<uuid>.jpg` (DB CHECK unchanged); reads return `R2_CONTENT_PUBLIC_URL + "/" + photo_key` instead of 24 h signed links. The private bucket keeps only student files.
- Mobile backend (meetta-v3): photo links become the same public URL (env `CONTENT_PUBLIC_URL`, no bucket keys needed).
- Move: copy each existing photo (1 today) to the public bucket, check it loads, switch the code, then delete the old private copy on the user's OK.
- Acceptance: upload, replace and remove a campus photo in the OS; the list thumbnail, the onboarding card and the application campus box load from the public URL; no student file is in the public bucket.

### 30.3 Website read layer

Details in [web 30](../../../meetta-landing/docs/features/30-content.md). Base commits: set when 30.2 commits.

## Decisions from grilling (2026-12-15)

1. Any admin writes and publishes; no new role (Q1, user chose B over a new `editor` role).
2. Review is optional: Save draft, Send to review, Publish; review page with checklist and Request changes (Q2 A).
3. One item, one language (Burmese, English or Korean); every site locale shows every item with its language tag. Exception to the English-required rule (Q3 A).
4. Pictures (covers, thumbnails, post images) upload to a new public R2 bucket for website content only; posts use the Tiptap editor (Q4 A + Tiptap).
5. Videos and shorts are YouTube, Facebook or TikTok links played by that platform's player on tap; thumbnails are uploaded (Q5 B). TikTok plays in TikTok's Embed Player (`player/v1`), 2026-12-17.
6. Links are real: related routes (several) and university (optional); "Related scholarship" dropped (GKS is a route); "Show in results for" is a tick list of onboarding goals; results cards show the cover or thumbnail (Q6 A, area 33).
7. Consent is the student's name plus a signed date, no file, no account link, never public (Q7 A).
8. Edits to a published item go live on save; Archive / Restore (to draft); only never-published drafts can be deleted (a restored item keeps its publish history); stale saves refused (Q8 A).
9. meetta-landing follows the OS and mobile flow: no migration files, schema from `meetta-v3`, `prisma db pull` (Q9).
10. Five-tick publish checklist; consent and CTA tick themselves; ticks stored on the publish event (Q10 A).
11. Current OS look and density with the design's content (Q11 A).
12. Test items are titled "UAT 30 …"; after UAT the lead deletes them by id with their routes, history and images in one transaction (`SET LOCAL meetta.content_cleanup = 'on'`; the trigger lets it delete only rows whose title starts "UAT 30"), covered by the user's one OK (Q12 A).
13. Steps 30.1 basics, 30.2 review, 30.3 website read layer (Q13 A).

Lead decisions (low stakes): categories are a fixed list of seven; shorts show in "Quick answers", videos and posts in "Latest"; featured by date; the website shows the most recently updated featured video (`updated_at`, changed by area 31 decision 3: any save of a published item counts); deadline status computed from dates (Closing soon 7 days before); source required for Scholarships, Study guide and dated items (since 2026-12-17: every item, SQL `30.2-content-publish-rules.sql`; the cover is required for posts and for videos and shorts whose link is not YouTube, the latter in the app only); summary, length and applications-open fields added (the website design shows them); no scheduled publishing (Published shows "On publish"); no autosave; history shown on the edit page (the design's "Settings · SET-03" activity log doesn't exist); a published item can't switch to or from a post (video ↔ short is fine); body image `src` is checked against the current `R2_CONTENT_PUBLIC_URL` (if that URL ever changes, existing bodies need a one-off rewrite: noted, not built); website URLs use the id (`/stories/{id}-{ascii-slug}`, area 32), so no slug column; replaced images stay in the bucket.

## Links

- [Web 30](../../../meetta-landing/docs/features/30-content.md) · [22 Announcements](22-announcements.md) (page pattern) · [29 University images](29-university-images.md) (upload and resize) · [21 Employers](21-employers.md) (list pattern)
