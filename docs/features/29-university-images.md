# 29 — University images (admin)

> Grilled 2026-12-15 (8 questions). Security review 2026-12-15: nothing blocking, 6 non-blocking folded in; SQL dry run 7/7 rolled back. Edge-cases review 2026-12-15: 4 blocking, 11 non-blocking, all folded in. Docs and SQL approved by the user 2026-12-15; SQL applied 2026-12-15. 29.1 building.

Platform: Admin (`telent-os`) · Other side and schema: [meetta-v3 29](../../../meetta-v3/docs/features/29-university-images.md) (decisions, status table, stale and simultaneous actions, test data live there).

## Goal

Staff upload, replace and remove one campus photo per university, and see at a glance in the Universities list which universities have one. Mobile shows it in step 29.2.

## Current state (from code, 2026-12-15)

- University page (`UniversityDetail.tsx`, 746 lines): header with **Edit university** (`UniversityDialog`, versioned save), main column Programs, Requirements, History; side column (20rem) Students, Contacts. Data from `GET /api/universities/[universityId]` (`getUniversity` in `src/lib/server/catalog.ts`) through `queries.ts`.
- Universities list (`UniversitiesView.tsx`): columns University, Region, Routes, Programs, Needs check; `listUniversities` in `catalog.ts`.
- History rows: `university_histories` written by `createEditWriter` (`catalog.ts`) and the import (`catalog-import.ts`); shown with `historyLines` (`src/features/universities/history.ts`).
- R2: `src/lib/server/r2.ts` has a reader (`presignGet`, 300 s) and a staff-upload writer (`presignPut`, `head`, `copy`, `remove`). Server Action body limit is 3 MB (`next.config.ts`).

## Steps

| Step | Scope |
|---|---|
| 29.1 | SQL + Prisma model; Campus photo panel; list thumbnails; history rows |

### 29.1 Campus photo panel and list thumbnails

Existing screens are the design; mocks approved as drawn (Q6). Density matches the current panels. Base commits: telent-os `0b36924`, meetta-v3 `39dbac3` (`dev`, 2026-12-15), refreshed when the build starts. Area 28 holds uncommitted hunks in `en.json` and `my.json`: stage only our own keys.

**Schema first.** The lead applies `meetta-v3/docs/sql/29.1-university-photo.sql` after your approval; backend updates the meetta-v3 Prisma model and runs `npm run db:generate`, then `prisma db pull` + generate in telent-os.

**Campus photo panel** (new `CampusPhotoPanel.tsx`), top of the side column, above Students:

```
┌ Campus photo ────────── [Replace] ┐
│ ┌───────────────────────────────┐ │
│ │        photo, 16:9 crop       │ │
│ └───────────────────────────────┘ │
│ Updated 15 Dec by Aye · [Remove]  │
└───────────────────────────────────┘
```

- **Empty:** a dashed 16:9 box, "No campus photo yet", button **Upload photo**.
- **Uploading / Removing:** spinner over the box; Upload, Replace, Remove and the confirm button stay disabled while an action runs (no double submit).
- **Error:** the old state stays; a red line under the box with the message (copy below). On `upload_failed`, a thrown action or a network error the panel also refetches the detail, so it shows what was actually saved.
- **Remove:** `ConfirmDialog` (as Retire program uses), then delete.
- **Link unavailable** (no public URL configured, or the object is gone after a change in another tab): the empty-state box with Replace and Remove still enabled; `<img onError>` refetches the detail once.
- Image is `<img>` with `object-cover`, alt "Campus photo of {name}". Light and dark use the existing card and button styles. At 375 px the panel stacks with the side column as today.

**Upload flow (no staging).** The file input has `accept="image/jpeg,image/png,image/webp"` (iOS Safari converts HEIC to JPEG; desktop HEIC is refused). The browser checks the picked file (JPEG, PNG or WebP, at most 20 MB), decodes it with `createImageBitmap(file, { imageOrientation: 'from-image' })` so EXIF rotation is applied, fills the canvas white (transparent PNG/WebP would turn black), draws it scaled so the long edge is at most 1600 px (never upscaled), and exports `image/jpeg` at quality 0.85 (far under the 3 MB action limit). The re-encode drops EXIF, GPS included (intended). A decode failure (corrupt or too large for the browser) shows `wrongType`. Images under 600 px on the long edge are accepted but look soft on phones (staff's call). The Server Action `setUniversityPhoto(formData: { universityId, expectedKey, file })`; FormData cannot carry null, so `expectedKey` empty string means no photo:

1. `requireStaff()`; zod-parses the fields (`universityId: z.coerce.number().int().positive().max(2147483647)`, `expectedKey: z.string().max(200).nullable()`, an empty value compared as null); the file must be `image/jpeg`, start with the JPEG bytes `FF D8 FF`, be at most 2 MB, and its first SOF0/SOF1/SOF2 marker must give width and height of at most 1600 px (no marker: `invalid_file`). The browser resize is a convenience; this is the rule.
2. Pre-check without a lock: the university exists (else `not_found`) and its `photo_key` equals `expectedKey` (else `stale`), so a bad id or an old page writes nothing to R2. Step 3 checks again under the lock.
3. Puts it at `universities/<id>/<new uuid>.jpg` in the public content bucket (30.4: `createCampusPhotoWriter` in `content-images.ts`, see [30 Content §30.4](30-content.md); the constant `content-type: image/jpeg`). Since 30.4 the server also refuses a JPEG with an EXIF or XMP segment (`invalid_file`); the browser re-encode never sends one.
4. One transaction: `SELECT photo_key … FOR UPDATE`; if it differs from `expectedKey`, refuse (`stale`); otherwise update the three photo columns and insert a `university_histories` row `before {"photo": <old key or JSON null>}` → `after {"photo": <new key>}`. `before` is always an object, never SQL NULL (`historyLines` reads a NULL `before` as "Created"). If the transaction does not commit for any reason (stale, not found, database error), remove the new object; when the save throws, the key is read again first: if the row already holds the new key (the commit landed) or the read fails, the new object is kept (a leftover file is harmless, a missing photo is not). The R2 put and remove give up after 30 s (`AbortSignal.timeout`, covering aws4fetch's retries; edge-cases 29.1 B1). A process crash between put and commit leaves an accepted orphan (no cleanup job; shortcut noted in the meetta-v3 doc).
5. After commit, start removing the old object; its error or slowness never changes the result.

Logging: never a URL, key or the file bytes; the university id, error name and code only.

`removeUniversityPhoto({ universityId, expectedKey })`: same lock and key check, clears the three columns, history row `before {"photo": <key>}` → `after {"photo": null}`, then removes the object after commit. A university that does not exist: `not_found`.

Every photo action (upload on an empty panel included) carries the key the staff member saw, so of two simultaneous actions the first commits and the second is refused as `stale` with its object removed; one object is left. Both actions leave `version`, `updated_at` and `updated_by` alone, so an open Edit dialog never goes stale because of a photo. `createEditWriter` (explicit SET list) and the import (explicit INSERT columns) never write the photo columns (test for each); the export selects explicit columns.

**History.** `historyLines` shows the photo rows as "Campus photo added", "Campus photo replaced" or "Campus photo removed", with who and when as for other rows. No image in the history. Photo rows carry no `version`: the "latest" tint marks the newest row that has a version, so the current-version badge stays right.

**Universities list.** Each row starts with a 40×40 rounded thumbnail (`object-cover`) before the name, inside the University cell; no photo shows the initials on the muted background. At 375 px it stays at the start of the row. `listUniversities` returns `photoUrl` (the public content-bucket URL, 30.4) per row on the current page only. `<img onError>` falls back to initials (a photo replaced or removed since the page loaded).

**Links.** `getUniversity` returns `photo: { key, url, updatedAt, updatedByName } | null` (`key` feeds `expectedKey`); `listUniversities` rows return `photoUrl: string | null`. Since 30.4 the URL is public, not signed: `R2_CONTENT_PUBLIC_URL + "/" + photo_key` (`campusPhotoUrl`, [30 Content §30.4](30-content.md)). It is null when that env is empty or the key fails the `universities/<id>/<uuid>.jpg` pattern; a read never fails for it: the list's `photoUrl` is `null` and the detail keeps `photo` with `url: null` (the key stays, so Replace and Remove still send the right `expectedKey`), and the server logs `photo.link_failed university=<id> name=<no_public_url|bad_key>`. Objects are served `cache-control: public, max-age=31536000, immutable`, so a removed or replaced photo can stay in browser and CDN caches for up to a year; if one must vanish at once, purge its URL in Cloudflare. After an action the panel calls `invalidateUniversity(queryClient, id)` (detail, history and list), so the new photo and history row show at once.

**Response shapes** (backend confirms before ux builds):

- `GET /api/universities/[id]`: adds `"photo": { "key": "universities/140/3f2b….jpg", "url": "https://…", "updatedAt": "2026-12-15T10:00:00.000Z", "updatedByName": "Aye" } | null`; `url` and `updatedByName` may be null.
- `GET /api/universities` rows: add `"photoUrl": "https://…" | null`.
- Actions return `{ ok: true }` or `{ ok: false, error: "stale" | "not_found" | "invalid_file" | "upload_failed" }`; the panel refetches the detail after every result (area review S1). Copy: `invalid_file` → `wrongType`, `upload_failed` → `failed`, `stale` → `stale`, `not_found` → `failed` (with a reload). A JPEG still over 2 MB after the 0.7 re-encode shows `failed` (area review X3).

**Copy** (`en.json` + `my.json`, under `universityWorkspace.detail.photo`; Myanmar written by ux, English fallback rule applies):

| Key | English |
|---|---|
| `title` | Campus photo |
| `empty` | No campus photo yet |
| `upload` | Upload photo |
| `replace` | Replace |
| `remove` | Remove |
| `updated` | Updated {date} by {name} |
| `alt` | Campus photo of {name} |
| `removeTitle` | Remove this campus photo? |
| `removeBody` | Students will see the university's initials instead. This can't be undone. |
| `removeConfirm` | Remove photo |
| `failed` | Upload failed. Try again. |
| `wrongType` | Use a JPEG, PNG or WebP image. |
| `tooLarge` | This image is over 20 MB. Choose a smaller one. |
| `stale` | This photo was changed by someone else. The page has been refreshed. |
| `saved` (toast) | Campus photo saved |
| `removed` (toast) | Campus photo removed |
| history `photoAdded` / `photoReplaced` / `photoRemoved` | Campus photo added / replaced / removed |

**Access:** every staff member (`admin`, `super_admin`), `requireStaff()` on both actions and both reads, as in 17.4. The R2 key is built on the server from the university id; the client never sends a key except `expectedKey`, which is only compared.

**Files (one editor each):**

| Owner | Files |
|---|---|
| backend | meetta-v3: `prisma/schema.prisma` (model `University`, back-relation on `User`), generated client. telent-os: `prisma` pull + generate, `src/lib/server/r2.ts` (`put`, optional `seconds` on `presignGet`), new `src/lib/server/university-photos.ts` + test (the two writes, lock, key check, history), `src/lib/server/catalog.ts` + test (`photo` on `getUniversity`, `photoUrl` on `listUniversities`; edit save leaves the photo columns), `catalog-import.test.ts` (import leaves them), `src/features/universities/catalog-schemas.ts` + test, `src/features/universities/actions.ts` + test (`setUniversityPhoto`, `removeUniversityPhoto`) |
| ux | new `src/features/universities/components/CampusPhotoPanel.tsx` (states, client resize, confirm, toasts), `UniversityDetail.tsx` (mount the panel), `src/features/universities/history.ts` + test (photo lines), `en.json` + `my.json` keys above |
| ui | `UniversitiesView.tsx` (thumbnail in the University cell); look of the panel against the side-column panels at 1280 and 375 px, light and dark |
| security | review of both actions, the reads, the SQL |
| edge-cases | stale key, double submit, failed put / failed commit / failed delete, the edit dialog and import leaving the photo |

**Acceptance checks (29.1):**

- [ ] SQL applied; Prisma models in both repos match; dry-run cases in the meetta-v3 doc pass, rolled back.
- [ ] Upload a JPEG, PNG and WebP to Cheongam College (140): each saves as one JPEG of at most 1600 px under `universities/140/`; panel, list thumbnail and history update without a reload.
- [ ] Replace: the old R2 object is gone after the save; Remove (after confirm): columns cleared, object gone, history row; then upload again so the university ends with a photo.
- [ ] A HEIC or PDF is refused before upload with `wrongType`; a 25 MB file with `tooLarge`; posted straight to the action, a non-JPEG and a 2 MB JPEG of 4000×4000 px are refused with `invalid_file`, and a bad university id or an old `expectedKey` leaves no object in R2.
- [ ] Two tabs: replace in tab A, then Remove or Replace in tab B: refused with `stale`, panel refreshed. Two uploads at the same moment from panels that saw the same state: one saves, the other gets `stale` and its object is removed; one object left (held-transaction test, rolled back). An upload from an empty panel after another tab uploaded: `stale`.
- [ ] A rotated-EXIF JPEG saves upright; a transparent PNG saves on white; no image is upscaled. The added history row reads "Campus photo added" (not "Created") and the current-version badge is unchanged.
- [ ] With no public content URL configured (unit test), `GET /api/universities` and `GET /api/universities/[id]` still return 200 with the photo `null`. A failed DB write after the put leaves no object (unit test).
- [ ] Edit university (dialog) saved while a photo exists: photo columns unchanged; edit dialog opened, photo replaced, dialog saved: no stale-version error. Bulk import leaves photo columns unchanged.
- [ ] Universities list: a thumbnail for 174, initials for the rest (140 included: no photo, user skipped it); fits its card at 1280 px and 375 px.
- [ ] English and Myanmar, light and dark; signed-out request to either action is refused; the page sits in the workspace shell.
- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (clean copy) pass.

## Links

- Mobile, schema, status table, test data, decisions: [meetta-v3 29](../../../meetta-v3/docs/features/29-university-images.md)
- Related: [17-catalog-management](17-catalog-management.md) (university page, history, import), [24-programs](24-programs.md)
