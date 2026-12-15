import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  removeUniversityPhotoInputSchema,
  setUniversityPhotoFieldsSchema,
  type RemoveUniversityPhotoInput,
  type UniversityPhoto,
  type UniversityPhotoResult,
} from "@/features/universities/catalog-schemas";
import { oneRow } from "./catalog-history";
import { Prisma } from "./generated/prisma/client";
import { errorCodeToken } from "./pg-errors";
import {
  defaultR2,
  PHOTO_LINK_SECONDS,
  type R2PhotoWriter,
  type R2Reader,
} from "./r2";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";

// 29.1 campus photo: one JPEG per university in private R2 at universities/<id>/<uuid>.jpg (key
// built here, never taken from a client). Every action carries the key the staff member saw and
// re-checks it under a row lock, so of two simultaneous actions the second is refused as stale.
// Logs carry the university id, error name and code only: never a signed URL or the bytes.

const sql = Prisma.sql;

export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_MAX_EDGE = 1600;
const PHOTO_TYPE = "image/jpeg";

const errorName = (error: unknown) =>
  error instanceof Error && /^\w{1,40}$/.test(error.name) ? error.name : "-";
const why = (error: unknown) =>
  `name=${errorName(error)} code=${errorCodeToken(error)}`;

/**
 * Width and height from the first SOF0/SOF1/SOF2 frame header of a JPEG, or null when the bytes
 * don't start FF D8 FF, have no such header before the scan, or are cut short.
 */
export function jpegDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  const at = (i: number) => ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    // Standalone markers (TEM, RSTn) carry no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null; // scan or end before a frame header
    const length = at(i + 2);
    if (length < 2) return null;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (i + 9 > bytes.length) return null;
      const height = at(i + 5);
      const width = at(i + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    i += 2 + length;
  }
  return null;
}

/** A 24 h link to a campus photo, or null (logged) when signing fails, e.g. R2 env missing. */
export type PhotoLink = (
  universityId: string | number,
  key: string,
) => Promise<string | null>;

export function createPhotoLink(
  r2: () => R2Reader,
  log: (line: string) => void,
): PhotoLink {
  return async (universityId, key) => {
    try {
      return (await r2().presignGet(key, PHOTO_TYPE, PHOTO_LINK_SECONDS)).url;
    } catch (error) {
      log(`photo.link_failed university=${universityId} ${why(error)}`);
      return null;
    }
  };
}

export const dbPhotoLink: PhotoLink = createPhotoLink(defaultR2, (line) =>
  console.error(line),
);

type SavedPhoto = Omit<UniversityPhoto, "url">;

export type PhotoStore = {
  /** The university's photo key (null: none), or undefined when it does not exist. No lock. */
  currentKey(universityId: number): Promise<string | null | undefined>;
  /**
   * One transaction: lock the row, compare its key with expectedKey, then set key (null clears)
   * with its stamp and a history row. version and updated_* stay as they are.
   */
  swap(input: {
    universityId: number;
    expectedKey: string | null;
    key: string | null;
    userId: number;
  }): Promise<SavedPhoto | null | "stale" | "not_found">;
};

const keyRow = z.object({ key: z.string().nullable() });
const savedRow = z.object({
  key: z.string().nullable(),
  updatedAt: z.date().nullable(),
  updatedByName: z.string().nullable(),
});

export function createPhotoStore(run: RunSql, transact: Transact): PhotoStore {
  return {
    async currentKey(universityId) {
      const rows = await run(
        sql`SELECT photo_key AS key FROM universities WHERE id = ${universityId}::bigint`,
      );
      return rows.length === 0 ? undefined : oneRow(keyRow, rows).key;
    },
    swap: ({ universityId, expectedKey, key, userId }) =>
      transact(async (tx) => {
        const locked = await tx(sql`SELECT photo_key AS key FROM universities
          WHERE id = ${universityId}::bigint FOR UPDATE`);
        if (locked.length === 0) return "not_found";
        const current = oneRow(keyRow, locked).key;
        if (current !== expectedKey) return "stale";
        // before is always an object: a NULL before reads as "Created" in the history card.
        const saved = oneRow(
          savedRow,
          await tx(sql`
            WITH saved AS (
              UPDATE universities SET photo_key = ${key}::text,
                photo_updated_at = CASE WHEN ${key}::text IS NULL THEN NULL ELSE now() END,
                photo_updated_by = CASE WHEN ${key}::text IS NULL THEN NULL ELSE ${userId}::int END
              WHERE id = ${universityId}::bigint
              RETURNING photo_key, photo_updated_at, photo_updated_by
            ), history AS (
              INSERT INTO university_histories (university_id, before, after, changed_by)
              VALUES (${universityId}::bigint, jsonb_build_object('photo', ${current}::text),
                jsonb_build_object('photo', ${key}::text), ${userId}::int)
            )
            SELECT s.photo_key AS key, s.photo_updated_at AS "updatedAt",
              e.name::text AS "updatedByName"
            FROM saved s LEFT JOIN users e ON e.id = s.photo_updated_by`),
        );
        if (saved.key === null || saved.updatedAt === null) return null;
        return {
          key: saved.key,
          updatedAt: saved.updatedAt.toISOString(),
          updatedByName: saved.updatedByName,
        };
      }),
  };
}

export const dbPhotoStore: PhotoStore = createPhotoStore(runDb, dbTransact);

/** The JPEG bytes when the file passes the server rule (type, FF D8 FF, ≤ 2 MB, ≤ 1600 px), else null. */
async function checkedJpeg(file: FormDataEntryValue | null) {
  if (!(file instanceof File)) return null;
  if (file.type !== PHOTO_TYPE || file.size > PHOTO_MAX_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const size = jpegDimensions(bytes);
  if (!size || size.width > PHOTO_MAX_EDGE || size.height > PHOTO_MAX_EDGE)
    return null;
  return bytes;
}

/** The two photo actions; actions.ts binds requireStaff, the database, R2, the log and next/server's after. */
export function createUniversityPhotoActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: PhotoStore;
  r2: () => R2PhotoWriter;
  link: PhotoLink;
  log: (line: string) => void;
  /** Runs work after the response; its errors and slowness never change the result. */
  later: (task: () => Promise<void>) => void;
  newId?: () => string;
}) {
  const newId = deps.newId ?? randomUUID;

  async function removeObject(universityId: number, key: string, event: string) {
    try {
      await deps.r2().remove(key);
    } catch (error) {
      // An orphan nothing points at; no cleanup job (shortcut in the meetta-v3 29 doc).
      deps.log(`photo.${event} university=${universityId} ${why(error)}`);
    }
  }

  return {
    async setUniversityPhoto(formData: FormData): Promise<UniversityPhotoResult> {
      const { userId } = await deps.requireStaff();
      const fields = setUniversityPhotoFieldsSchema.safeParse({
        universityId: formData.get("universityId"),
        expectedKey: formData.get("expectedKey"),
      });
      if (!fields.success)
        return {
          ok: false,
          error: fields.error.issues.some((i) => i.path[0] === "universityId")
            ? "not_found"
            : "stale",
        };
      const bytes = await checkedJpeg(formData.get("file"));
      if (!bytes) return { ok: false, error: "invalid_file" };
      const { universityId, expectedKey } = fields.data;

      // Checked again under the lock; this keeps a bad id or an old page from writing to R2.
      const current = await deps.store.currentKey(universityId);
      if (current === undefined) return { ok: false, error: "not_found" };
      if (current !== expectedKey) return { ok: false, error: "stale" };

      const key = `universities/${universityId}/${newId()}.jpg`;
      try {
        await deps.r2().put(key, bytes, PHOTO_TYPE);
      } catch (error) {
        deps.log(`photo.put_failed university=${universityId} ${why(error)}`);
        return { ok: false, error: "upload_failed" };
      }

      let saved: Awaited<ReturnType<PhotoStore["swap"]>> | "upload_failed";
      try {
        saved = await deps.store.swap({ universityId, expectedKey, key, userId });
      } catch (error) {
        deps.log(`photo.save_failed university=${universityId} ${why(error)}`);
        // The commit may have landed before the error: the row then points at the new object.
        const now = await deps.store
          .currentKey(universityId)
          .catch(() => "unknown" as const);
        // Unknown: keep the new object (an orphan is harmless, a missing photo is not).
        if (now === "unknown") return { ok: false, error: "upload_failed" };
        if (now === key) {
          if (expectedKey !== null)
            deps.later(() =>
              removeObject(universityId, expectedKey, "old_remove_failed"),
            );
          return { ok: false, error: "upload_failed" };
        }
        saved = "upload_failed";
      }
      // A set always returns the new photo; anything else did not commit, so the object goes.
      if (saved === null || typeof saved === "string") {
        await removeObject(universityId, key, "new_remove_failed");
        return { ok: false, error: saved ?? "upload_failed" };
      }

      if (expectedKey !== null)
        deps.later(() =>
          removeObject(universityId, expectedKey, "old_remove_failed"),
        );
      deps.log(`photo.set actor=${userId} university=${universityId}`);
      return {
        ok: true,
        photo: { ...saved, url: await deps.link(universityId, saved.key) },
      };
    },

    async removeUniversityPhoto(
      input: RemoveUniversityPhotoInput,
    ): Promise<UniversityPhotoResult> {
      const { userId } = await deps.requireStaff();
      const parsed = removeUniversityPhotoInputSchema.safeParse(input);
      if (!parsed.success)
        return {
          ok: false,
          error: parsed.error.issues.some((i) => i.path[0] === "universityId")
            ? "not_found"
            : "stale",
        };
      const { universityId, expectedKey } = parsed.data;
      const saved = await deps.store
        .swap({ universityId, expectedKey, key: null, userId })
        .catch((error: unknown) => {
          deps.log(`photo.remove_failed university=${universityId} ${why(error)}`);
          return "upload_failed" as const;
        });
      if (typeof saved === "string") return { ok: false, error: saved };
      deps.later(() => removeObject(universityId, expectedKey, "old_remove_failed"));
      deps.log(`photo.remove actor=${userId} university=${universityId}`);
      return { ok: true, photo: null };
    },
  };
}
